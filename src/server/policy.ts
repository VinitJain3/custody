/**
 * Deterministic risk and routing policy. Pure functions, no database, no AI.
 * Any higher-risk factor or unknown value makes the whole request higher risk.
 */
export type PolicyInput = {
  sensitivity: string; permission: string; reach: string; environment: string;
  resourceKnown: boolean; serious: boolean; emergency: boolean; action?: string;
};
export type Template = { key: string; permission: string; reach: string; maxDays: number; autoApprove: boolean };
export type PolicyResource = { sensitivity: string; serious: boolean; minPermission: string; minReach: string; access: string; templateKey: string | null };
export type Factor = { dimension: "Data" | "Permission" | "Reach" | "Consequence" | "Environment"; value: string; higher: boolean; rule: string; why: string };
export type Slot = "TOOL_ADMIN" | "OWNER" | "MANAGER" | "SECURITY";
/** Low-risk keys are reviewed every 12 months, others every 90 days. */
export const reviewPeriod = (level: string) => (level === "LOW" ? 365 : 90);

export const PERMISSION_RANK: Record<string, number> = { READ: 1, POST: 1, WRITE: 2, ADMIN: 3 };
export const REACH_RANK: Record<string, number> = { ONE: 1, SELECTED: 2, ALL: 3, UNKNOWN: 4 };

export function factors(i: PolicyInput): Factor[] {
  const out: Factor[] = [];
  const add = (dimension: Factor["dimension"], value: string, higher: boolean, rule: string, why: string) => out.push({ dimension, value, higher, rule, why });
  const dataWhy: Record<string, string> = {
    INTERNAL: "Ordinary internal data", CONFIDENTIAL: "Business figures could be seen by the wrong people",
    CUSTOMER: "Customer details could be exposed", FINANCIAL: "Customers' money or records could be affected",
    CODE: "Private code or its settings could be changed or exposed",
  };
  add("Data", i.sensitivity || "UNKNOWN", i.sensitivity !== "INTERNAL", "DATA-SENSITIVE", dataWhy[i.sensitivity] ?? "Nobody has said what data this reaches");
  const perm = i.permission;
  const permHigh = perm === "ADMIN" || (perm === "WRITE" && i.environment !== "Test") || !PERMISSION_RANK[perm];
  add("Permission", perm || "UNKNOWN", permHigh, perm === "ADMIN" ? "PERM-ADMIN" : "PERM-WRITE-LIVE",
    perm === "ADMIN" ? "Someone holding this key could change anything, including other people's access" : permHigh ? "A mistake would change live data" : "Read or limited posting");
  add("Reach", i.reach || "UNKNOWN", i.reach !== "ONE", i.reach === "ALL" ? "REACH-ALL" : "REACH-MANY",
    i.reach === "ALL" ? "One leak or mistake would reach every team" : i.reach === "ONE" ? "One named resource" : "More than one resource could be affected");
  add("Consequence", !i.resourceKnown ? "UNKNOWN" : i.serious ? "SERIOUS" : "LIMITED", !i.resourceKnown || i.serious, "CONSEQUENCE-SERIOUS",
    !i.resourceKnown ? "The exact resource is unknown" : i.serious ? "Money, customers, releases or incidents could be affected" : "Limited operational impact");
  if (i.environment === "Unknown") add("Environment", "UNKNOWN", true, "ENV-UNKNOWN", "Nobody has confirmed whether this is live");
  return out;
}

export function riskLevel(i: PolicyInput): "LOW" | "MEDIUM" | "HIGH" {
  const higher = factors(i).filter((f) => f.higher);
  if (!higher.length) return "LOW";
  // Confidential business data alone is Medium. It still needs a person.
  if (higher.length === 1 && higher[0].dimension === "Data" && i.sensitivity === "CONFIDENTIAL") return "MEDIUM";
  return "HIGH";
}

export function isOverScoped(i: PolicyInput, res: PolicyResource | null): boolean {
  if (!res) return false;
  return (PERMISSION_RANK[i.permission] ?? 0) > PERMISSION_RANK[res.minPermission] || (REACH_RANK[i.reach] ?? 0) > REACH_RANK[res.minReach];
}

/** Mandatory approval slots for a given access. Security and manager are added for wide or sensitive access. */
export function requiredSlots(i: PolicyInput): Slot[] {
  const slots: Slot[] = ["TOOL_ADMIN"];
  if (i.emergency) return slots; // Security is informed at once and reviews the next day.
  if (i.sensitivity === "CUSTOMER" || i.sensitivity === "FINANCIAL") slots.push("OWNER");
  if (i.permission === "ADMIN" && i.reach === "ALL") slots.push("MANAGER", "SECURITY");
  return slots;
}

export function evaluate(i: PolicyInput, res: PolicyResource | null, template: Template | null, durationDays: number) {
  const f = factors(i);
  const level = riskLevel(i);
  const over = isOverScoped(i, res);
  const matchesTemplate = !!template && !over && durationDays <= template.maxDays && (PERMISSION_RANK[i.permission] ?? 9) <= PERMISSION_RANK[template.permission] && REACH_RANK[i.reach] <= REACH_RANK[template.reach];
  const auto = !i.emergency && level === "LOW" && matchesTemplate && !!template?.autoApprove;
  const slots = auto ? [] : requiredSlots(i);
  return {
    level, factors: f, reasons: f.filter((x) => x.higher).map((x) => `${x.dimension}: ${x.why}`), rules: f.filter((x) => x.higher).map((x) => x.rule),
    overScoped: over,
    recommended: res ? { permission: res.minPermission, reach: res.minReach, access: res.access, template: res.templateKey, maxDays: template?.maxDays ?? null } : null,
    slots, auto, templateMatched: matchesTemplate ? template!.key : null,
    route: i.emergency ? "Emergency: on-call tool admin now, backup after 10 minutes. Security is told at once." : auto ? `Automatic approval by template ${template!.key}` : `Human approval: ${slots.map((s) => ({ TOOL_ADMIN: "tool admin", OWNER: "business owner", MANAGER: "manager", SECURITY: "Security" })[s]).join(" + ")}`,
  };
}
export type Evaluation = ReturnType<typeof evaluate>;

const VAGUE = /^(testing?|test key|temp(orary)?( access)?|integrations?|general( usage| use)?|misc(ellaneous)?|other|unknown|not sure|stuff|things|work|api( access)?|n\/?a|none|tbd|-+)\.?$/i;
/** Returns why a purpose answer is too vague, or null when it is acceptable. */
export function vagueReason(value: string, field: "application" | "action" | "process"): string | null {
  const v = value.trim();
  const name = { application: "the application", action: "what it does", process: "the business process" }[field];
  if (!v) return `Say ${name}.`;
  if (VAGUE.test(v)) return `“${v}” could describe any key, so nobody could tell later whether it is still needed. Name ${name}.`;
  if (field === "action" && v.split(/\s+/).length < 3) return `Add detail: what does it do, and to what? For example, “reads closed-deal totals”.`;
  if (v.length < 3) return `That is too short to identify ${name}.`;
  return null;
}
/** A purpose is either one sentence (kept in `application`) or, for the seeded requests, three parts. */
export const purposeSentence = (application: string, action: string, process: string) =>
  !action && !process ? (application ? `${application.replace(/\.+$/, "")}.` : "Purpose not given yet.") : `${application || "[Application]"} ${action || "does [action]"} for ${process || "[business process]"}.`;
