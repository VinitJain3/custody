/** Everything that happens after a key exists. */
import { z } from "zod";
import type { Credential, Loan } from "@prisma/client";
import { db, tx, type Tx } from "./db";
import { bad, conflict, forbid, notFound } from "./errors";
import { audit, notify, securityIds } from "./record";
import { addDays, fmtDate, now } from "./clock";
import { provider } from "./provider";
import { PERMISSION_RANK, REACH_RANK, reviewPeriod, vagueReason } from "./policy";
import { transition } from "./workflow";
import { PERMISSIONS, REACH } from "@/lib/constants";
import type { CurrentUser } from "./auth";

export const HEAD = "Department Head";
export const DAY_MS = 86_400_000;
/** Short grants and emergencies end as agreed. They are renewed by asking again, not by a review. */
export const timeLimited = (c: Credential, l: Loan | null) => !!l && (l.emergency || (!!c.expiresAt && c.expiresAt.getTime() - l.startedAt.getTime() <= 31 * DAY_MS));

export function abilities(u: CurrentUser, c: Credential, l: Loan | null, at: Date = new Date()) {
  const borrower = l ? l.borrowerId === u.id : c.ownerId === u.id;
  const admin = u.roleKey === "TOOL_ADMIN", security = u.roleKey === "SECURITY";
  const manager = !!c.teamId && u.managerOf.some((m) => m.id === c.teamId);
  const live = c.status === "ACTIVE" || c.status === "SUSPENDED";
  // An ignored review passes up: the manager after 3 days, the department head after 7.
  const escalatedToMe = (manager && c.reviewStage >= 2) || (u.name === HEAD && c.reviewStage >= 3) || (security && c.reviewStage >= 2);
  return {
    keep: live && !!l && (borrower || escalatedToMe) && !timeLimited(c, l),
    pauseUnused: c.status === "ACTIVE" && (admin || security) && !!c.lastUsedAt && c.lastUsedAt.getTime() < at.getTime() - 182 * DAY_MS,
    confirmRun: live && c.confirmRun && (borrower || admin),
    narrow: live && (borrower || admin),
    reassign: live && !c.pendingBorrowerId && (borrower || manager || admin || security),
    respondTransfer: c.pendingBorrowerId === u.id,
    suspend: c.status === "ACTIVE" && (admin || security),
    resume: c.status === "SUSPENDED" && (admin || security),
    replace: c.status === "ACTIVE" && (borrower || admin || security),
    recall: live && (manager || admin || security) && !borrower,
    revoke: live && (borrower || admin || security || escalatedToMe),
    leak: live && (borrower || admin || security),
    completeRecord: borrower && !!l?.emergency && !l.fullRecordAt,
    completeReview: (admin || security) && !!l?.emergency && !l.reviewDone,
    claim: !c.ownerId && !c.pendingBorrowerId && c.creatorName === u.name && live,
    askCreator: !c.ownerId && !c.pendingBorrowerId && live && (admin || security || manager),
  };
}

export async function visibleCredential(t: Tx | typeof db, u: CurrentUser, keyId: string) {
  const c = await t.credential.findUnique({ where: { keyId } });
  if (!c) throw notFound();
  const l = await t.loan.findUnique({ where: { credentialId: c.id } });
  const ok = u.roleKey === "SECURITY" || u.roleKey === "TOOL_ADMIN" || u.name === HEAD || c.ownerId === u.id || c.pendingBorrowerId === u.id || l?.borrowerId === u.id || c.creatorName === u.name || (!!c.teamId && u.managerOf.some((m) => m.id === c.teamId));
  if (!ok) throw forbid();
  return { c, l };
}

/** What could stop if this key is turned off. */
export async function dependencies(t: Tx | typeof db, c: Credential) {
  const same = c.resourceKey ? await t.credential.findMany({ where: { resourceKey: c.resourceKey, status: "ACTIVE", id: { not: c.id } } }) : [];
  return {
    access: `${PERMISSIONS[c.accessLevel as "READ"] ?? c.accessLevel}: ${c.capability}`,
    stops: c.turnOffImpact ?? "Unknown. Nobody has recorded what depends on this key.",
    output: c.sharedOutput, critical: c.critical, related: same.map((x) => `${x.keyId} ${x.connects}`),
    requiresTypedId: c.critical || !c.turnOffImpact,
  };
}

const schema = z.object({
  action: z.enum(["keep", "pauseUnused", "confirmRun", "narrow", "reassign", "acceptTransfer", "declineTransfer", "suspend", "resume", "replace", "recall", "revoke", "leak", "completeRecord", "completeReview", "claim", "askCreator"]),
  reason: z.string().trim().max(1000).default(""), permission: z.enum(["READ", "POST", "WRITE", "ADMIN"]).optional(), reach: z.enum(["ONE", "SELECTED", "ALL"]).optional(),
  borrowerId: z.string().optional(), confirm: z.boolean().optional(), typedId: z.string().optional(),
  turnOffImpact: z.string().max(500).optional(), purpose: z.string().max(500).optional(), recallPlan: z.string().max(500).optional(), rollbackPlan: z.string().max(500).optional(),
});

/** "On time" means answered before the review passed to the manager. */
const onTime = (c: Credential, at: Date) => (!c.reviewDate || at.getTime() < c.reviewDate.getTime() + 3 * DAY_MS ? " (on time)" : " (late)");
const need = (v: string | undefined, field: string, message: string) => { if (!v || v.trim().length < 8) throw bad(message, { [field]: message }); return v.trim(); };

export async function lifecycle(u: CurrentUser, keyId: string, input: unknown) {
  const p = schema.safeParse(input);
  if (!p.success) throw bad("That action isn't valid.");
  const a = p.data;
  return tx(async (t) => {
    const { c, l } = await visibleCredential(t, u, keyId);
    await t.$queryRaw`SELECT id FROM "Credential" WHERE id = ${c.id} FOR UPDATE`;
    const can = abilities(u, c, l, await now(t));
    const allowed = a.action === "acceptTransfer" || a.action === "declineTransfer" ? can.respondTransfer : can[a.action];
    if (!allowed) throw forbid();
    const at = await now(t), link = `/credentials/${c.keyId}`, borrowerId = l?.borrowerId ?? c.ownerId;
    const log = (action: string, extra: Parameters<typeof audit>[5] = {}) => audit(t, u, action, "credential", c.keyId, { reason: a.reason, ...extra });
    const setStatus = async (status: "ACTIVE" | "SUSPENDED" | "REVOKED", loanStatus: "ACTIVE" | "IN_REVIEW" | "SUSPENDED" | "REVOKED" | "ENDED") => {
      await t.credential.update({ where: { id: c.id }, data: { status, ...(status === "REVOKED" ? { pendingBorrowerId: null } : {}) } });
      if (l) await t.loan.update({ where: { id: l.id }, data: { status: loanStatus } });
    };

    switch (a.action) {
      case "keep": {
        const reason = need(a.reason, "reason", "Say why it is still needed and what shows it is used.");
        const stops = need(a.turnOffImpact, "turnOffImpact", "Say what depends on it.");
        const next = addDays(at, reviewPeriod(c.riskLevel));
        await t.credential.update({ where: { id: c.id }, data: { reviewDate: next, reviewStage: 0, turnOffImpact: stops, ...(c.expiresAt ? { expiresAt: addDays(next, 14) } : {}) } });
        await t.loan.update({ where: { id: l!.id }, data: { turnOffImpact: stops, reviewReminded: false, ...(l!.status === "IN_REVIEW" ? { status: "ACTIVE" } : {}) } });
        await log(`Review answered: kept until ${fmtDate(next)}${onTime(c, at)}`, { reason });
        await notify(t, [borrowerId], `${c.keyId} kept`, `Next review ${fmtDate(next)}.`, link);
        return {};
      }
      case "pauseUnused": {
        const reason = need(a.reason, "reason", "Say how you checked it isn't a rare job.");
        if (!a.confirm) throw bad("Confirm that it isn't a rare job, such as a quarterly or yearly run.", { confirm: "Confirm first." });
        await provider.suspend(c.keyId);
        await setStatus("SUSPENDED", "SUSPENDED");
        await t.credential.update({ where: { id: c.id }, data: { pauseDueAt: addDays(at, 14) } });
        await log("Paused for 14 days: unused for 6 months", { reason, from: c.status, to: "SUSPENDED", simulated: true });
        await notify(t, [borrowerId, ...(await securityIds(t))], `${c.keyId} paused`, `Unused for 6 months. It is turned off on ${fmtDate(addDays(at, 14))} unless someone resumes it.`, link);
        return {};
      }
      case "confirmRun": {
        await t.credential.update({ where: { id: c.id }, data: { confirmRun: false } });
        await log("Confirmed the next run still works with less access", { reason: a.reason || null });
        return {};
      }
      case "narrow": {
        const permission = a.permission ?? c.accessLevel, reach = a.reach ?? c.reach;
        const reason = need(a.reason, "reason", "Say why the smaller access is enough.");
        const widerPerm = PERMISSION_RANK[permission] > (PERMISSION_RANK[c.accessLevel] ?? 0), widerReach = REACH_RANK[reach] > REACH_RANK[c.reach];
        if (widerPerm || widerReach) throw bad("This can only reduce access. For more access, send a new request.");
        if (permission === c.accessLevel && reach === c.reach) throw bad("Choose less access than it has now.");
        const capability = `${PERMISSIONS[permission as "READ"]} access, ${REACH[reach as "ONE"].toLowerCase()} (narrowed from: ${c.capability})`;
        await t.credential.update({ where: { id: c.id }, data: { accessLevel: permission, reach, capability, recommendedPermission: null, confirmRun: true } });
        if (c.reviewStage) await log(`Review answered: reduced${onTime(c, at)}`, { reason });
        if (l) await t.loan.update({ where: { id: l.id }, data: { permission, reach, accessLimit: capability } });
        await log(`Access narrowed to ${PERMISSIONS[permission as "READ"]}, ${REACH[reach as "ONE"]}`, { reason, from: `${c.accessLevel}/${c.reach}`, to: `${permission}/${reach}`, simulated: true });
        await notify(t, [borrowerId], `Access narrowed on ${c.keyId}`, "Check that the next run still works.", link);
        return {};
      }
      case "reassign": {
        const next = a.borrowerId ? await t.user.findUnique({ where: { id: a.borrowerId } }) : null;
        if (!next?.employed) throw bad("Choose a current employee.", { borrowerId: "Choose a current employee." });
        if (next.id === borrowerId) throw bad("They already hold it.", { borrowerId: "Choose someone else." });
        await t.credential.update({ where: { id: c.id }, data: { pendingBorrowerId: next.id, transferDueAt: addDays(at, 14) } });
        await log(`Asked ${next.name} to become the borrower`);
        await notify(t, [next.id], `Will you be the borrower of ${c.keyId}?`, `${u.name} asked. The key keeps working until you answer.`, link);
        return {};
      }
      case "claim": {
        await t.credential.update({ where: { id: c.id }, data: { pendingBorrowerId: u.id, transferDueAt: addDays(at, 14) } });
        await log("Started claiming this key");
        return {};
      }
      case "askCreator": {
        const creator = c.creatorEmployed ? await t.user.findUnique({ where: { name: c.creatorName ?? "" } }) : null;
        const team = c.teamId ? await t.team.findUnique({ where: { id: c.teamId } }) : null;
        const to = creator?.id ?? team?.managerId;
        if (!to) throw conflict("The creator has left and no manager is on record. Use “Ask someone to take it on”.");
        await log("Asked for an owner");
        await notify(t, [to], `Please claim ${c.keyId} or name a borrower`, `${c.connects}: ${c.capability}. It has no known owner.`, link);
        return {};
      }
      case "acceptTransfer": {
        const purpose = l?.purpose ?? c.purpose ?? need(a.purpose, "purpose", "Say what this key is for. No complete record, no key.");
        if (!l && !c.purpose && vagueReason(purpose, "process")) throw bad("That purpose is too vague.", { purpose: "That purpose is too vague." });
        const stops = c.turnOffImpact ?? need(a.turnOffImpact, "turnOffImpact", "Say what stops if it is turned off.");
        await t.credential.update({ where: { id: c.id }, data: { ownerId: u.id, pendingBorrowerId: null, transferDueAt: null, purpose, turnOffImpact: stops } });
        if (l) await t.loan.update({ where: { id: l.id }, data: { borrowerId: u.id, backupTeamId: u.teamId, leadId: u.team.managerId } });
        else {
          // An existing key gains a complete record and becomes a loan.
          const reviewDate = addDays(at, c.riskLevel === "LOW" ? 365 : 90), n = await t.loan.count();
          await t.credential.update({ where: { id: c.id }, data: { reviewDate } });
          await t.loan.create({ data: { publicId: `LN-${1001 + n}`, credentialId: c.id, borrowerId: u.id, backupTeamId: u.teamId, leadId: u.team.managerId, purpose, permission: c.accessLevel, reach: c.reach,
            accessLimit: c.capability, offSwitch: "Tool admin", turnOffImpact: stops, recallPlan: "The tool admin turns the key off in the tool.", rollbackPlan: "Issue a replacement with the same access and confirm the next run works.", startedAt: at, status: c.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE" } });
          await log(`Loan recorded. Review by ${fmtDate(reviewDate)}`);
        }
        await log(`${u.name} accepted as borrower`, { from: borrowerId ? "Previous borrower" : "No borrower", to: u.name });
        await notify(t, [borrowerId, u.team.managerId], `${u.name} is now the borrower of ${c.keyId}`, "Handover complete.", link);
        return {};
      }
      case "declineTransfer": {
        await t.credential.update({ where: { id: c.id }, data: { pendingBorrowerId: null, transferDueAt: null } });
        await log("Declined to be the borrower");
        const team = c.teamId ? await t.team.findUnique({ where: { id: c.teamId } }) : null;
        await notify(t, [team?.managerId, borrowerId, ...(await securityIds(t))], `${u.name} declined ${c.keyId}`, "Name someone else. The key keeps working.", link);
        return {};
      }
      case "suspend": case "resume": {
        const reason = need(a.reason, "reason", "Give a short reason.");
        const to = a.action === "suspend" ? "SUSPENDED" : "ACTIVE";
        await (a.action === "suspend" ? provider.suspend(c.keyId) : provider.resume(c.keyId));
        const lastRecall = await t.auditEvent.findFirst({ where: { subjectId: c.keyId, action: { startsWith: "Recall requested" } }, orderBy: { id: "desc" } });
        const renewedSince = lastRecall && await t.auditEvent.count({ where: { subjectId: c.keyId, action: { startsWith: "Review answered" }, id: { gt: lastRecall.id } } });
        if (a.action === "resume") await t.credential.update({ where: { id: c.id }, data: { pauseDueAt: null } });
        await setStatus(to, to === "ACTIVE" && lastRecall && !renewedSince ? "IN_REVIEW" : to);
        await log(a.action === "suspend" ? "Temporarily suspended" : "Resumed", { reason, from: c.status, to, simulated: true });
        await notify(t, [borrowerId], `${c.keyId} ${a.action === "suspend" ? "suspended" : "resumed"}`, reason, link);
        return {};
      }
      case "replace": {
        const reason = need(a.reason, "reason", "Say why it is being replaced.");
        let reference: string;
        try { ({ reference } = await provider.replace(t, c.keyId)); }
        catch (e) { throw conflict(`${(e as Error).message} The old key still works. Try again.`); }
        const job = await t.issuanceJob.create({ data: { credentialId: c.id, kind: "REPLACE", status: "SUCCEEDED", attempts: 1, reference: `${c.keyId}-R`, runAfter: at } });
        await log(`Credential replaced. Old secret retired (job ${job.id.slice(-6)})`, { reason, simulated: true });
        await notify(t, [borrowerId], `${c.keyId} replaced`, `The secure store now holds the new key (simulated, ${reference}).`, link);
        return {};
      }
      case "recall": {
        const reason = need(a.reason, "reason", "Say why you are recalling it.");
        if (l) await t.loan.update({ where: { id: l.id }, data: { status: "IN_REVIEW" } });
        await log("Recall requested. Key keeps working until turned off", { reason });
        await notify(t, [borrowerId, ...(await securityIds(t))], `Recall requested for ${c.keyId}`, `${u.name}: ${reason}`, link);
        return {};
      }
      case "revoke": case "leak": {
        const reason = need(a.reason, "reason", "Give a short reason.");
        const deps = await dependencies(t, c);
        if (!a.confirm) throw bad("Confirm that you have checked what will stop.", { confirm: "Confirm first." });
        if (deps.requiresTypedId && a.typedId !== c.keyId) throw bad(`Type ${c.keyId} to confirm.`, { typedId: `Type ${c.keyId} exactly.` });
        await provider.revoke(c.keyId);
        await setStatus("REVOKED", borrowerId === u.id && a.action === "revoke" ? "ENDED" : "REVOKED");
        await t.approval.updateMany({ where: { status: "PENDING", requestId: { in: (await t.request.findMany({ where: { loanId: l?.id ?? "none" } })).map((r) => r.id) } }, data: { status: "SUPERSEDED" } });
        if (l) for (const open of await t.request.findMany({ where: { loanId: l.id, state: "AWAITING_APPROVAL" } })) await transition(t, open, "WITHDRAWN", u, "Renewal closed because the key was turned off");
        const leak = a.action === "leak";
        if (!leak && c.reviewStage) await log(`Review answered: ended${onTime(c, at)}`, { reason });
        if (leak) await t.incident.create({ data: { reference: `LEAK-${c.keyId}`, summary: reason, kind: "LEAK", openedAt: at } });
        await log(leak ? "Reported leaked and turned off" : "Turned off", { reason, from: c.status, to: "REVOKED", simulated: true, category: "security" });
        await notify(t, [borrowerId, ...(await securityIds(t))], `${c.keyId} was turned off`, `${reason} Stops: ${deps.stops}`, link);
        return {};
      }
      case "completeRecord": {
        const stops = need(a.turnOffImpact, "turnOffImpact", "Say what stops if it is turned off.");
        const recallPlan = need(a.recallPlan, "recallPlan", "Say how it is turned off."), rollbackPlan = need(a.rollbackPlan, "rollbackPlan", "Say how service is restored.");
        await t.loan.update({ where: { id: l!.id }, data: { turnOffImpact: stops, recallPlan, rollbackPlan, fullRecordAt: at, frequency: "Once" } });
        await t.credential.update({ where: { id: c.id }, data: { turnOffImpact: stops } });
        await log("Full emergency record completed");
        return {};
      }
      case "completeReview": {
        const reason = need(a.reason, "reason", "Record what you checked.");
        await t.loan.update({ where: { id: l!.id }, data: { reviewDone: true, ...(c.status === "EXPIRED" ? { status: "ENDED" } : {}) } });
        await log("Next-day emergency review completed", { reason, category: "security" });
        await notify(t, [borrowerId], `Emergency review done for ${c.keyId}`, reason, link);
        return {};
      }
    }
  });
}
