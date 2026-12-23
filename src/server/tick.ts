/** Time-driven work: issuance jobs, escalations, expiry and reminders. Runs on API calls, safe to call often. */
import { DAY_MS, HEAD, timeLimited } from "./lifecycle";
import { db, tx, type Tx } from "./db";
import { addDays, addMin, fmtDate, now } from "./clock";
import { audit, notify, securityIds, SYSTEM } from "./record";
import { transition } from "./workflow";
import { provider } from "./provider";
import { context } from "./requests";
import { purposeSentence } from "./policy";

async function runJobs(t: Tx, at: Date) {
  const jobs = await t.issuanceJob.findMany({ where: { status: "QUEUED", runAfter: { lte: at } } });
  for (const job of jobs) {
    const r = await t.request.findUnique({ where: { id: job.requestId! } });
    if (!r) continue;
    const link = `/requests/${r.publicId}`;
    if (r.state === "APPROVED") {
      await transition(t, r, "ISSUING", SYSTEM, "Issuance job started", { simulated: true });
      await t.issuanceJob.update({ where: { id: job.id }, data: { runAfter: addMin(at, 0.02) } });
      continue;
    }
    if (r.state !== "ISSUING") continue;
    try {
      const { tool, resource } = await context(t, r);
      // Re-check the approved record before anything is provisioned.
      const borrower = await t.user.findUnique({ where: { id: r.borrowerId } });
      if (!borrower?.employed) throw new Error("The borrower is no longer a current employee.");
      if (await t.approval.count({ where: { requestId: r.id, round: r.round, status: "PENDING" } })) throw new Error("An approval is still pending.");
      const g = r.granted as { permission: string; reach: string; resourceDetail: string; durationDays: number; template?: string };
      const { reference } = await provider.provision(t, { tool: tool!.name, permission: g.permission, access: g.resourceDetail });
      const asked = addDays(at, r.emergency ? 1 : g.durationDays);
      const reviewDate = r.emergency ? addDays(at, 1) : r.reviewDate && r.reviewDate <= asked ? r.reviewDate : asked;
      // A long loan stays on for the 14 days in which an ignored review is followed up.
      const expiresAt = !r.emergency && g.durationDays > 31 && addDays(reviewDate, 14) > asked ? addDays(reviewDate, 14) : asked;
      const cred = await t.credential.create({ data: {
        keyId: reference, connects: `${r.application} → ${tool!.name}`, capability: g.resourceDetail, accessLevel: g.permission, toolId: tool!.id, resourceKey: r.resourceKey,
        teamId: r.teamId, environment: r.environment, creatorName: borrower.name, creatorEmployed: true, purpose: purposeSentence(r.application, r.action, r.process), ownerId: borrower.id,
        turnOffImpact: r.turnOffImpact || null, sensitivity: r.sensitivity, reach: g.reach, riskLevel: r.riskLevel ?? "HIGH", critical: !!resource?.serious,
        source: "CUSTODY", createdAt: at, expiresAt, reviewDate,
      } });
      const n = await t.loan.count();
      const loan = await t.loan.create({ data: {
        publicId: `LN-${1001 + n}`, requestId: r.id, credentialId: cred.id, borrowerId: r.borrowerId, backupTeamId: r.backupTeamId, leadId: r.leadId,
        purpose: cred.purpose!, permission: g.permission, reach: g.reach, accessLimit: g.resourceDetail, templateKey: g.template ?? (r.risk as { templateMatched?: string })?.templateMatched ?? null,
        frequency: r.frequency, offSwitch: r.offSwitch || "Tool admin", turnOffImpact: r.turnOffImpact, recallPlan: r.recallPlan, rollbackPlan: r.rollbackPlan,
        emergency: r.emergency, fullRecordDueAt: r.emergency ? addDays(at, 1) : null, nextDayReviewAt: r.emergency ? addDays(at, 1) : null, startedAt: at,
      } });
      await t.issuanceJob.update({ where: { id: job.id }, data: { status: "SUCCEEDED", attempts: { increment: 1 }, reference, credentialId: cred.id } });
      await transition(t, r, "FULFILLED", SYSTEM, `Credential ${reference} provisioned`, { simulated: true });
      await audit(t, SYSTEM, `Loan ${loan.publicId} active`, "credential", reference, { simulated: true, to: "ACTIVE" });
      await notify(t, [r.requesterId, r.borrowerId], `${reference} issued`, `${r.application} can use it now. Loan ${loan.publicId}.`, `/credentials/${reference}`);
      if (r.emergency) {
        await notify(t, [r.leadId, ...(await securityIds(t))], `Emergency key issued to ${borrower.name}`, `${reference} ends in 24 hours. Review is due tomorrow.`, `/credentials/${reference}`);
        await audit(t, SYSTEM, `Next-day review scheduled for ${fmtDate(addDays(at, 1))}`, "credential", reference, { category: "security" });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      await t.issuanceJob.update({ where: { id: job.id }, data: { status: "FAILED", attempts: { increment: 1 }, error: msg } });
      await transition(t, r, "ISSUE_FAILED", SYSTEM, "Issuance failed", { reason: msg, simulated: true });
      await notify(t, [r.requesterId], `${r.publicId}: the key couldn't be created`, `${msg} Your approval is safe. You can try again.`, link);
    }
  }
}

async function escalate(t: Tx, at: Date) {
  const due = await t.approval.findMany({ where: { status: "PENDING", escalateAt: { lte: at } } });
  for (const a of due) {
    const r = await t.request.findUniqueOrThrow({ where: { id: a.requestId } });
    const link = `/requests/${r.publicId}`;
    const tool = r.toolId ? await t.tool.findUnique({ where: { id: r.toolId } }) : null;
    if (!a.escalated && a.slot === "TOOL_ADMIN" && tool && tool.backupAdminId !== a.approverId && ![r.requesterId, r.borrowerId].includes(tool.backupAdminId)) {
      const backup = await t.user.findUniqueOrThrow({ where: { id: tool.backupAdminId } });
      await t.approval.update({ where: { id: a.id }, data: { approverId: backup.id, escalated: true, escalateAt: r.emergency ? addMin(r.submittedAt!, 20) : a.dueAt } });
      await audit(t, SYSTEM, `No answer. ${r.emergency ? "Paged" : "Asked"} backup ${backup.name}`, "request", r.publicId, { category: r.emergency ? "security" : "workflow", simulated: true });
      await notify(t, [backup.id], `Escalated to you: ${r.publicId}`, "The first administrator did not answer.", link);
      await notify(t, [r.requesterId, a.approverId], `${r.publicId} escalated`, `${backup.name} now has it.`, link);
    } else {
      // Silence never approves. Security is asked to find someone who can decide.
      await t.approval.update({ where: { id: a.id }, data: { escalated: true, escalateAt: null } });
      await audit(t, SYSTEM, "Still no decision. Security asked to step in", "request", r.publicId, { category: "security" });
      await notify(t, await securityIds(t), `${r.publicId} still has no answer`, "Find someone who can decide. It is never approved by default.", link);
    }
  }
}

async function expireAndRemind(t: Tx, at: Date) {
  const expired = await t.credential.findMany({ where: { status: { in: ["ACTIVE", "SUSPENDED"] }, expiresAt: { lte: at } } });
  for (const c of expired) {
    // A key that something important depends on is never cut off silently. It stays on, and the review escalates.
    const held = await t.loan.findUnique({ where: { credentialId: c.id } });
    if (c.critical && c.status === "ACTIVE" && held && !timeLimited(c, held)) continue;
    await t.credential.update({ where: { id: c.id }, data: { status: "EXPIRED" } });
    const loan = await t.loan.findUnique({ where: { credentialId: c.id } });
    const status = loan?.emergency && !loan.reviewDone ? "IN_REVIEW" : "EXPIRED";
    if (loan) await t.loan.update({ where: { id: loan.id }, data: { status } });
    await audit(t, SYSTEM, status === "IN_REVIEW" ? "Emergency credential expired and entered review" : "Credential expired", "credential", c.keyId, { from: c.status, to: "EXPIRED", simulated: true });
    await notify(t, [loan?.borrowerId, c.ownerId, ...(loan?.emergency ? await securityIds(t) : [])], `${c.keyId} expired`, "The simulated key no longer works.", `/credentials/${c.keyId}`);
  }
  const incomplete = await t.loan.findMany({ where: { emergency: true, fullRecordAt: null, fullRecordDueAt: { lte: at } } });
  for (const l of incomplete) {
    const c = await t.credential.findUniqueOrThrow({ where: { id: l.credentialId } });
    if (await t.auditEvent.count({ where: { subjectId: c.keyId, action: "Emergency record overdue" } })) continue;
    await audit(t, SYSTEM, "Emergency record overdue", "credential", c.keyId, { category: "security" });
    await notify(t, [l.borrowerId, ...(await securityIds(t))], `Emergency record overdue for ${c.keyId}`, "The 24-hour deadline for the full record has passed.", `/credentials/${c.keyId}`);
  }
  const loans = await t.loan.findMany({ where: { status: "ACTIVE", reviewReminded: false } });
  for (const l of loans) {
    const c = await t.credential.findUniqueOrThrow({ where: { id: l.credentialId } });
    // Short loans are reminded a day before, long ones two weeks before.
    const lead = c.reviewDate && c.reviewDate.getTime() - l.startedAt.getTime() > addDays(new Date(0), 30).getTime() ? 14 : 1;
    if (c.reviewDate && addDays(at, lead) >= c.reviewDate && at.getTime() - l.startedAt.getTime() > 60_000) {
      await t.loan.update({ where: { id: l.id }, data: { reviewReminded: true } });
      await audit(t, SYSTEM, "Review reminder sent", "credential", c.keyId);
      await notify(t, [l.borrowerId], `Review coming up for ${l.publicId}`, `Confirm you still need it by ${fmtDate(c.reviewDate)}.`, `/credentials/${c.keyId}`);
    }
  }
  const stale = await t.credential.findMany({ where: { pendingBorrowerId: { not: null }, transferDueAt: { lte: at } } });
  for (const c of stale) {
    await t.credential.update({ where: { id: c.id }, data: { transferDueAt: null } });
    await audit(t, SYSTEM, "Borrower handover overdue. Key keeps working", "credential", c.keyId);
    await notify(t, await securityIds(t), `Handover overdue for ${c.keyId}`, "No new borrower has accepted. The key keeps working.", `/credentials/${c.keyId}`);
  }
}

/** No answer to a review: manager after 3 days, department head after 7, who must decide by day 14. */
async function followUpReviews(t: Tx, at: Date) {
  const due = await t.credential.findMany({ where: { status: { in: ["ACTIVE", "SUSPENDED"] }, reviewDate: { lte: at }, reviewStage: { lt: 4 } } });
  for (const c of due) {
    const loan = await t.loan.findUnique({ where: { credentialId: c.id } });
    if (!loan || timeLimited(c, loan)) continue;
    const days = (at.getTime() - c.reviewDate!.getTime()) / DAY_MS;
    const stage = days >= 14 ? 4 : days >= 7 ? 3 : days >= 3 ? 2 : 1;
    if (stage <= c.reviewStage) continue;
    const team = c.teamId ? await t.team.findUnique({ where: { id: c.teamId } }) : null;
    const security = await securityIds(t);
    const head = await t.user.findUnique({ where: { name: HEAD } });
    const [to, title, body] = stage === 1 ? [[loan.borrowerId], `Review due for ${c.keyId}`, "Keep it, reduce its access or end it."]
      : stage === 2 ? [team?.managerId ? [team.managerId] : security, `No answer on ${c.keyId} for 3 days`, "The borrower hasn't answered. You can keep or end it."]
      : stage === 3 ? [[head?.id], `No answer on ${c.keyId} for 7 days`, `Decide by ${fmtDate(addDays(c.reviewDate!, 14))}: keep it or end it.`]
      : [[head?.id, ...security], `${c.keyId} is past day 14`, "A decision is overdue. The key keeps working until someone decides."];
    await t.credential.update({ where: { id: c.id }, data: { reviewStage: stage } });
    await t.loan.update({ where: { id: loan.id }, data: { status: c.status === "ACTIVE" ? "IN_REVIEW" : loan.status } });
    await audit(t, SYSTEM, ["", "Review due", "Review passed to the manager (day 3)", "Review passed to the department head (day 7)", "Review overdue past day 14"][stage], "credential", c.keyId);
    await notify(t, to, title, body, `/credentials/${c.keyId}`);
  }
}

/** A paused unused key is turned off after 14 days, unless someone resumed it. */
async function turnOffPaused(t: Tx, at: Date) {
  for (const c of await t.credential.findMany({ where: { status: "SUSPENDED", pauseDueAt: { lte: at } } })) {
    await provider.revoke(c.keyId);
    await t.credential.update({ where: { id: c.id }, data: { status: "REVOKED", pauseDueAt: null } });
    await t.loan.updateMany({ where: { credentialId: c.id }, data: { status: "REVOKED" } });
    await audit(t, SYSTEM, "Turned off after 14 days paused and unused", "credential", c.keyId, { from: "SUSPENDED", to: "REVOKED", category: "security", simulated: true });
    await notify(t, [c.ownerId, ...(await securityIds(t))], `${c.keyId} was turned off`, "Unused for 6 months, then paused for 14 days.", `/credentials/${c.keyId}`);
  }
}

export async function tick() {
  if (!(await db.setting.findUnique({ where: { id: 1 } }))) return;
  await tx(async (t) => {
    const [{ locked }] = await t.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(7001) AS locked`;
    if (!locked) return;
    const at = await now(t);
    await runJobs(t, at);
    await escalate(t, at);
    await followUpReviews(t, at);
    await turnOffPaused(t, at);
    await expireAndRemind(t, at);
  });
}
