/** Existing-connection detection: compares tool, resource and action against what already exists. */
import type { Tx, db as Db } from "./db";

const actionClass = (permission: string) => (permission === "READ" || !permission ? "read" : permission === "POST" ? "post" : "change");

export async function findMatches(t: Tx | typeof Db, q: { toolId: string; resourceKey: string; permission: string }) {
  if (!q.toolId || !q.resourceKey) return [];
  const rows = await t.credential.findMany({ where: { toolId: q.toolId, resourceKey: q.resourceKey, status: "ACTIVE", ownerId: { not: null }, sharedOutput: { not: null } }, orderBy: { keyId: "asc" } });
  // Only reading can be met by someone else's output. Their alerts or changes can't post or write your work.
  if (actionClass(q.permission) !== "read") return [];
  const owners = await t.user.findMany({ where: { id: { in: rows.map((r) => r.ownerId!) } } });
  return rows.map((c) => ({
    id: c.id, keyId: c.keyId, connects: c.connects, capability: c.capability, purpose: c.purpose,
    owner: owners.find((o) => o.id === c.ownerId)?.name ?? "Unknown", output: c.sharedOutput!,
  }));
}
