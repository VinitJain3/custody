/** The rules from the brief that aren't about one request: monthly checks, leavers, access rules and success numbers. */
import { z } from "zod";
import { db, tx } from "./db";
import { bad, conflict, forbid, notFound } from "./errors";
import { audit, notify, securityIds } from "./record";
import { addDays, now } from "./clock";
import { riskLevel } from "./policy";
import type { CurrentUser } from "./auth";

const admins = (u: CurrentUser) => { if (u.roleKey !== "SECURITY" && u.roleKey !== "TOOL_ADMIN") throw forbid("This is for tool administrators and Security."); };
const security = (u: CurrentUser) => { if (u.roleKey !== "SECURITY") throw forbid("Only Security can do this."); };

export async function governance(u: CurrentUser) {
  admins(u);
  const [tools, templates, people] = await Promise.all([
    db.tool.findMany({ orderBy: { name: "asc" } }), db.accessTemplate.findMany({ orderBy: { key: "asc" } }),
    db.user.findMany({ where: { demoListed: false, employed: true, passwordHash: { not: null } }, include: { team: true }, orderBy: { name: "asc" } }),
  ]);
  const at = await now();
  const found = await db.credential.findMany({ where: { source: "FOUND" }, orderBy: { keyId: "asc" } });
  return {
    tools: tools.map((t) => ({ id: t.id, name: t.name, lastCheckedAt: t.lastCheckedAt, due: !t.lastCheckedAt || t.lastCheckedAt < addDays(at, -30), found: found.filter((c) => c.toolId === t.id).map((c) => ({ keyId: c.keyId, connects: c.connects })) })),
    rules: templates.map((t) => ({ key: t.key, name: t.name, autoApprove: t.autoApprove, maxDays: t.maxDays })), canSetRules: u.roleKey === "SECURITY",
    people: people.map((p) => ({ id: p.id, name: p.name, team: p.team.name })),
  };
}

const foundSchema = z.object({ toolId: z.string(), connects: z.string().trim().min(5, "Say what it is called or connects."), capability: z.string().trim().min(5, "Say what it can do."), accessLevel: z.enum(["READ", "POST", "WRITE", "ADMIN"]), teamId: z.string().min(1, "Choose the team.") });

/** The monthly check is done by hand: compare the tool's own key list and record anything that never had a request. */
export async function recordFoundKey(u: CurrentUser, input: unknown) {
  admins(u);
  const p = foundSchema.safeParse(input);
  if (!p.success) throw bad(p.error.issues[0].message);
  const k = p.data;
  return tx(async (t) => {
    const n = await t.credential.count({ where: { source: "FOUND" } });
    const keyId = `F-${String(n + 1).padStart(2, "0")}`, at = await now(t);
    await t.credential.create({ data: { keyId, ...k, sensitivity: "UNKNOWN", reach: "UNKNOWN", riskLevel: riskLevel({ sensitivity: "UNKNOWN", permission: k.accessLevel, reach: "UNKNOWN", environment: "Unknown", resourceKnown: false, serious: false, emergency: false }), source: "FOUND", createdAt: at } });
    await audit(t, u, "Key found outside Custody in the monthly check", "credential", keyId, { category: "security" });
    const team = await t.team.findUnique({ where: { id: k.teamId } });
    await notify(t, [team?.managerId, ...(await securityIds(t))], `${keyId} was found with no request`, `${k.connects}. Name a borrower.`, `/credentials/${keyId}`);
    return { keyId };
  });
}

export async function markChecked(u: CurrentUser, toolId: string) {
  admins(u);
  return tx(async (t) => {
    const tool = await t.tool.findUnique({ where: { id: toolId } });
    if (!tool) throw notFound();
    await t.tool.update({ where: { id: toolId }, data: { lastCheckedAt: await now(t) } });
    await audit(t, u, `Monthly key list check done: ${tool.name}`, "tool", toolId, { category: "security" });
  });
}

export async function setRule(u: CurrentUser, key: string, autoApprove: boolean) {
  security(u);
  return tx(async (t) => {
    const tpl = await t.accessTemplate.update({ where: { key }, data: { autoApprove } });
    await audit(t, u, `${tpl.name}: ${autoApprove ? "approved automatically when low risk" : "now needs a person"}`, "rule", key, { category: "security" });
  });
}

/** A borrower leaves. Their keys keep working and the manager has 14 days to name someone new. */
export async function markLeft(u: CurrentUser, userId: string) {
  security(u);
  return tx(async (t) => {
    const p = await t.user.findUnique({ where: { id: userId }, include: { team: true } });
    if (!p?.employed) throw conflict("That person has already left.");
    if (p.id === u.id || p.demoListed) throw bad("Demo sign-in accounts stay.");
    const at = await now(t), due = addDays(at, 14);
    await t.user.update({ where: { id: p.id }, data: { employed: false, passwordHash: null } });
    await t.session.deleteMany({ where: { userId: p.id } });
    await audit(t, u, `${p.name} left Kestrel`, "user", p.id, { category: "security" });
    for (const c of await t.credential.findMany({ where: { ownerId: p.id, status: { in: ["ACTIVE", "SUSPENDED"] } } })) {
      await t.credential.update({ where: { id: c.id }, data: { ownerId: null, creatorEmployed: c.creatorName === p.name ? false : c.creatorEmployed, pendingBorrowerId: null, transferDueAt: due } });
      await audit(t, u, `Borrower left. New borrower due in 14 days. Key keeps working`, "credential", c.keyId);
      const team = c.teamId ? await t.team.findUnique({ where: { id: c.teamId } }) : null;
      await notify(t, team?.managerId ? [team.managerId] : await securityIds(t), `Name a new borrower for ${c.keyId}`, `${p.name} left. ${c.connects} keeps working. Due in 14 days.`, `/credentials/${c.keyId}`);
    }
  });
}

/** The three numbers in the brief, plus how many requests are coming in. */
export async function successNumbers() {
  const at = await now(), since = addDays(at, -30);
  const [requests, loans, answered, overdue, found] = await Promise.all([
    db.request.findMany({ where: { submittedAt: { not: null } } }), db.loan.findMany(),
    db.auditEvent.findMany({ where: { action: { startsWith: "Review answered" } } }),
    db.credential.count({ where: { reviewStage: { gte: 2 }, status: { in: ["ACTIVE", "SUSPENDED"] } } }),
    db.credential.count({ where: { source: "FOUND", createdAt: { gte: since } } }),
  ]);
  const median = (low: boolean) => {
    const m = loans.flatMap((l) => { const r = requests.find((x) => x.id === l.requestId); return r && (r.riskLevel === "LOW") === low ? [(l.startedAt.getTime() - r.submittedAt!.getTime()) / 60_000] : []; }).sort((a, b) => a - b);
    return m.length ? Math.round(m[Math.floor(m.length / 2)] * 10) / 10 : null;
  };
  const onTime = answered.filter((e) => e.action.includes("(on time)")).length, reviews = answered.length + overdue;
  const issued = loans.filter((l) => l.requestId && l.startedAt >= since).length;
  const mins = (v: number | null) => (v === null ? "None yet" : v < 1 ? "Under 1 min" : v < 90 ? `${v} min` : `${Math.round(v / 60)} h`);
  const low = median(true), other = median(false), share = issued + found ? Math.round((found / (issued + found)) * 100) : null, rate = reviews ? Math.round((onTime / reviews) * 100) : null;
  return [
    { label: "Low risk: request to working key", value: mins(low), target: "Target 2 min", bad: low !== null && low > 60 },
    { label: "Others: request to working key", value: mins(other), target: "Target same day", bad: other !== null && other > 1440 },
    { label: "Reviews finished on time", value: rate === null ? "None due yet" : `${rate}%`, target: "Target 90%", bad: rate !== null && rate < 75 },
    { label: "New keys with no request (30 days)", value: share === null ? "None yet" : `${share}%`, target: "Target under 5%", bad: share !== null && share > 10 },
    { label: "Requests in 30 days", value: String(requests.filter((r) => r.submittedAt! >= since).length), target: "Read beside the line above", bad: false },
  ];
}
