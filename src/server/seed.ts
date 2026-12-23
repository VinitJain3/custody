/**
 * Loads the demo organisation, the 32 keys and 4 requests. Source values come from data/kestrel.json,
 * which scripts/extract-workbook.py produces from the workbook. Missing facts stay empty (shown as Unknown).
 */
import bcrypt from "bcryptjs";
import data from "../../data/kestrel.json";
import { db } from "./db";
import { DEMO_START } from "./clock";
import { riskLevel } from "./policy";
import catalogue from "./catalogue";
import { checkConnections, reuseExisting, submit } from "./requests";

type Key = Record<string, string>;
const excelDate = (serial: string) => new Date(Date.UTC(1899, 11, 30) + Number(serial) * 86_400_000);
const unknown = (v?: string) => (!v || v === "Unknown" ? null : v);
const email = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@kestrel.demo`;

export async function seed(by: { name: string; roleKey: string } | null = null, isReset = false) {
  const password = process.env.DEMO_PASSWORD;
  if (!password) throw new Error("Set DEMO_PASSWORD in .env");
  const passwordHash = await bcrypt.hash(password, 10);
  await db.$transaction(async (t) => {
    // Keep sessions working across a reset by keeping stable user IDs.
    const sessions = await t.session.findMany();
    await t.$executeRawUnsafe(`TRUNCATE "AuditEvent","Notification","IssuanceJob","Incident","Approval","Loan","Request","Credential","AccessTemplate","Resource","Tool","Session","Team","User","Role","Setting" RESTART IDENTITY CASCADE`);
    await t.setting.create({ data: { id: 1, demoAnchor: DEMO_START, realAnchor: new Date() } });
    await t.role.createMany({ data: [{ key: "REQUESTER", name: "Requester" }, { key: "MANAGER", name: "Manager / business approver" }, { key: "TOOL_ADMIN", name: "Tool administrator" }, { key: "SECURITY", name: "Security administrator" }] });
    for (const name of catalogue.teams) await t.team.create({ data: { id: slug(name), name } });
    let order = 0;
    for (const p of catalogue.people) {
      await t.user.create({ data: { id: `u-${String(++order).padStart(2, "0")}-${slug(p.name)}`, name: p.name, email: email(p.name), passwordHash: p.employed ? passwordHash : null, roleKey: p.role, teamId: slug(p.team), employed: p.employed, demoListed: p.listed } });
    }
    const users = new Map((await t.user.findMany()).map((u) => [u.name, u]));
    for (const [team, manager] of Object.entries(catalogue.managers)) await t.team.update({ where: { id: slug(team) }, data: { managerId: users.get(manager)!.id } });
    const admin = users.get("Tool Admin")!.id, backup = users.get("Backup Admin")!.id;
    for (const tool of catalogue.tools) await t.tool.create({ data: { id: slug(tool), name: tool, adminId: admin, backupAdminId: backup } });
    await t.resource.createMany({ data: catalogue.resources.map((r) => ({ ...r, toolId: slug(r.toolId) })) });
    await t.accessTemplate.createMany({ data: catalogue.templates });

    for (const k of data.keys as Key[]) {
      const x = catalogue.keys[k["Key ID"]];
      const res = catalogue.resources.find((r) => r.key === x.resource)!;
      const purpose = unknown(k["Why it exists"]);
      const owner = unknown(k["Current owner"]);
      const impact = unknown(k["If turned off"]);
      const reach = x.reach, permission = k["Access level"].toUpperCase();
      await t.credential.create({ data: {
        keyId: k["Key ID"], connects: k["Connects"], capability: k["What it can do"], accessLevel: permission, toolId: slug(k["Tool"]), resourceKey: x.resource, teamId: slug(k["Team"]),
        creatorName: k["Created by"], creatorEmployed: k["Still at Kestrel?"] === "Yes", purpose, ownerId: owner ? users.get(owner)!.id : null, lastUsedAt: excelDate(k["Last used"]),
        turnOffImpact: impact, notice: k["What to notice"] || null, sharedOutput: x.output ?? null, sensitivity: x.sensitivity ?? res.sensitivity, reach,
        riskLevel: riskLevel({ sensitivity: x.sensitivity ?? res.sensitivity, permission, reach, environment: "Production", resourceKnown: true, serious: res.serious, emergency: false }),
        recommendedPermission: x.recommended ?? null, critical: !!impact?.startsWith("CRITICAL"), source: "IMPORTED", createdAt: excelDate(k["Created"]),
      } });
    }

    for (const q of data.requests as Key[]) {
      const rid = q["Request ID"], x = catalogue.requests[rid];
      const who = users.get(q["Requested by"].replace(/\s*\(.*\)$/, ""))!;
      const team = await t.team.findUniqueOrThrow({ where: { id: who.teamId } });
      const at = new Date(q["Submitted"].replace(" ", "T") + ":00Z");
      const due = /^\d+$/.test(q["Needed by"]) ? excelDate(q["Needed by"]) : new Date(q["Needed by"].replace(" ", "T") + (q["Needed by"].includes(":") ? ":00Z" : "T00:00:00Z"));
      await t.request.create({ data: {
        publicId: rid, requesterId: who.id, borrowerId: who.id, teamId: who.teamId, leadId: team.managerId, backupTeamId: who.teamId, toolId: slug(q["Tool"]), createdAt: at, sourceSubmitted: at, neededBy: due,
        sourceText: `${q["What they want"]}. ${q["Why they need it"]}.`, ...x.draft,
        reviewDate: x.draft.reviewDate ? new Date(x.draft.reviewDate) : null,
      } });
    }
    for (const s of sessions) {
      if (await t.user.findUnique({ where: { id: s.userId } })) await t.session.create({ data: s });
    }
    await t.auditEvent.create({ data: { actorName: by?.name ?? "Seed script", role: by?.roleKey ?? "SYSTEM", action: isReset ? "Demo reset" : "Demo data loaded", category: "security", subjectType: "system", subjectId: "demo", reason: `${data.keys.length} keys and ${data.requests.length} requests from the workbook`, at: DEMO_START } });
  }, { timeout: 60_000 });
  await sendRequests();
}

/**
 * The workbook's four requests have already been made, so send them as their requesters.
 * They go through the same rules as any request: R-1 is approved and issued, R-2 and R-4 wait for a
 * decision, and R-3 is settled with the dashboard that already exists.
 */
async function sendRequests() {
  for (const q of data.requests as Key[]) {
    const id = q["Request ID"];
    const u = await db.user.findUniqueOrThrow({ where: { name: q["Requested by"].replace(/\s*\(.*\)$/, "") }, include: { team: true, managerOf: true } });
    const [match] = id === "R-3" ? await checkConnections(u, id) : [];
    if (match) await reuseExisting(u, id, match.id);
    else await submit(u, id);
  }
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
