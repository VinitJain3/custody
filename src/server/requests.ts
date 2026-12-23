import { z } from "zod";
import type { Request } from "@prisma/client";
import { db, tx, type Tx } from "./db";
import { AppError, bad, conflict, forbid, notFound } from "./errors";
import { audit, notify, securityIds, SYSTEM, type Actor } from "./record";
import { transition } from "./workflow";
import { addDays, addMin, fmtTime, now } from "./clock";
import { evaluate, purposeSentence, requiredSlots, reviewPeriod, riskLevel, vagueReason, REACH_RANK, PERMISSION_RANK, type Slot } from "./policy";
import { findMatches } from "./matching";
import { durationLabel, EDITABLE_STATES, PERMISSIONS, REACH } from "@/lib/constants";
import type { CurrentUser } from "./auth";

const text = z.string().max(500);
export const draftSchema = z.object({
  step: z.number().int().min(0).max(4), toolId: z.string().nullable(), environment: z.enum(["Production", "Test", "Unknown"]), application: text,
  resourceKey: z.string().nullable(), borrowerId: z.string(), teamId: z.string().nullable(), leadId: z.string().nullable(), backupTeamId: z.string().nullable(),
  transferRoute: text, action: text, process: text, permission: z.enum(["", "READ", "POST", "WRITE", "ADMIN"]), reach: z.enum(["", "ONE", "SELECTED", "ALL", "UNKNOWN"]),
  resourceDetail: text, sensitivity: z.enum(["", "INTERNAL", "CONFIDENTIAL", "CUSTOMER", "FINANCIAL", "CODE", "UNKNOWN"]), consequence: text,
  frequency: text, durationDays: z.number().int().refine((n) => [0, 1, 7, 30, 90, 365].includes(n)), reviewDate: z.string().nullable(), offSwitch: text,
  turnOffImpact: text, recallPlan: text, rollbackPlan: text, incidentId: text, reason: text, diffReason: text,
}).partial().strict();

export async function context(t: Tx | typeof db, r: Request) {
  const resource = r.resourceKey ? await t.resource.findUnique({ where: { key: r.resourceKey } }) : null;
  const template = resource?.templateKey ? await t.accessTemplate.findUnique({ where: { key: resource.templateKey } }) : null;
  const tool = r.toolId ? await t.tool.findUnique({ where: { id: r.toolId } }) : null;
  return { resource, template, tool };
}

const HARM: Record<string, string> = { INTERNAL: "Internal information could be misread or misused", CONFIDENTIAL: "Business figures could reach the wrong people", CUSTOMER: "Customer details could be exposed", FINANCIAL: "Money or financial records could be affected", CODE: "Private code or its settings could be changed or exposed" };

/**
 * The requester answers six questions. Everything else is filled in here, from their profile, the resource
 * and the risk. An empty value (or 0 days) means "use the default"; anything they set is kept.
 * The type of data always comes from the resource, so it can't be played down to skip an approver.
 */
export async function withDefaults(t: Tx | typeof db, r: Request): Promise<Request> {
  const { resource, template } = await context(t, r);
  const f = { ...r };
  if (resource) {
    f.sensitivity = resource.sensitivity;
    f.permission ||= resource.minPermission;
    f.reach ||= resource.minReach;
    const narrow = (PERMISSION_RANK[f.permission] ?? 9) <= PERMISSION_RANK[resource.minPermission] && REACH_RANK[f.reach] <= REACH_RANK[resource.minReach];
    f.resourceDetail ||= narrow ? resource.access : `${PERMISSIONS[f.permission as "READ"]} access to ${resource.name.toLowerCase()}: ${REACH[f.reach as "ONE"].toLowerCase()}`;
    f.consequence ||= resource.serious ? "Money, customers, releases or live services could be affected" : HARM[resource.sensitivity];
  }
  f.offSwitch ||= "Tool admin";
  f.recallPlan ||= "The tool admin turns the key off in the tool, then tells the borrower.";
  f.rollbackPlan ||= "Issue a replacement with the same access and confirm the next run works.";
  const low = riskLevel({ sensitivity: f.sensitivity, permission: f.permission, reach: f.reach, environment: f.environment, resourceKnown: !!resource, serious: !!resource?.serious, emergency: f.emergency }) === "LOW";
  // Low-risk requests aren't asked what would stop: the thing they named stops. Riskier ones must say.
  if (low && f.application.trim()) f.turnOffImpact ||= `${f.application.trim().replace(/\.+$/, "")} stops working`;
  if (!f.durationDays) {
    const fits = !!template && (PERMISSION_RANK[f.permission] ?? 9) <= PERMISSION_RANK[template.permission] && REACH_RANK[f.reach] <= REACH_RANK[template.reach];
    f.durationDays = f.emergency ? 1 : Math.min(fits ? template!.maxDays : 365, low ? 365 : 90);
  }
  // Review comes before expiry, so there is time to act on the answer.
  f.reviewDate ??= addDays(await now(t), Math.min(reviewPeriod(low ? "LOW" : "HIGH"), Math.max(1, f.durationDays - (f.durationDays > 30 ? 14 : 1))));
  return f;
}

export async function assess(t: Tx | typeof db, r: Request) {
  const { resource, template } = await context(t, r);
  return evaluate({ sensitivity: r.sensitivity, permission: r.permission, reach: r.reach, environment: r.environment, resourceKnown: !!resource, serious: !!resource?.serious, emergency: r.emergency }, resource, template, r.durationDays);
}

export async function getRequest(t: Tx | typeof db, publicId: string) {
  const r = await t.request.findUnique({ where: { publicId } });
  if (!r) throw notFound();
  return r;
}

export async function canSee(t: Tx | typeof db, u: CurrentUser, r: Request) {
  if (u.roleKey === "SECURITY" || u.roleKey === "TOOL_ADMIN") return true;
  if (r.requesterId === u.id || r.borrowerId === u.id) return true;
  if (r.teamId && u.managerOf.some((m) => m.id === r.teamId)) return true;
  if (r.shareStatus && r.matchCredId && (await t.credential.findUnique({ where: { id: r.matchCredId } }))?.ownerId === u.id) return true;
  return !!(await t.approval.findFirst({ where: { requestId: r.id, approverId: u.id } }));
}

async function nextPublicId(t: Tx) {
  const n = await t.request.count({ where: { publicId: { startsWith: "REQ-" } } });
  return `REQ-${101 + n}`;
}

export async function createDraft(u: CurrentUser, emergency: boolean, resourceKey?: string) {
  return tx(async (t) => {
    const at = await now(t);
    const picked = resourceKey ? await t.resource.findUnique({ where: { key: resourceKey } }) : null;
    const r = await t.request.create({ data: {
      ...(picked ? { toolId: picked.toolId, resourceKey: picked.key, sensitivity: picked.sensitivity } : {}),
      publicId: await nextPublicId(t), requesterId: u.id, borrowerId: u.id, teamId: u.teamId, leadId: u.team.managerId, backupTeamId: u.team.backupTeamId ?? u.teamId,
      transferRoute: "Lead names a new borrower within 14 days", emergency, durationDays: emergency ? 1 : 0, createdAt: at,
    } });
    await audit(t, u, emergency ? "Emergency request started" : "Request created", "request", r.publicId, { to: "DRAFT" });
    return r;
  });
}

export async function updateDraft(u: CurrentUser, publicId: string, input: unknown) {
  const p = draftSchema.safeParse(input);
  if (!p.success) throw bad("Some answers aren't valid.");
  return tx(async (t) => {
    const r = await getRequest(t, publicId);
    if (r.requesterId !== u.id) throw forbid("Only the requester can edit this request.");
    if (!EDITABLE_STATES.includes(r.state)) throw conflict("This request has been sent, so it can't be edited.");
    const d: Record<string, unknown> = { ...p.data };
    if (p.data.reviewDate !== undefined) d.reviewDate = p.data.reviewDate ? new Date(p.data.reviewDate + "T00:00:00Z") : null;
    if (p.data.toolId !== undefined && p.data.toolId !== r.toolId) Object.assign(d, { resourceKey: null, matchChecked: false, diffReason: "" });
    if (p.data.resourceKey !== undefined && p.data.resourceKey !== r.resourceKey) {
      const res = p.data.resourceKey ? await t.resource.findUnique({ where: { key: p.data.resourceKey } }) : null;
      Object.assign(d, { matchChecked: false, diffReason: "", sensitivity: res?.sensitivity ?? "UNKNOWN" });
    }
    if (p.data.borrowerId && p.data.borrowerId !== r.borrowerId) {
      const b = await t.user.findUnique({ where: { id: p.data.borrowerId }, include: { team: true } });
      if (!b?.employed) throw bad("Choose a current employee.", { borrowerId: "Choose a current employee." });
      Object.assign(d, { teamId: b.teamId, leadId: b.team.managerId, backupTeamId: b.team.backupTeamId ?? b.teamId });
    }
    return t.request.update({ where: { id: r.id }, data: d });
  });
}

export async function checkConnections(u: CurrentUser, publicId: string) {
  const r = await withDefaults(db, await getRequest(db, publicId));
  if (r.requesterId !== u.id) throw forbid();
  if (!r.toolId || !r.resourceKey) throw bad("Choose the tool and the resource first.", { resourceKey: "Choose what it needs to reach." });
  const matches = await findMatches(db, { toolId: r.toolId, resourceKey: r.resourceKey, permission: r.permission });
  await db.request.update({ where: { id: r.id }, data: { matchChecked: true, matchCredId: matches[0]?.id ?? null } });
  return matches;
}

export async function reuseExisting(u: CurrentUser, publicId: string, credentialId: string) {
  return tx(async (t) => {
    const r = await withDefaults(t, await getRequest(t, publicId));
    if (r.requesterId !== u.id) throw forbid();
    const matches = await findMatches(t, { toolId: r.toolId!, resourceKey: r.resourceKey!, permission: r.permission });
    const m = matches.find((x) => x.id === credentialId);
    if (!m) throw conflict("That connection is no longer available to reuse.");
    await transition(t, r, "RESOLVED_WITHOUT_KEY", u, "Chose the existing output instead of a new key", { reason: `Reuse ${m.output} (${m.keyId})`, data: { matchCredId: m.id, matchChecked: true, shareStatus: "PENDING" } });
    const c = await t.credential.findUniqueOrThrow({ where: { id: m.id } });
    await notify(t, [c.ownerId], `${u.name} would like to use your ${m.output}`, `Say yes or no. The key ${m.keyId} is never shared.`, `/requests/${r.publicId}`);
    await notify(t, [u.id], "Sorted without a new key", `${m.owner} has been asked to share the ${m.output} with you (simulated).`, `/requests/${r.publicId}`);
  });
}

/** Field errors that keep a record from being complete. Returned to the form. */
export async function fieldErrors(t: Tx | typeof db, draft: Request) {
  const r = await withDefaults(t, draft);
  const e: Record<string, string> = {};
  const need = (k: keyof Request, m: string) => { if (!String(r[k] ?? "").trim()) e[k] = m; };
  need("toolId", "Choose the tool."); need("resourceKey", "Choose what it needs to reach."); need("resourceDetail", "Name exactly what it may touch.");
  if (r.action || r.process) {
    for (const [k, f] of [["application", "application"], ["action", "action"], ["process", "process"]] as const) {
      const why = vagueReason(r[k], f); if (why) e[k] = why;
    }
  } else {
    const why = vagueReason(r.application, "application") ?? (r.application.trim().split(/\s+/).length < 3 ? "Say a little more, for example “Retention report for the weekly review”." : null);
    if (why) e.application = why;
  }
  if (r.emergency) {
    need("incidentId", "Add the incident ID so this can be checked afterwards."); need("reason", "Say what is broken.");
    return e;
  }
  need("backupTeamId", "Choose a backup team."); need("transferRoute", "Say how the key moves if the borrower leaves.");
  need("permission", "Choose a permission."); need("reach", "Choose how much it covers."); need("sensitivity", "Choose the type of data."); need("consequence", "Say what could go wrong if it is misused.");
  need("offSwitch", "Choose who can turn it off."); need("turnOffImpact", "Say what would stop.");
  need("recallPlan", "Say how it gets turned off."); need("rollbackPlan", "Say how service is restored.");
  if (r.permission && r.reach && r.sensitivity) {
    const ev = await assess(t, r);
    const max = ev.level === "LOW" ? 365 : 90;
    if (r.durationDays > max) e.durationDays = "This isn't low risk, so it can run for up to 90 days before it must be renewed.";
    const today = await now(t);
    const end = addDays(today, r.durationDays);
    if (!r.reviewDate) e.reviewDate = "Choose a date to confirm you still need it.";
    else if (r.reviewDate <= today || r.reviewDate.getTime() > end.getTime()) e.reviewDate = `Choose a date after today and no later than ${end.toISOString().slice(0, 10)}.`;
  }
  return e;
}

export async function pickApprover(t: Tx, slot: Slot, r: Request, toolId: string) {
  const excluded = [r.requesterId, r.borrowerId];
  const tool = await t.tool.findUniqueOrThrow({ where: { id: toolId } });
  const security = await t.user.findFirst({ where: { roleKey: "SECURITY", employed: true, id: { notIn: excluded } } });
  if (slot === "TOOL_ADMIN") {
    const ids = [tool.adminId, tool.backupAdminId].filter((id) => !excluded.includes(id));
    return { id: ids[0], note: ids[0] !== tool.adminId ? "The tool admin can't approve their own request, so the backup decides." : null };
  }
  if (slot === "SECURITY") return { id: security?.id, note: null };
  if (slot === "OWNER") {
    const res = r.resourceKey ? await t.resource.findUnique({ where: { key: r.resourceKey } }) : null;
    const owning = res?.ownerTeam ? await t.team.findUnique({ where: { name: res.ownerTeam } }) : null;
    if (owning?.managerId && !excluded.includes(owning.managerId)) return { id: owning.managerId, note: null };
    return { id: security?.id, note: "No business owner is on record for this data, so Security decides in their place." };
  }
  const team = r.teamId ? await t.team.findUnique({ where: { id: r.teamId } }) : null;
  const manager = r.leadId ?? team?.managerId;
  if (manager && !excluded.includes(manager)) return { id: manager, note: null };
  return { id: security?.id, note: "No manager is on record for this decision, so Security decides in their place." };
}

export async function submit(u: CurrentUser, publicId: string) {
  return tx(async (t) => {
    let r = await getRequest(t, publicId);
    if (r.requesterId !== u.id) throw forbid("Only the requester can send this request.");
    if (!EDITABLE_STATES.includes(r.state)) throw conflict("This request has already been sent.");
    if (r.emergency) {
      const res = r.resourceKey ? await t.resource.findUnique({ where: { key: r.resourceKey } }) : null;
      // Emergency access is always the narrowest that does the job.
      if (res) r = await t.request.update({ where: { id: r.id }, data: { permission: res.minPermission, reach: res.minReach, sensitivity: res.sensitivity, durationDays: 1, consequence: r.consequence || "Live customers or services are affected" } });
    }
    const errors = await fieldErrors(t, r);
    if (Object.keys(errors).length) throw bad("No complete record, no key. Fix the marked answers.", errors);
    // Write the filled-in values into the record that gets reviewed and issued.
    const f = await withDefaults(t, r);
    r = await t.request.update({ where: { id: r.id }, data: { permission: f.permission, reach: f.reach, sensitivity: f.sensitivity, resourceDetail: f.resourceDetail, transferRoute: r.leadId ? r.transferRoute : "Security names a new borrower within 14 days", turnOffImpact: f.turnOffImpact, consequence: f.consequence, offSwitch: f.offSwitch, recallPlan: f.recallPlan, rollbackPlan: f.rollbackPlan, durationDays: f.durationDays, reviewDate: r.emergency ? null : f.reviewDate } });
    if (!r.emergency) {
      const matches = await findMatches(t, { toolId: r.toolId!, resourceKey: r.resourceKey!, permission: r.permission });
      if (matches.length && !r.diffReason.trim()) throw bad("Something already does this. Reuse it, or say what it can't give you.", { diffReason: `Say what ${matches[0].output} can't give you.` });
    }
    const at = await now(t);
    const asked = { permission: r.permission, reach: r.reach, resourceDetail: r.resourceDetail, durationDays: r.durationDays };
    await transition(t, r, "SUBMITTED", u, r.emergency ? "Emergency declared" : "Request submitted", { data: { submittedAt: at, round: r.round + 1, asked, granted: undefined, blockedReason: null } });
    r = await t.request.update({ where: { id: r.id }, data: { granted: { ...asked } } });
    await notify(t, [r.requesterId], `${r.publicId} sent`, purposeSentence(r.application, r.action, r.process), `/requests/${r.publicId}`);
    if (r.emergency) {
      await t.incident.create({ data: { reference: r.incidentId, requestId: r.id, summary: r.reason, kind: "PRODUCTION", openedAt: at } });
      await notify(t, await securityIds(t), `Emergency ${r.publicId}: ${r.reason}`, `${u.name} declared an emergency (incident ${r.incidentId}).`, `/requests/${r.publicId}`);
      await audit(t, SYSTEM, "Security notified of emergency", "request", r.publicId, { category: "security", simulated: true });
    }

    await transition(t, r, "VALIDATING", SYSTEM, "Validating the record");
    const ev = await assess(t, r);
    await t.request.update({ where: { id: r.id }, data: { riskLevel: ev.level, risk: ev as object } });
    await audit(t, SYSTEM, `Risk assessed: ${ev.level}`, "request", r.publicId, { reason: ev.reasons.join("; ") || "No higher-risk factors" });

    const block = async (why: string) => {
      await transition(t, r, "BLOCKED", SYSTEM, "Blocked", { reason: why, data: { blockedReason: why } });
      await notify(t, [r.requesterId], `${r.publicId} is blocked`, why, `/requests/${r.publicId}`);
    };
    const borrower = await t.user.findUnique({ where: { id: r.borrowerId } });
    if (!borrower?.employed) return block("The borrower no longer works at Kestrel. Name a current employee.");
    const dup = (await t.loan.findMany({ where: { borrowerId: r.borrowerId, status: "ACTIVE" } }));
    for (const l of dup) {
      const c = await t.credential.findUnique({ where: { id: l.credentialId } });
      if (c?.resourceKey === r.resourceKey && c.connects.startsWith(`${r.application} →`)) return block(`${borrower.name} already has ${l.publicId} for this. Renew or change that loan instead.`);
    }

    if (ev.auto) {
      await transition(t, r, "APPROVED", SYSTEM, `Approved automatically by template ${ev.templateMatched}`, { reason: `Low risk and matches ${ev.templateMatched}.` });
      await queueJob(t, r.id, "ISSUE");
      await notify(t, [r.requesterId], `${r.publicId} approved`, `Low risk and matches ${ev.templateMatched}. No one needed to approve it.`, `/requests/${r.publicId}`);
      return;
    }
    const chosen: { slot: Slot; id: string; note: string | null }[] = [];
    for (const slot of ev.slots) {
      const a = await pickApprover(t, slot, r, r.toolId!);
      if (!a.id) return block("Nobody is available who is allowed to approve this. Ask Security to help.");
      chosen.push({ slot, id: a.id, note: a.note });
    }
    await transition(t, r, "AWAITING_APPROVAL", SYSTEM, "Sent for approval", { reason: ev.route });
    for (const c of chosen) {
      await t.approval.create({ data: { requestId: r.id, round: r.round, slot: c.slot, approverId: c.id, dueAt: addMin(at, r.emergency ? 30 : 480), escalateAt: addMin(at, r.emergency ? 10 : 240) } });
      const who = await t.user.findUniqueOrThrow({ where: { id: c.id } });
      await audit(t, SYSTEM, `Assigned to ${who.name}${r.emergency ? " (on call)" : ""}`, "request", r.publicId, { reason: c.note, simulated: r.emergency });
      await notify(t, [c.id], r.emergency ? `Emergency: ${u.name} needs an answer by ${fmtTime(addMin(at, 30))}` : `Approval required: ${r.publicId}`, `${u.name}: ${purposeSentence(r.application, r.action, r.process)}`, `/requests/${r.publicId}`);
    }
    await notify(t, [r.requesterId], `${r.publicId} is with an approver`, ev.route, `/requests/${r.publicId}`);
  });
}

export async function queueJob(t: Tx, requestId: string, kind: "ISSUE") {
  await t.issuanceJob.create({ data: { requestId, kind, runAfter: addMin(await now(t), 0.015) } });
}

export const decisionSchema = z.object({
  decision: z.enum(["APPROVE", "NARROW", "CHANGES", "REJECT"]),
  reason: z.string().trim().max(1000).default(""),
  conditions: z.string().max(500).optional(), confirmed: z.boolean().optional(),
})
  // Saying yes to what was asked needs no essay. Cutting access, sending back or declining does.
  .transform((d) => ({ ...d, reason: d.reason || (d.decision === "APPROVE" ? "Approved as requested." : "") }))
  .refine((d) => d.reason.length >= 8, { path: ["reason"], message: "Write a short reason, so the requester understands." });

export async function decide(u: CurrentUser, publicId: string, input: unknown) {
  const p = decisionSchema.safeParse(input);
  if (!p.success) throw bad(p.error.issues[0].message, { [String(p.error.issues[0].path[0])]: p.error.issues[0].message });
  const { decision, reason, conditions, confirmed } = p.data;
  return tx(async (t) => {
    const r = await getRequest(t, publicId);
    // Serialise decisions on the same request, so two approvers can't both be "last".
    await t.$queryRaw`SELECT id FROM "Request" WHERE id = ${r.id} FOR UPDATE`;
    if (r.requesterId === u.id || r.borrowerId === u.id) throw forbid("You can't approve your own request.");
    const fresh = await getRequest(t, publicId);
    if (fresh.state !== "AWAITING_APPROVAL") throw conflict("This request is no longer waiting for a decision.");
    const mine = await t.approval.findFirst({ where: { requestId: r.id, round: fresh.round, approverId: u.id, status: "PENDING" } });
    if (!mine) throw forbid("This request isn't waiting for your decision.");
    const { resource, template } = await context(t, fresh);
    const at = await now(t);
    let granted = fresh.granted as { permission: string; reach: string; resourceDetail: string; durationDays: number; template?: string };
    const approving = decision === "APPROVE" || decision === "NARROW";
    if (approving && resource?.confirmText && !confirmed) throw bad("Confirm the safety check first.", { confirmed: resource.confirmText });
    if (decision === "NARROW") {
      if (!resource) throw bad("There is no narrower option for an unknown resource.");
      const narrower = (PERMISSION_RANK[granted.permission] ?? 0) > PERMISSION_RANK[resource.minPermission] || (REACH_RANK[granted.reach] ?? 0) > REACH_RANK[resource.minReach];
      if (!narrower) throw bad("This access is already as narrow as it gets.");
      granted = { permission: resource.minPermission, reach: resource.minReach, resourceDetail: resource.access, durationDays: Math.min(granted.durationDays, template?.maxDays ?? granted.durationDays), template: template?.key };
    }
    await t.approval.update({ where: { id: mine.id }, data: { status: decision === "REJECT" ? "REJECTED" : decision === "CHANGES" ? "CHANGES" : "APPROVED", reason, conditions, narrowed: decision === "NARROW", decidedAt: at } });
    const link = `/requests/${r.publicId}`;
    if (!approving) {
      await t.approval.updateMany({ where: { requestId: r.id, round: fresh.round, status: "PENDING" }, data: { status: "SUPERSEDED" } });
      const to = decision === "REJECT" ? "REJECTED" : "CHANGES_REQUESTED";
      await transition(t, fresh, to, u, decision === "REJECT" ? "Declined" : "Asked for changes", { reason, data: decision === "CHANGES" ? { step: 0 } : {} });
      await notify(t, [r.requesterId], decision === "REJECT" ? `${r.publicId} was declined` : `Changes requested on ${r.publicId}`, `${u.name}: ${reason}`, link);
      return;
    }
    await t.request.update({ where: { id: r.id }, data: { granted } });
    await audit(t, u, decision === "NARROW" ? `Approved narrower access: ${PERMISSIONS[granted.permission as "READ"]}, ${REACH[granted.reach as "ONE"]}, ${durationLabel(granted.durationDays)}` : "Approved", "request", r.publicId, { reason, from: "AWAITING_APPROVAL", to: "AWAITING_APPROVAL" });
    if (decision === "NARROW") {
      // Approvals that the narrower access no longer needs are released.
      const still = requiredSlots({ sensitivity: fresh.sensitivity, permission: granted.permission, reach: granted.reach, environment: fresh.environment, resourceKnown: true, serious: !!resource?.serious, emergency: fresh.emergency });
      await t.approval.updateMany({ where: { requestId: r.id, round: fresh.round, status: "PENDING", slot: { notIn: still } }, data: { status: "SUPERSEDED" } });
    }
    const pending = await t.approval.findMany({ where: { requestId: r.id, round: fresh.round, status: "PENDING" } });
    if (pending.length) {
      await notify(t, pending.map((a) => a.approverId), `Your approval is still needed: ${r.publicId}`, `${u.name} has approved. The key isn't issued until everyone required has.`, link);
      await notify(t, [r.requesterId], `${u.name} approved ${r.publicId}`, `${pending.length} more approval(s) needed.`, link);
      return;
    }
    await transition(t, fresh, "APPROVED", SYSTEM, "All required approvals complete");
    await queueJob(t, r.id, "ISSUE");
    const asked = fresh.asked as { permission: string; reach: string };
    const cut = asked.permission !== granted.permission || asked.reach !== granted.reach;
    await notify(t, [r.requesterId], cut ? `${r.publicId} approved with less access` : `${r.publicId} approved`, reason, link);
  });
}

export async function withdraw(u: CurrentUser, publicId: string) {
  return tx(async (t) => {
    const r = await getRequest(t, publicId);
    if (r.requesterId !== u.id) throw forbid();
    await transition(t, r, "WITHDRAWN", u, "Withdrawn by requester");
    await t.approval.updateMany({ where: { requestId: r.id, status: "PENDING" }, data: { status: "SUPERSEDED" } });
  });
}

export async function retryIssue(u: CurrentUser, publicId: string) {
  return tx(async (t) => {
    const r = await getRequest(t, publicId);
    if (r.requesterId !== u.id && u.roleKey !== "TOOL_ADMIN") throw forbid();
    if (r.state !== "ISSUE_FAILED") throw conflict("There is nothing to retry.");
    await transition(t, r, "ISSUING", u as Actor, "Trying again", { simulated: true });
    await t.issuanceJob.updateMany({ where: { requestId: r.id, status: "FAILED" }, data: { status: "QUEUED", error: null, runAfter: addMin(await now(t), 0.015) } });
  });
}
/** The owner of an existing output says whether they will share it (R-3). */
export async function answerShare(u: CurrentUser, publicId: string, yes: boolean) {
  return tx(async (t) => {
    const r = await getRequest(t, publicId);
    const c = r.matchCredId ? await t.credential.findUnique({ where: { id: r.matchCredId } }) : null;
    if (!c || c.ownerId !== u.id) throw forbid("Only the owner of that output can answer.");
    if (r.shareStatus !== "PENDING") throw conflict("This has already been answered.");
    await t.request.update({ where: { id: r.id }, data: { shareStatus: yes ? "ACCEPTED" : "DECLINED" } });
    await audit(t, u, yes ? `Shared the ${c.sharedOutput}` : `Declined to share the ${c.sharedOutput}`, "request", r.publicId);
    await notify(t, [r.requesterId], yes ? `${u.name} shared the ${c.sharedOutput} with you` : `${u.name} can't share the ${c.sharedOutput}`, yes ? "You have view access (simulated). No key was made." : "Send a new request and say why you need your own.", `/requests/${r.publicId}`);
  });
}
export { AppError };
