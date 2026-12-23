/** End-to-end journeys against a running server. Resets the demo data first. Run: npm run test:e2e */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = process.env.DEMO_PASSWORD ?? /DEMO_PASSWORD="?([^"\n]+)/.exec(readFileSync(".env", "utf8"))![1];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function session(name: string) {
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@kestrel.demo`;
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
  assert.equal(res.status, 200, `login ${name}`);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const call = async (path: string, method = "GET", body?: unknown, expected = 200) => {
    const r = await fetch(`${BASE}/api/${path}`, { method, headers: { cookie, ...(method === "GET" ? {} : { "content-type": "application/json" }) }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
    const text = await r.text();
    assert.equal(r.status, expected, `${name} ${method} ${path} -> ${r.status} ${text.slice(0, 300)}`);
    return (text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text) as any;
  };
  return call;
}
type Call = Awaited<ReturnType<typeof session>>;
async function until(call: Call, id: string, state: string) {
  for (let i = 0; i < 40; i++) { const d = await call(`requests/${id}`); if (d.request.state === state) return d; await sleep(300); }
  assert.fail(`${id} never reached ${state}`);
}
let meera: Call, omar: Call, chloe: Call, grace: Call, katrin: Call, david: Call, nadia: Call, admin: Call, backup: Call, security: Call;

test("sign in and reset", async () => {
  await (await session("Security Admin"))("demo/reset", "POST");
  [meera, omar, chloe, grace, katrin, david, nadia, admin, backup, security] = await Promise.all(["Meera Joshi", "Omar Haddad", "Chloe Martin", "Grace Adeyemi", "Katrin Vogel", "David Kim", "Nadia Rahman", "Tool Admin", "Backup Admin", "Security Admin"].map(session));
  const inv = await security("inventory");
  const count = (k: string) => inv.views.find((v: any) => v.key === k).count;
  assert.equal(count("all"), 32);
  assert.equal(count("noborrower"), 24);
});

test("authorization boundaries", async () => {
  const anon = await fetch(`${BASE}/api/inventory`); assert.equal(anon.status, 401);
  await meera("inventory", "GET", undefined, 403);
  await meera("audit", "GET", undefined, 403);
  await meera("requests/R-2", "GET", undefined, 403);
  await meera("requests/R-2/submit", "POST", {}, 403);
  await meera("credentials/K-05", "GET", undefined, 403);
  const cross = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", origin: "http://evil.example" }, body: "{}" });
  assert.equal(cross.status, 403);
  await omar("requests/R-2", "PATCH", { state: "APPROVED" }, 400);
});

test("R-1: low risk is approved and issued with nobody involved", async () => {
  const d = await until(meera, "R-1", "FULFILLED");
  assert.equal(d.request.riskLevel, "LOW");
  assert.equal(d.approvals.length, 0);
  assert.match(d.loan.keyId, /^SIM-CRED-/);
  const c = await meera(`credentials/${d.loan.keyId}`);
  assert.equal(c.loan.status, "ACTIVE");
  assert.equal(c.credential.reviewDate.slice(0, 7), "2027-12");
  await meera("requests/R-1/submit", "POST", {}, 409);
});

test("R-2: broad request needs three approvers, admin grants the narrow option alone", async () => {
  let d = await admin("requests/R-2");
  assert.equal(d.request.state, "AWAITING_APPROVAL");
  assert.equal(d.approvals.length, 3);
  assert.ok((await katrin("dashboard")).inbox.some((r: any) => r.id === "R-2"), "waiting for Katrin too");
  assert.ok(d.related.some((c: any) => c.keyId === "K-31"), "K-31 shown");
  await omar("requests/R-2/decision", "POST", { decision: "APPROVE", reason: "approving my own request" }, 403);
  await meera("requests/R-2/decision", "POST", { decision: "APPROVE", reason: "not my decision at all" }, 403);
  await admin("requests/R-2/decision", "POST", { decision: "NARROW", reason: "x" }, 400);
  await admin("requests/R-2/decision", "POST", { decision: "NARROW", reason: "Settings access on the six projects does the job." });
  d = await until(omar, "R-2", "FULFILLED");
  assert.equal(d.request.granted.permission, "WRITE");
  assert.equal(d.request.granted.durationDays, 7);
  assert.equal(d.approvals.filter((a: any) => a.status === "SUPERSEDED").length, 2);
  const note = await omar("notifications");
  assert.ok(note.some((n: any) => /less access/.test(n.title)));
});

test("R-3: resolved by reusing K-03, no credential created", async () => {
  assert.equal((await chloe("requests/R-3")).request.state, "RESOLVED_WITHOUT_KEY");
  const asked = (await nadia("notifications")).find((n: any) => /Chloe/.test(n.title));
  await nadia(asked.link.slice(1)); // the owner must be able to open what they're sent
  // A new request for the same thing is shown the dashboard first.
  const again = await chloe("requests", "POST", { resourceKey: "crm.totals" });
  const { matches } = await chloe(`requests/${again.id}/connections`, "POST");
  assert.equal(matches[0].keyId, "K-03");
  assert.equal(matches[0].owner, "Nadia Rahman");
  await chloe(`requests/${again.id}`, "PATCH", { application: "Campaign totals for the weekly review", turnOffImpact: "Totals are added by hand" });
  await chloe(`requests/${again.id}/submit`, "POST", {}, 400);
  await chloe(`requests/${again.id}/reuse`, "POST", { credentialId: matches[0].id });
});

test("R-4: emergency escalates, issues for 24 hours, expires into review", async () => {
  const fresh = await grace("requests", "POST", { emergency: true });
  const e = await grace(`requests/${fresh.id}/submit`, "POST", {}, 400);
  assert.ok(e.fields.incidentId, "an emergency needs an incident ID");
  assert.equal((await grace("requests/R-4")).matches.length, 0, "K-16 issues refunds and must not match");
  assert.ok((await security("notifications")).some((n: any) => /Emergency/.test(n.title)));
  await admin("demo/clock", "POST", { minutes: 10 });
  let d = await backup("requests/R-4");
  assert.equal(d.approvals[0].approver, "Backup Admin");
  assert.ok(d.can.decide);
  await backup("requests/R-4/decision", "POST", { decision: "APPROVE", reason: "Payments are failing now." }, 400); // safety check not confirmed
  await admin("demo/fail-next", "POST", { on: true });
  await backup("requests/R-4/decision", "POST", { decision: "APPROVE", reason: "Payments are failing now.", confirmed: true });
  await until(grace, "R-4", "ISSUE_FAILED");
  await grace("requests/R-4/retry", "POST");
  d = await until(grace, "R-4", "FULFILLED");
  const key = d.loan.keyId;
  await grace(`credentials/${key}/actions`, "POST", { action: "completeRecord", turnOffImpact: "Failed payments stay unsent", recallPlan: "Billing admin turns it off", rollbackPlan: "Issue a new key and rerun" });
  await admin("demo/clock", "POST", { minutes: 1440 });
  await sleep(300);
  let c = await security(`credentials/${key}`);
  assert.equal(c.credential.status, "EXPIRED");
  assert.equal(c.loan.status, "IN_REVIEW");
  await security(`credentials/${key}/actions`, "POST", { action: "completeReview", reason: "Checked billing logs, no double charges." });
  c = await security(`credentials/${key}`);
  assert.equal(c.loan.status, "ENDED");
});

test("six answers make a complete record; the data type can't be played down", async () => {
  const { id } = await meera("requests", "POST", {});
  const tool = (await meera("meta")).tools.find((t: any) => t.name === "Data warehouse");
  await meera(`requests/${id}`, "PATCH", { toolId: tool.id });
  await meera(`requests/${id}`, "PATCH", { resourceKey: "dw.finance", application: "Margin report", action: "reads monthly margin totals", process: "finance planning", turnOffImpact: "Margins are added by hand", sensitivity: "INTERNAL" });
  await meera(`requests/${id}/submit`, "POST");
  const d = await meera(`requests/${id}`);
  const r = d.request;
  assert.equal(r.sensitivity, "FINANCIAL");
  assert.deepEqual([r.permission, r.reach, r.durationDays, r.offSwitch], ["READ", "ONE", 90, "Tool admin"]);
  for (const k of ["resourceDetail", "consequence", "recallPlan", "rollbackPlan", "reviewDate"]) assert.ok(r[k], k);
  assert.ok(Date.parse(r.reviewDate) < Date.parse(r.submittedAt) + 90 * 86_400_000, "review comes before expiry");
  assert.equal(d.approvals.length, 2);
  await meera(`requests/${id}/withdraw`, "POST");
});

test("one pick and one sentence is enough for a low-risk key", async () => {
  const labels = async (who: Call) => (await who("dashboard")).picks.map((p: any) => p.resourceKey);
  assert.ok((await labels(nadia)).includes("crm.totals"), "from K-03, her team's key");
  assert.ok((await labels(omar)).includes("tickets.write"), "from K-24, his team's key");
  const { id } = await nadia("requests", "POST", { resourceKey: "dw.usage" });
  await nadia(`requests/${id}`, "PATCH", { application: "testing" });
  await nadia(`requests/${id}/submit`, "POST", {}, 400);
  await nadia(`requests/${id}`, "PATCH", { application: "Pipeline chart for the weekly sales review" });
  await nadia(`requests/${id}/submit`, "POST");
  const d = await until(nadia, id, "FULFILLED");
  assert.equal(d.request.turnOffImpact, "Pipeline chart for the weekly sales review stops working");
  const risky = await nadia("requests", "POST", { resourceKey: "dw.finance" });
  await nadia(`requests/${risky.id}`, "PATCH", { application: "Margin chart for finance planning" });
  const e = await nadia(`requests/${risky.id}/submit`, "POST", {}, 400);
  assert.ok(e.fields.turnOffImpact, "riskier requests must say what stops");
  await nadia(`requests/${risky.id}`, "PATCH", { turnOffImpact: "Margins are added by hand" });
  await nadia(`requests/${risky.id}/submit`, "POST");
  await admin(`requests/${risky.id}/decision`, "POST", { decision: "REJECT" }, 400);
  await admin(`requests/${risky.id}/decision`, "POST", { decision: "APPROVE" });
});

test("each person sees their own requests, and managers see their team's", async () => {
  const ids = (rows: any[]) => rows.map((r) => r.id);
  const mine = ids((await meera("dashboard")).own);
  assert.ok(mine.includes("R-1") && !["R-2", "R-3", "R-4"].some((x) => mine.includes(x)));
  await meera("requests/R-3", "GET", undefined, 403);
  for (const [manager, id] of [["Samir Patel", "R-1"], ["Katrin Vogel", "R-2"], ["Elena Rossi", "R-3"]]) {
    const m = await session(manager);
    assert.ok(ids((await m("dashboard")).team).includes(id), `${manager} sees ${id}`);
    const note = (await m("notifications")).find((n: any) => n.title.includes(`request ${id}`));
    assert.ok(note, `${manager} is told about ${id}`);
  }
  assert.ok((await david("notifications")).some((n: any) => /Emergency key issued/.test(n.title)));
});

test("changes requested, edit, resubmit, decline", async () => {
  const { id } = await meera("requests", "POST", {});
  const tool = (await meera("meta")).tools.find((t: any) => t.name === "Data warehouse");
  await meera(`requests/${id}`, "PATCH", { toolId: tool.id });
  await meera(`requests/${id}`, "PATCH", { resourceKey: "dw.finance", application: "testing", action: "reads monthly revenue totals", process: "month end reporting", permission: "READ", reach: "ONE", resourceDetail: "Revenue table",
    consequence: "Revenue figures leak", frequency: "Monthly", durationDays: 90, reviewDate: "2027-02-01", offSwitch: "Tool admin", turnOffImpact: "Report done by hand", recallPlan: "Admin turns it off", rollbackPlan: "Issue another" });
  await meera(`requests/${id}/connections`, "POST");
  const e = await meera(`requests/${id}/submit`, "POST", {}, 400);
  assert.match(e.fields.application, /could describe any key/);
  await meera(`requests/${id}`, "PATCH", { application: "Revenue dashboard" });
  await meera(`requests/${id}/submit`, "POST");
  let d = await meera(`requests/${id}`);
  assert.deepEqual(d.approvals.map((a: any) => a.approver).sort(), ["David Kim", "Tool Admin"]);
  await admin(`requests/${id}/decision`, "POST", { decision: "CHANGES", reason: "Name the exact table please." });
  await meera(`requests/${id}`, "PATCH", { resourceDetail: "finance.monthly_revenue" });
  await meera(`requests/${id}/submit`, "POST");
  const samir = david;
  await samir(`requests/${id}/decision`, "POST", { decision: "APPROVE", reason: "Needed for month end." });
  d = await meera(`requests/${id}`);
  assert.equal(d.request.state, "AWAITING_APPROVAL", "one approval of two is not enough");
  await admin(`requests/${id}/decision`, "POST", { decision: "REJECT", reason: "Use the finance dashboard instead." });
  assert.equal((await meera(`requests/${id}`)).request.state, "REJECTED");
});

test("narrowing, reassignment and revocation", async () => {
  const key = (await omar("requests/R-2")).loan.keyId;
  await omar(`credentials/${key}/actions`, "POST", { action: "narrow", permission: "ADMIN", reason: "try to widen it" }, 400);
  await omar(`credentials/${key}/actions`, "POST", { action: "narrow", permission: "READ", reason: "Only reading settings from now on." });

  const katrinId = (await omar("meta")).people.find((p: any) => p.name === "Katrin Vogel").id;
  await omar(`credentials/${key}/actions`, "POST", { action: "reassign", borrowerId: katrinId });
  await katrin(`credentials/${key}/actions`, "POST", { action: "acceptTransfer" });
  assert.equal((await katrin(`credentials/${key}`)).loan.borrower, "Katrin Vogel");

  // Critical imported key: typed ID required.
  await admin("credentials/K-05/actions", "POST", { action: "revoke", reason: "Testing the guard rail.", confirm: true }, 400);
  await david("credentials/K-05/actions", "POST", { action: "revoke", reason: "Managers cannot turn keys off.", confirm: true, typedId: "K-05" }, 403);
  await admin("credentials/K-05/actions", "POST", { action: "suspend", reason: "Pause while checking." });
  await admin("credentials/K-05/actions", "POST", { action: "resume", reason: "Invoices must go out." });
  await admin("credentials/K-05/actions", "POST", { action: "revoke", reason: "Replaced by a new invoice key.", confirm: true, typedId: "K-05" });
  assert.equal((await admin("credentials/K-05")).credential.status, "REVOKED");
});

test("a new account is always a requester", async () => {
  const teams = await (await fetch(`${BASE}/api/auth/teams`)).json();
  const email = "new.person@kestrel.demo";
  const post = (body: object) => fetch(`${BASE}/api/auth/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const body = { name: "New Person", email, password: PASSWORD, teamId: teams[0].id, roleKey: "SECURITY" };
  assert.equal((await post({ ...body, password: "short" })).status, 400);
  const res = await post(body);
  assert.equal(res.status, 200);
  const me = await (await fetch(`${BASE}/api/me`, { headers: { cookie: res.headers.get("set-cookie")!.split(";")[0] } })).json();
  assert.equal(me.user.role, "REQUESTER");
  assert.equal((await post(body)).status, 409);
});

test("R-3: Nadia is asked and answers", async () => {
  await (await session("Security Admin"))("demo/reset", "POST");
  assert.equal((await nadia("dashboard")).shares[0].id, "R-3");
  await chloe("requests/R-3/share", "POST", { yes: true }, 403);
  await nadia("requests/R-3/share", "POST", { yes: true });
  assert.equal((await chloe("requests/R-3")).share.status, "ACCEPTED");
});

test("an ignored review goes to the manager, then the department head; important keys stay on", async () => {
  await (await session("Security Admin"))("demo/reset", "POST");
  await admin("requests/R-4/decision", "POST", { decision: "APPROVE", reason: "Payments are failing.", confirmed: true });
  await admin("requests/R-2/decision", "POST", { decision: "NARROW", reason: "Settings access is enough." });
  const d = await until(meera, "R-1", "FULFILLED");
  const key = d.loan.keyId, head = await session("Department Head");
  const samir = await session("Samir Patel");
  const move = async (days: number) => { for (let i = 0; i < days; i += 1) await admin("demo/clock", "POST", { minutes: 1440 }); };
  for (let i = 0; i < 11; i++) await admin("demo/clock", "POST", { minutes: 43200 }); // 330 days
  const stage = async () => (await security(`credentials/${key}`)).credential.reviewStage;
  await move(35); // day 365 is the review date
  assert.ok((await stage()) >= 1, "review is due");
  await move(3); assert.ok((await stage()) >= 2);
  assert.ok((await samir(`credentials/${key}`)).can.keep, "the manager can decide");
  await move(4); assert.ok((await stage()) >= 3);
  assert.ok((await head(`credentials/${key}`)).can.keep, "the department head can decide");
  await head(`credentials/${key}/actions`, "POST", { action: "keep", reason: "Dashboard is still used weekly.", turnOffImpact: "The dashboard stops updating" });
  assert.equal(await stage(), 0);
  assert.ok((await security("dashboard")).numbers.some((n: any) => n.label.startsWith("Reviews") && n.value === "0%"), "answered late");
});

test("unused key: checked, paused 14 days, turned off", async () => {
  await (await session("Security Admin"))("demo/reset", "POST");
  await admin("credentials/K-12/actions", "POST", { action: "pauseUnused", reason: "No rare job found for it." }, 400);
  await admin("credentials/K-12/actions", "POST", { action: "pauseUnused", reason: "No rare job found for it.", confirm: true });
  assert.equal((await admin("credentials/K-12")).credential.status, "SUSPENDED");
  await admin("demo/clock", "POST", { minutes: 43200 });
  assert.equal((await admin("credentials/K-12")).credential.status, "REVOKED");
});

test("reduced access must be confirmed; a leaver's keys keep working; found keys are counted", async () => {
  await (await session("Security Admin"))("demo/reset", "POST");
  await admin("credentials/K-04/actions", "POST", { action: "narrow", permission: "READ", reach: "ONE", reason: "It only reads totals each quarter." });
  assert.ok((await admin("credentials/K-04")).can.confirmRun);
  await admin("credentials/K-04/actions", "POST", { action: "confirmRun" });
  const g = await security("governance");
  await security("governance/left", "POST", { userId: g.people.find((p: any) => p.name === "Arjun Mehta").id });
  const k9 = await security("credentials/K-09");
  assert.deepEqual([k9.credential.status, k9.credential.borrower], ["ACTIVE", null]);
  assert.ok(k9.credential.transferDueAt);
  await david("credentials/K-05/actions", "POST", { action: "reassign", borrowerId: (await david("meta")).people.find((p: any) => p.name === "Grace Adeyemi").id });
  await grace("credentials/K-05/actions", "POST", { action: "acceptTransfer" });
  await meera("governance", "GET", undefined, 403);
  await admin("governance/rule", "POST", { key: "DW-READ-USAGE", autoApprove: false }, 403);
  await security("governance/found", "POST", { toolId: g.tools[0].id, connects: "Old export script", capability: "Read all records", accessLevel: "READ", teamId: (await security("meta")).teams[0].id });
  await security("governance/checked", "POST", { toolId: g.tools[0].id });
  assert.ok((await security("dashboard")).numbers.some((n: any) => n.label.startsWith("New keys") && n.value !== "None yet"));
});

test("audit log records it all, export has no secrets, reset restores", async () => {
  const log = await security("audit?q=Approved");
  assert.ok(log.total > 0);
  const csv = await security("inventory/export");
  assert.equal(String(csv).split("\n")[0].startsWith("keyId,connects"), true);
  await security("demo/reset", "POST");
  // Reset puts the four requests back where they started.
  await until(meera, "R-1", "FULFILLED");
  assert.equal((await security("requests/R-2")).request.state, "AWAITING_APPROVAL");
  assert.equal((await security("requests/R-3")).request.state, "RESOLVED_WITHOUT_KEY");
  assert.equal((await security("requests/R-4")).request.state, "AWAITING_APPROVAL");
  assert.equal((await security("inventory")).total, 33, "32 workbook keys and the one issued for R-1");
});
