/** Takes the calls the screens make and runs them against the data in this browser. */
import { clear, db, load, save } from "./db";
import { AppError } from "./errors";
import { currentUser, login, logout, requireUser, setSignedIn, signup, type CurrentUser } from "./auth";
import { advance, now } from "./clock";
import { tick } from "./tick";
import { seed } from "./seed";
import * as views from "./views";
import * as requests from "./requests";
import { lifecycle } from "./lifecycle";
import * as gov from "./governance";
import { DEMO_PASSWORD } from "./password";

type Ctx = { u: CurrentUser; p: string[]; q: URLSearchParams; body: Record<string, unknown> };
type Handler = (c: Ctx) => Promise<unknown>;

const routes: [string, RegExp, Handler][] = [
  ["GET", /^me$/, async ({ u }) => ({
    user: { id: u.id, name: u.name, role: u.roleKey, team: u.team.name, teamId: u.teamId },
    unread: await db.notification.count({ where: { userId: u.id, read: false } }),
    inbox: await db.approval.count({ where: { approverId: u.id, status: "PENDING" } }),
    now: await now(), demo: true, failNext: (await db.setting.findUnique({ where: { id: 1 } }))?.failNext ?? false,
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

/* The demo clock runs, so data left for half a day would look long overdue: start fresh then. */
const USED = "custody-used";
async function ready() {
  load();
  const store = typeof localStorage === "undefined" ? null : localStorage;
  const stale = !!store && Date.now() - Number(store.getItem(USED) ?? 0) > 12 * 3600_000;
  if (stale || !(await db.setting.findUnique({ where: { id: 1 } }))) {
    try { await seed(); } catch (e) { clear(); save(); throw e; }
  }
  store?.setItem(USED, String(Date.now()));
}

async function run(method: string, url: string, body: Record<string, unknown>): Promise<unknown> {
  const { pathname, searchParams: q } = new URL(url, "http://app.local/");
  const path = pathname.slice(1);
  await ready();
  if (path === "auth/login" && method === "POST") { await login(String(body.email ?? ""), String(body.password ?? "")); return { ok: true }; }
  if (path === "auth/signup" && method === "POST") { await signup(body); return { ok: true }; }
  if (path === "auth/teams") return db.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  if (path === "auth/logout" && method === "POST") { await logout(); return { ok: true }; }
  if (path === "auth/demo-accounts") {
    const accounts = await db.user.findMany({ where: { demoListed: true }, include: { team: true }, orderBy: { id: "asc" } });
    return { accounts: accounts.map((a) => ({ name: a.name, email: a.email, role: a.roleKey, team: a.team.name })), password: DEMO_PASSWORD };
  }
  const u = (await currentUser()) ?? (await requireUser());
  await tick();
  if (path === "inventory/export") return views.csv(u, q);
  for (const [m, pattern, fn] of routes) {
    const found = m === method && path.match(pattern);
    if (found) return (await fn({ u, p: found.slice(1), q, body })) ?? { ok: true };
  }
  throw new AppError(404, "Not found.");
}

/* One call at a time, across tabs too, so two screens never overwrite each other. */
let queue: Promise<unknown> = Promise.resolve();
function alone<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request("custody", fn) as Promise<T>;
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

export type Result = { status: number; data: any };
export function handle(method: string, url: string, body: unknown = {}): Promise<Result> {
  return alone(async () => {
    try {
      const out = await run(method, url, JSON.parse(JSON.stringify(body ?? {})));
      // Copy through JSON so screens receive the same shapes a server would send.
      return { status: 200, data: JSON.parse(JSON.stringify(out)) };
    } catch (e) {
      if (e instanceof AppError) return { status: e.status, data: { error: e.message, fields: e.fields } };
      console.error(e);
      return { status: 500, data: { error: "Something went wrong on our side. Try again." } };
    } finally { save(); }
  });
}
export { setSignedIn };
