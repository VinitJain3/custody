/** Read models. Each one applies the signed-in user's visibility before returning anything. */
import type { Prisma, Request, Credential } from "@prisma/client";
import { db } from "./db";
import { forbid, notFound } from "./errors";
import { now, addDays } from "./clock";
import { successNumbers } from "./governance";
import { assess, canSee, fieldErrors, getRequest, withDefaults } from "./requests";
import { findMatches } from "./matching";
import { abilities, dependencies, visibleCredential } from "./lifecycle";
import { evaluate, purposeSentence, PERMISSION_RANK, REACH_RANK, factors, riskLevel } from "./policy";
import type { CurrentUser } from "./auth";

async function directory() {
  const [users, teams, tools] = await Promise.all([db.user.findMany(), db.team.findMany(), db.tool.findMany()]);
  const u = new Map(users.map((x) => [x.id, x.name])), tm = new Map(teams.map((x) => [x.id, x.name])), tl = new Map(tools.map((x) => [x.id, x.name]));
  return { user: (id?: string | null) => (id ? u.get(id) ?? "Unknown" : "Unknown"), team: (id?: string | null) => (id ? tm.get(id) ?? "Unknown" : "Unknown"), tool: (id?: string | null) => (id ? tl.get(id) ?? "" : "") };
}
type Dir = Awaited<ReturnType<typeof directory>>;

export async function meta(u: CurrentUser) {
  const [tools, teams, people, templates] = await Promise.all([
    db.tool.findMany({ include: { resources: { orderBy: { key: "asc" } } }, orderBy: { name: "asc" } }),
    db.team.findMany({ orderBy: { name: "asc" } }),
    db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, teamId: true, employed: true, roleKey: true } }),
    db.accessTemplate.findMany(),
  ]);
  return { tools, teams, people, templates };
}

/**
 * One-click starting points, all from the workbook: the person's own request, then what their team's
 * existing keys already reach, then anything agreed in advance for everyone.
 */
export async function picks(u: CurrentUser) {
  const [own, teamKeys, resources, templates, tools] = await Promise.all([
    db.request.findMany({ where: { requesterId: u.id, state: "DRAFT", publicId: { startsWith: "R-" } }, orderBy: { publicId: "asc" } }),
    db.credential.findMany({ where: { teamId: u.teamId, source: "IMPORTED" }, orderBy: { keyId: "asc" } }),
    db.resource.findMany(), db.accessTemplate.findMany(), db.tool.findMany(),
  ]);
  const keys = [...new Set([...own.map((r) => r.resourceKey!), ...teamKeys.map((c) => c.resourceKey), ...templates.filter((t) => t.autoApprove).map((t) => t.resourceKey)])].slice(0, 4);
  return keys.map((key) => {
    const res = resources.find((r) => r.key === key)!, tpl = templates.find((t) => t.key === res.templateKey) ?? null;
    const draft = own.find((r) => r.resourceKey === key);
    const ev = evaluate({ sensitivity: res.sensitivity, permission: res.minPermission, reach: res.minReach, environment: "Production", resourceKnown: true, serious: res.serious, emergency: !!draft?.emergency }, res, tpl, tpl?.maxDays ?? 90);
    const from = draft ? `Your request ${draft.publicId}` : teamKeys.some((c) => c.resourceKey === key) ? "Your team already uses this" : "Agreed for everyone";
    return { resourceKey: key, requestId: draft?.publicId ?? null, emergency: !!draft?.emergency, label: tpl?.name ?? res.name, tool: tools.find((t) => t.id === res.toolId)!.name, from, approval: draft?.emergency ? "Admin is paged" : ev.auto ? "No approval needed" : `Needs ${ev.slots.map((s) => ({ TOOL_ADMIN: "tool admin", OWNER: "business owner", MANAGER: "manager", SECURITY: "Security" })[s]).join(" + ")}` };
  });
}

/** A renewal is for the same purpose as the loan it extends. */
async function purposeOf(r: Request) {
  const loan = r.type === "RENEWAL" && r.loanId ? await db.loan.findUnique({ where: { id: r.loanId } }) : null;
  return loan?.purpose ?? purposeSentence(r.application, r.action, r.process);
}

async function requestRow(r: Request, d: Dir, u: CurrentUser) {
  const approvals = await db.approval.findMany({ where: { requestId: r.id, round: r.round } });
  const pending = approvals.filter((a) => a.status === "PENDING");
  return {
    id: r.publicId, type: r.type, state: r.state, emergency: r.emergency, application: r.application || "Untitled request", tool: d.tool(r.toolId), requester: d.user(r.requesterId),
    team: d.team(r.teamId), purpose: await purposeOf(r), riskLevel: r.riskLevel, permission: r.permission, submittedAt: r.submittedAt, neededBy: r.neededBy,
    dueAt: pending.length ? new Date(Math.min(...pending.map((a) => a.dueAt.getTime()))) : null, waitingFor: pending.map((a) => d.user(a.approverId)),
    mine: r.requesterId === u.id, myTurn: pending.some((a) => a.approverId === u.id), escalated: approvals.some((a) => a.escalated && a.status === "PENDING"),
    sourceText: r.sourceText,
  };
}

export async function listRequests(u: CurrentUser, filter: string) {
  const all = await db.request.findMany({ orderBy: [{ emergency: "desc" }, { createdAt: "desc" }] });
  const d = await directory();
  const rows: Awaited<ReturnType<typeof requestRow>>[] = [];
  for (const r of all) {
    // Other people's drafts are private.
    if (r.state === "DRAFT" && r.requesterId !== u.id) continue;
    if (!(await canSee(db, u, r))) continue;
    rows.push(await requestRow(r, d, u));
  }
  const at = await now();
  const f: Record<string, (x: (typeof rows)[number]) => boolean> = {
    mine: (x) => x.mine, pending: (x) => x.mine && ["SUBMITTED", "VALIDATING", "AWAITING_APPROVAL", "APPROVED", "ISSUING"].includes(x.state),
    attention: (x) => x.mine && ["DRAFT", "CHANGES_REQUESTED", "BLOCKED", "ISSUE_FAILED"].includes(x.state),
    inbox: (x) => x.myTurn, awaiting: (x) => x.state === "AWAITING_APPROVAL", highrisk: (x) => x.state === "AWAITING_APPROVAL" && x.riskLevel === "HIGH",
    emergency: (x) => x.emergency && x.state !== "DRAFT", sla: (x) => x.state === "AWAITING_APPROVAL" && !!x.dueAt && x.dueAt.getTime() - at.getTime() < 120 * 60_000,
    escalated: (x) => x.escalated, decided: (x) => ["REJECTED", "FULFILLED", "APPROVED", "CHANGES_REQUESTED", "RESOLVED_WITHOUT_KEY"].includes(x.state),
  };
  return f[filter] ? rows.filter(f[filter]) : rows;
}

export async function requestDetail(u: CurrentUser, publicId: string) {
  const r = await getRequest(db, publicId);
  if (!(await canSee(db, u, r)) || (r.state === "DRAFT" && r.requesterId !== u.id)) throw forbid();
  const d = await directory();
  const resource = r.resourceKey ? await db.resource.findUnique({ where: { key: r.resourceKey } }) : null;
  const tool = r.toolId ? await db.tool.findUnique({ where: { id: r.toolId } }) : null;
  const effective = await withDefaults(db, r);
  const complete = effective.permission && effective.reach && effective.sensitivity;
  const evaluation = r.emergency && resource ? await assess(db, { ...r, permission: resource.minPermission, reach: resource.minReach, sensitivity: resource.sensitivity }) : complete ? await assess(db, effective) : null;
  const approvals = await db.approval.findMany({ where: { requestId: r.id }, orderBy: [{ round: "asc" }, { slot: "asc" }] });
  const job = await db.issuanceJob.findFirst({ where: { requestId: r.id } });
  const loan = await db.loan.findFirst({ where: r.loanId ? { id: r.loanId } : { requestId: r.id } });
  const credential = loan ? await db.credential.findUnique({ where: { id: loan.credentialId } }) : null;
  const relatedWhere: Prisma.CredentialWhereInput[] = [];
  if (r.resourceKey) relatedWhere.push({ resourceKey: r.resourceKey });
  if (r.toolId) relatedWhere.push({ toolId: r.toolId, creatorName: d.user(r.requesterId) });
  const reviewer = r.requesterId !== u.id;
  const related = relatedWhere.length ? await db.credential.findMany({ where: { OR: relatedWhere, id: { not: credential?.id ?? "" } }, orderBy: { keyId: "asc" }, take: 6 }) : [];
  const matches = r.matchChecked && r.toolId && r.resourceKey ? await findMatches(db, { toolId: r.toolId, resourceKey: r.resourceKey, permission: r.permission }) : [];
  const mine = approvals.find((a) => a.round === r.round && a.approverId === u.id && a.status === "PENDING");
  const granted = r.granted as { permission: string; reach: string } | null;
  const canNarrow = !!resource && !!granted && ((PERMISSION_RANK[granted.permission] ?? 0) > PERMISSION_RANK[resource.minPermission] || (REACH_RANK[granted.reach] ?? 0) > REACH_RANK[resource.minReach]);
  return {
    request: { ...r, id: r.publicId },
    effective: { permission: effective.permission, reach: effective.reach, sensitivity: effective.sensitivity, resourceDetail: effective.resourceDetail, consequence: effective.consequence, offSwitch: effective.offSwitch, recallPlan: effective.recallPlan, rollbackPlan: effective.rollbackPlan, turnOffImpact: effective.turnOffImpact, durationDays: effective.durationDays, reviewDate: effective.reviewDate },
    names: { requester: d.user(r.requesterId), borrower: d.user(r.borrowerId), team: d.team(r.teamId), lead: d.user(r.leadId), backupTeam: d.team(r.backupTeamId), tool: d.tool(r.toolId), techAdmin: tool ? d.user(tool.adminId) : "", backupAdmin: tool ? d.user(tool.backupAdminId) : "" },
    purpose: await purposeOf(r), resource, evaluation,
    approvals: approvals.map((a) => ({ ...a, approver: d.user(a.approverId), current: a.round === r.round })),
    share: r.shareStatus && r.matchCredId ? await (async () => { const c = await db.credential.findUnique({ where: { id: r.matchCredId! } }); return { status: r.shareStatus, owner: d.user(c!.ownerId!), output: c!.sharedOutput, keyId: c!.keyId, mine: c!.ownerId === u.id }; })() : null,
    job: job ? { status: job.status, attempts: job.attempts, error: job.error, reference: job.reference } : null,
    loan: loan && credential ? { id: loan.publicId, keyId: credential.keyId } : null,
    related: reviewer || r.emergency ? related.map((c) => ({ keyId: c.keyId, connects: c.connects, capability: c.capability, owner: c.ownerId ? d.user(c.ownerId) : null, notice: c.notice, status: c.status })) : [],
    matches, errors: r.state === "DRAFT" || r.state === "BLOCKED" || r.state === "CHANGES_REQUESTED" ? await fieldErrors(db, r) : {},
    history: await db.auditEvent.findMany({ where: { subjectType: "request", subjectId: r.publicId }, orderBy: { id: "asc" } }),
    can: {
      edit: r.requesterId === u.id && ["DRAFT", "CHANGES_REQUESTED", "BLOCKED"].includes(r.state),
      decide: !!mine && r.state === "AWAITING_APPROVAL" && r.requesterId !== u.id && r.borrowerId !== u.id, narrow: canNarrow,
      withdraw: r.requesterId === u.id && ["AWAITING_APPROVAL", "CHANGES_REQUESTED", "BLOCKED", "ISSUE_FAILED"].includes(r.state),
      retry: r.state === "ISSUE_FAILED" && (r.requesterId === u.id || u.roleKey === "TOOL_ADMIN"),
    },
  };
}

function credentialRow(c: Credential, d: Dir, loan?: { publicId: string; status: string } | null) {
  return {
    keyId: c.keyId, connects: c.connects, capability: c.capability, accessLevel: c.accessLevel, tool: d.tool(c.toolId), team: d.team(c.teamId),
    creator: c.creatorName ?? "Unknown", creatorEmployed: c.creatorEmployed, purpose: c.purpose, borrower: c.ownerId ? d.user(c.ownerId) : null,
    lastUsedAt: c.lastUsedAt, turnOffImpact: c.turnOffImpact, riskLevel: c.riskLevel, status: c.status, critical: c.critical, reviewDate: c.reviewDate, expiresAt: c.expiresAt,
    source: c.source, createdAt: c.createdAt, loan: loan?.publicId ?? null, loanStatus: loan?.status ?? null, running: c.status === "ACTIVE", notice: c.notice,
    overprivileged: !!c.recommendedPermission,
  };
}

export const VIEWS: Record<string, { label: string; test: (c: ReturnType<typeof credentialRow>, now: Date) => boolean }> = {
  all: { label: "All credentials", test: () => true },
  noborrower: { label: "No borrower", test: (c) => !c.borrower },
  unknownpurpose: { label: "Unknown purpose", test: (c) => !c.purpose },
  former: { label: "Former employee", test: (c) => c.creatorEmployed === false },
  unused: { label: "Unused 6 months", test: (c, at) => !!c.lastUsedAt && c.lastUsedAt < addDays(at, -182) && c.status !== "REVOKED" },
  overprivileged: { label: "Overprivileged", test: (c) => c.overprivileged },
  critical: { label: "Critical dependencies", test: (c) => c.critical },
  highrisk: { label: "High risk", test: (c) => c.riskLevel === "HIGH" },
  outside: { label: "Found outside Custody", test: (c) => c.source === "IMPORTED" && !c.loan },
  overdue: { label: "Overdue reviews", test: (c, at) => !!c.reviewDate && c.reviewDate < at && c.status === "ACTIVE" },
};

/** Inventory is for administrators. Managers see their own team's keys. */
export async function inventory(u: CurrentUser, q: URLSearchParams) {
  if (u.roleKey === "REQUESTER") throw forbid("The inventory is for administrators and managers.");
  const where: Prisma.CredentialWhereInput = u.roleKey === "MANAGER" ? { teamId: { in: u.managerOf.map((t) => t.id) } } : {};
  const d = await directory();
  const loans = new Map((await db.loan.findMany()).map((l) => [l.credentialId, l]));
  const at = await now();
  const all = (await db.credential.findMany({ where, orderBy: { keyId: "asc" } })).map((c) => credentialRow(c, d, loans.get(c.id)));
  const view = VIEWS[q.get("view") ?? "all"] ?? VIEWS.all;
  const text = (q.get("q") ?? "").toLowerCase();
  let rows = all.filter((c) => view.test(c, at)
    && (!text || [c.keyId, c.connects, c.capability, c.creator, c.borrower, c.team, c.tool, c.purpose].join(" ").toLowerCase().includes(text))
    && (!q.get("tool") || c.tool === q.get("tool")) && (!q.get("access") || c.accessLevel === q.get("access")) && (!q.get("risk") || c.riskLevel === q.get("risk")) && (!q.get("status") || c.status === q.get("status")));
  const sort = (q.get("sort") ?? "keyId") as "keyId", dir = q.get("dir") === "desc" ? -1 : 1;
  rows = rows.sort((a, b) => {
    const x = a[sort] as unknown, y = b[sort] as unknown;
    const c = x instanceof Date && y instanceof Date ? x.getTime() - y.getTime() : String(x ?? "").localeCompare(String(y ?? ""), "en", { numeric: true });
    return c * dir;
  });
  const size = 12, pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(pages, Math.max(1, Number(q.get("page")) || 1));
  return {
    rows: rows.slice((page - 1) * size, page * size), allRows: rows, total: rows.length, page, pages,
    views: Object.entries(VIEWS).map(([key, v]) => ({ key, label: v.label, count: all.filter((c) => v.test(c, at)).length })),
    tools: [...new Set(all.map((c) => c.tool))].sort(),
  };
}

export async function csv(u: CurrentUser, q: URLSearchParams) {
  const { allRows } = await inventory(u, q);
  const cols = ["keyId", "connects", "capability", "accessLevel", "tool", "team", "creator", "creatorEmployed", "borrower", "purpose", "lastUsedAt", "turnOffImpact", "riskLevel", "status", "reviewDate", "expiresAt", "source"] as const;
  const cell = (v: unknown) => {
    let s = v == null ? "Unknown" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
    return `"${s.replaceAll('"', '""')}"`;
  };
  return [cols.join(","), ...allRows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n");
}

export async function credentialDetail(u: CurrentUser, keyId: string) {
  const { c, l } = await visibleCredential(db, u, keyId);
  const d = await directory();
  const requests = l ? await db.request.findMany({ where: { OR: [{ loanId: l.id }, { id: l.requestId ?? "none" }] }, orderBy: { createdAt: "asc" } }) : [];
  const approvals = requests.length ? await db.approval.findMany({ where: { requestId: { in: requests.map((r) => r.id) }, status: "APPROVED" } }) : [];
  return {
    credential: { ...credentialRow(c, d, l), reach: c.reach, sensitivity: c.sensitivity, environment: c.environment, sharedOutput: c.sharedOutput, confirmRun: c.confirmRun, reviewStage: c.reviewStage, pauseDueAt: c.pauseDueAt, pendingBorrower: c.pendingBorrowerId ? d.user(c.pendingBorrowerId) : null, transferDueAt: c.transferDueAt },
    loan: l ? { ...l, borrower: d.user(l.borrowerId), backupTeam: d.team(l.backupTeamId), lead: d.user(l.leadId) } : null,
    dependencies: await dependencies(db, c),
    risk: factors({ sensitivity: c.sensitivity, permission: c.accessLevel, reach: c.reach, environment: c.environment, resourceKnown: !!c.resourceKey, serious: c.critical, emergency: false }),
    requests: requests.map((r) => ({ id: r.publicId, type: r.type, state: r.state })),
    approvedBy: approvals.map((a) => ({ name: d.user(a.approverId), reason: a.reason, narrowed: a.narrowed })),
    history: await db.auditEvent.findMany({ where: { OR: [{ subjectType: "credential", subjectId: c.keyId }, { subjectType: "request", subjectId: { in: requests.map((r) => r.publicId) } }] }, orderBy: { id: "asc" } }),
    can: abilities(u, c, l, await now()),
  };
}

export async function myLoans(u: CurrentUser) {
  const d = await directory();
  const teamIds = u.managerOf.map((t) => t.id);
  const loans = await db.loan.findMany({ orderBy: { startedAt: "desc" } });
  const creds = new Map((await db.credential.findMany()).map((c) => [c.id, c]));
  return loans.filter((l) => {
    const c = creds.get(l.credentialId)!;
    return u.roleKey === "SECURITY" || u.roleKey === "TOOL_ADMIN" || l.borrowerId === u.id || (!!c.teamId && teamIds.includes(c.teamId));
  }).map((l) => {
    const c = creds.get(l.credentialId)!;
    return { id: l.publicId, keyId: c.keyId, application: c.connects, borrower: d.user(l.borrowerId), mine: l.borrowerId === u.id, access: l.accessLimit, permission: l.permission, status: l.status, reviewDate: c.reviewDate, expiresAt: c.expiresAt, emergency: l.emergency, running: c.status === "ACTIVE" };
  });
}

export async function dashboard(u: CurrentUser) {
  const at = await now();
  const [mine, loans, notes] = await Promise.all([listRequests(u, "all"), myLoans(u), db.notification.findMany({ where: { userId: u.id }, orderBy: { createdAt: "desc" }, take: 6 })]);
  const claim = await db.credential.findMany({ where: { OR: [{ pendingBorrowerId: u.id }, { creatorName: u.name, ownerId: null, status: "ACTIVE" }] }, orderBy: { keyId: "asc" } });
  const myLoansList = loans.filter((l) => l.mine);
  type M = { label: string; value: number; href: string; tone?: string };
  let metrics: M[];
  if (u.roleKey === "REQUESTER") metrics = [
    { label: "My active loans", value: myLoansList.filter((l) => l.status === "ACTIVE").length, href: "/loans" },
    { label: "Pending requests", value: mine.filter((r) => r.mine && ["AWAITING_APPROVAL", "APPROVED", "ISSUING"].includes(r.state)).length, href: "/requests?filter=pending" },
    { label: "Needing my attention", value: mine.filter((r) => r.mine && ["DRAFT", "CHANGES_REQUESTED", "BLOCKED", "ISSUE_FAILED"].includes(r.state)).length, href: "/requests?filter=attention", tone: "warn" },
    { label: "Reviews in 30 days", value: myLoansList.filter((l) => l.status === "ACTIVE" && l.reviewDate && l.reviewDate < addDays(at, 30)).length, href: "/loans?due=1" },
  ];
  else if (u.roleKey === "MANAGER") metrics = await approverMetrics(u, at, mine);
  else {
    const inv = await inventory(u, new URLSearchParams());
    const v = (k: string) => inv.views.find((x) => x.key === k)!.count;
    metrics = [
      { label: "Total credentials", value: v("all"), href: "/inventory" },
      { label: "Without a borrower", value: v("noborrower"), href: "/inventory?view=noborrower", tone: "warn" },
      { label: "Unknown purpose", value: v("unknownpurpose"), href: "/inventory?view=unknownpurpose", tone: "warn" },
      { label: "Active loans", value: loans.filter((l) => l.status === "ACTIVE").length, href: "/loans" },
      { label: "Overdue reviews", value: v("overdue"), href: "/inventory?view=overdue" },
      { label: "High-risk credentials", value: v("highrisk"), href: "/inventory?view=highrisk", tone: "bad" },
      { label: "Found outside Custody", value: v("outside"), href: "/inventory?view=outside" },
      { label: "Security events", value: await db.auditEvent.count({ where: { category: "security" } }), href: "/audit?category=security" },
    ];
  }
  // Keys that can change things and have nobody answering for them.
  const teamIds = u.managerOf.map((t) => t.id);
  const ownerless = u.roleKey === "REQUESTER" ? [] : (await db.credential.findMany({ where: { ownerId: null, status: "ACTIVE", accessLevel: { in: ["WRITE", "ADMIN"] }, ...(u.roleKey === "MANAGER" ? { teamId: { in: teamIds } } : {}) }, orderBy: [{ critical: "desc" }, { keyId: "asc" }] })).map((c) => ({ keyId: c.keyId, connects: c.connects, critical: c.critical }));
  const reviews = (await db.credential.findMany({ where: { reviewStage: { gte: 1 }, status: { in: ["ACTIVE", "SUSPENDED"] } }, orderBy: { reviewDate: "asc" } }))
    .filter((c) => u.roleKey === "SECURITY" || c.ownerId === u.id || (c.reviewStage >= 2 && !!c.teamId && teamIds.includes(c.teamId)) || (c.reviewStage >= 3 && u.name === "Department Head")).map((c) => ({ keyId: c.keyId, connects: c.connects }));
  const shares = [];
  for (const r of await db.request.findMany({ where: { shareStatus: "PENDING" } })) {
    const c = await db.credential.findUnique({ where: { id: r.matchCredId! } });
    if (c?.ownerId === u.id) shares.push({ id: r.publicId, output: c.sharedOutput, who: (await db.user.findUnique({ where: { id: r.requesterId } }))!.name });
  }
  const numbers = u.roleKey === "SECURITY" || u.roleKey === "TOOL_ADMIN" ? await successNumbers() : [];
  return { ownerless, reviews, shares, numbers, picks: u.roleKey === "REQUESTER" ? await picks(u) : [],
    metrics, approver: u.roleKey !== "REQUESTER" ? await approverMetrics(u, at, mine) : null,
    own: mine.filter((r) => r.mine), team: u.roleKey === "MANAGER" ? mine.filter((r) => !r.mine) : [],
    inbox: mine.filter((r) => r.myTurn), requests: mine.filter((r) => r.mine && !["RESOLVED_WITHOUT_KEY", "WITHDRAWN", "REJECTED", "FULFILLED"].includes(r.state)),
    recent: mine.filter((r) => ["REJECTED", "FULFILLED", "RESOLVED_WITHOUT_KEY"].includes(r.state)).slice(0, 5),
    loans: myLoansList.slice(0, 6), notifications: notes,
    attention: claim.map((c) => ({ keyId: c.keyId, connects: c.connects, pending: c.pendingBorrowerId === u.id })),
  };
}

async function approverMetrics(u: CurrentUser, at: Date, rows: Awaited<ReturnType<typeof listRequests>>) {
  const waiting = rows.filter((r) => r.state === "AWAITING_APPROVAL");
  return [
    { label: "Awaiting my decision", value: rows.filter((r) => r.myTurn).length, href: "/requests?filter=inbox", tone: "warn" },
    { label: "High-risk waiting", value: waiting.filter((r) => r.riskLevel === "HIGH").length, href: "/requests?filter=highrisk" },
    { label: "Emergencies", value: rows.filter((r) => r.emergency && r.state !== "DRAFT").length, href: "/requests?filter=emergency", tone: "bad" },
    { label: "Due within 2 hours", value: waiting.filter((r) => r.dueAt && r.dueAt.getTime() - at.getTime() < 7_200_000).length, href: "/requests?filter=sla" },
    { label: "Decided", value: rows.filter((r) => ["REJECTED", "FULFILLED"].includes(r.state)).length, href: "/requests?filter=decided" },
    { label: "Escalated", value: rows.filter((r) => r.escalated).length, href: "/requests?filter=escalated" },
  ];
}

export async function auditLog(u: CurrentUser, q: URLSearchParams) {
  if (u.roleKey !== "SECURITY" && u.roleKey !== "TOOL_ADMIN") throw forbid("The audit log is for administrators and Security.");
  const where: Prisma.AuditEventWhereInput = {};
  if (q.get("category")) where.category = q.get("category")!;
  const s = q.get("q");
  if (s) where.OR = ["actorName", "action", "subjectId", "reason"].map((k) => ({ [k]: { contains: s, mode: "insensitive" } }));
  const size = 25, total = await db.auditEvent.count({ where }), pages = Math.max(1, Math.ceil(total / size)), page = Math.min(pages, Math.max(1, Number(q.get("page")) || 1));
  return { rows: await db.auditEvent.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * size, take: size }), total, page, pages };
}
export { riskLevel, notFound };
