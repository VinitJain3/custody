/** Audit events and notifications. Every workflow change goes through these inside its transaction. */
import type { Tx } from "./db";
import { now } from "./clock";

export type Actor = { id: string | null; name: string; roleKey: string };
export const SYSTEM: Actor = { id: null, name: "Custody", roleKey: "SYSTEM" };

export async function audit(t: Tx, actor: Actor, action: string, subjectType: string, subjectId: string,
  extra: { reason?: string | null; from?: string | null; to?: string | null; simulated?: boolean; category?: string } = {}) {
  await t.auditEvent.create({ data: {
    actorId: actor.id, actorName: actor.name, role: actor.roleKey, action, subjectType, subjectId,
    reason: extra.reason || null, previousState: extra.from ?? null, newState: extra.to ?? null,
    simulated: extra.simulated ?? false, category: extra.category ?? "workflow", at: await now(t),
  } });
}

export async function notify(t: Tx, userIds: (string | null | undefined)[], title: string, body: string, link: string) {
  const at = await now(t);
  for (const userId of new Set(userIds.filter(Boolean) as string[])) {
    await t.notification.create({ data: { userId, title, body, link, createdAt: at } });
  }
}

export const securityIds = async (t: Tx) => (await t.user.findMany({ where: { roleKey: "SECURITY", employed: true } })).map((u) => u.id);
