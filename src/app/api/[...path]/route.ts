import { NextRequest, NextResponse } from "next/server";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import { currentUser, login, logout, requireUser, signup, type CurrentUser } from "@/server/auth";
import { advance, now } from "@/server/clock";
import { tick } from "@/server/tick";
import { seed } from "@/server/seed";
import * as views from "@/server/views";
import * as requests from "@/server/requests";
import { lifecycle } from "@/server/lifecycle";
import * as gov from "@/server/governance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A hosted demo starts fresh for a new visitor: the clock runs, so old data would look long overdue. */
async function freshenHostedDemo() {
  if (!process.env.VERCEL) return;
  // Only one request wins this update, so only one reset runs.
  const claimed = await db.setting.updateMany({ where: { id: 1, realAnchor: { lt: new Date(Date.now() - 2 * 3600_000) } }, data: { realAnchor: new Date() } });
  if (claimed.count) await seed(null, true);
}
const demo = () => process.env.DEMO_MODE === "true";
type Ctx = { u: CurrentUser; p: string[]; q: URLSearchParams; body: Record<string, unknown> };
type Handler = (c: Ctx) => Promise<unknown>;

const routes: [string, RegExp, Handler][] = [
  ["GET", /^me$/, async ({ u }) => ({
    user: { id: u.id, name: u.name, role: u.roleKey, team: u.team.name, teamId: u.teamId },
    unread: await db.notification.count({ where: { userId: u.id, read: false } }),
    inbox: await db.approval.count({ where: { approverId: u.id, status: "PENDING" } }),
    now: await now(), demo: demo(), failNext: (await db.setting.findUnique({ where: { id: 1 } }))?.failNext ?? false,
  })],
  ["GET", /^meta$/, ({ u }) => views.meta(u)],
  ["GET", /^dashboard$/, ({ u }) => views.dashboard(u)],
  ["GET", /^requests$/, ({ u, q }) => views.listRequests(u, q.get("filter") ?? "all")],
  ["POST", /^requests$/, async ({ u, body }) => ({ id: (await requests.createDraft(u, !!body.emergency, body.resourceKey ? String(body.resourceKey) : undefined)).publicId })],
  ["GET", /^requests\/([\w-]+)$/, ({ u, p }) => views.requestDetail(u, p[0])],
  ["PATCH", /^requests\/([\w-]+)$/, async ({ u, p, body }) => { await requests.updateDraft(u, p[0], body); return views.requestDetail(u, p[0]); }],
  ["POST", /^requests\/([\w-]+)\/connections$/, async ({ u, p }) => ({ matches: await requests.checkConnections(u, p[0]) })],
  ["POST", /^requests\/([\w-]+)\/reuse$/, ({ u, p, body }) => requests.reuseExisting(u, p[0], String(body.credentialId))],
  ["POST", /^requests\/([\w-]+)\/submit$/, ({ u, p }) => requests.submit(u, p[0])],
  ["POST", /^requests\/([\w-]+)\/decision$/, ({ u, p, body }) => requests.decide(u, p[0], body)],
  ["POST", /^requests\/([\w-]+)\/withdraw$/, ({ u, p }) => requests.withdraw(u, p[0])],
  ["POST", /^requests\/([\w-]+)\/retry$/, ({ u, p }) => requests.retryIssue(u, p[0])],
  ["POST", /^requests\/([\w-]+)\/share$/, ({ u, p, body }) => requests.answerShare(u, p[0], body.yes === true)],
  ["GET", /^governance$/, ({ u }) => gov.governance(u)],
  ["POST", /^governance\/found$/, ({ u, body }) => gov.recordFoundKey(u, body)],
  ["POST", /^governance\/checked$/, ({ u, body }) => gov.markChecked(u, String(body.toolId))],
  ["POST", /^governance\/rule$/, ({ u, body }) => gov.setRule(u, String(body.key), body.autoApprove === true)],
  ["POST", /^governance\/left$/, ({ u, body }) => gov.markLeft(u, String(body.userId))],
  ["GET", /^loans$/, ({ u }) => views.myLoans(u)],
  ["GET", /^inventory$/, async ({ u, q }) => { const { allRows, ...rest } = await views.inventory(u, q); return rest; }],
  ["GET", /^credentials\/([\w-]+)$/, ({ u, p }) => views.credentialDetail(u, p[0])],
  ["POST", /^credentials\/([\w-]+)\/actions$/, ({ u, p, body }) => lifecycle(u, p[0], body)],
  ["GET", /^notifications$/, ({ u }) => db.notification.findMany({ where: { userId: u.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 })],
  ["POST", /^notifications\/read$/, ({ u, body }) => db.notification.updateMany({ where: { userId: u.id, ...(body.id ? { id: String(body.id) } : {}) }, data: { read: true } })],
  ["GET", /^audit$/, ({ u, q }) => views.auditLog(u, q)],
  // Demo controls. Available only when DEMO_MODE=true.
  ["POST", /^demo\/clock$/, async ({ body }) => {
    const m = Number(body.minutes);
    if (![10, 120, 1440, 43200].includes(m)) throw new AppError(400, "Unsupported time step.");
    await advance(m); await tick();
  }],
  ["POST", /^demo\/fail-next$/, ({ body }) => db.setting.update({ where: { id: 1 }, data: { failNext: !!body.on } })],
  ["POST", /^demo\/reset$/, ({ u }) => seed({ name: u.name, roleKey: u.roleKey }, true)],
];

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  try {
    let body: Record<string, unknown> = {};
    if (req.method !== "GET") {
      // JSON only, and only from this origin, so another site can't post on a signed-in user's behalf.
      const origin = req.headers.get("origin");
      if (origin && new URL(origin).host !== req.headers.get("host")) throw new AppError(403, "Cross-site request refused.");
      if (!req.headers.get("content-type")?.includes("application/json")) throw new AppError(415, "Send JSON.");
      body = await req.json().catch(() => ({}));
    }
    if (path === "auth/login" && req.method === "POST") { await login(String(body.email ?? ""), String(body.password ?? "")); return NextResponse.json({ ok: true }); }
    if (path === "auth/signup" && req.method === "POST") { await signup(body); return NextResponse.json({ ok: true }); }
    if (path === "auth/teams" && req.method === "GET") return NextResponse.json(await db.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }));
    if (path === "auth/logout" && req.method === "POST") { await logout(); return NextResponse.json({ ok: true }); }
    if (path === "auth/demo-accounts" && req.method === "GET") {
      if (!demo()) return NextResponse.json({ accounts: [], password: null });
      await freshenHostedDemo();
      const accounts = await db.user.findMany({ where: { demoListed: true }, include: { team: true }, orderBy: { id: "asc" } });
      return NextResponse.json({ accounts: accounts.map((a) => ({ name: a.name, email: a.email, role: a.roleKey, team: a.team.name })), password: process.env.DEMO_PASSWORD });
    }
    const u = (await currentUser()) ?? (await requireUser());
    if (path.startsWith("demo/") && !demo()) throw new AppError(404, "Not found.");
    await tick();
    if (path === "inventory/export" && req.method === "GET") {
      return new NextResponse(await views.csv(u, req.nextUrl.searchParams), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="custody-inventory.csv"' } });
    }
    for (const [method, pattern, fn] of routes) {
      const m = method === req.method && path.match(pattern);
      if (m) return NextResponse.json((await fn({ u, p: m.slice(1), q: req.nextUrl.searchParams, body })) ?? { ok: true });
    }
    throw new AppError(404, "Not found.");
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message, fields: e.fields }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong on our side. Try again." }, { status: 500 });
  }
}
export { handle as GET, handle as POST, handle as PATCH };
