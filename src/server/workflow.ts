/** Server-side request state machine. State only changes through transition(). */
import type { RequestState, Request } from "@prisma/client";
import type { Tx } from "./db";
import { conflict } from "./errors";
import { audit, notify, type Actor } from "./record";

export const TRANSITIONS: Record<RequestState, RequestState[]> = {
  DRAFT: ["SUBMITTED", "RESOLVED_WITHOUT_KEY", "WITHDRAWN"],
  SUBMITTED: ["VALIDATING", "WITHDRAWN"],
  VALIDATING: ["AWAITING_APPROVAL", "APPROVED", "BLOCKED"],
  BLOCKED: ["SUBMITTED", "RESOLVED_WITHOUT_KEY", "WITHDRAWN"],
  AWAITING_APPROVAL: ["APPROVED", "REJECTED", "CHANGES_REQUESTED", "WITHDRAWN"],
  CHANGES_REQUESTED: ["SUBMITTED", "RESOLVED_WITHOUT_KEY", "WITHDRAWN"],
  APPROVED: ["ISSUING"],
  ISSUING: ["FULFILLED", "ISSUE_FAILED"],
  ISSUE_FAILED: ["ISSUING", "WITHDRAWN"],
  REJECTED: [],
  FULFILLED: [],
  RESOLVED_WITHOUT_KEY: [],
  WITHDRAWN: [],
};

export async function transition(t: Tx, r: Pick<Request, "id" | "publicId" | "state">, to: RequestState, actor: Actor, action: string,
  extra: { reason?: string; data?: Record<string, unknown>; simulated?: boolean; category?: string } = {}) {
  if (!TRANSITIONS[r.state].includes(to)) throw conflict(`A request that is ${r.state.toLowerCase().replaceAll("_", " ")} can't move to ${to.toLowerCase().replaceAll("_", " ")}.`);
  // Guarded update: if someone else moved the request first, nothing changes.
  const res = await t.request.updateMany({ where: { id: r.id, state: r.state }, data: { state: to, ...extra.data } });
  if (res.count !== 1) throw conflict("This request changed while you were working. Reload and try again.");
  await audit(t, actor, action, "request", r.publicId, { reason: extra.reason, from: r.state, to, simulated: extra.simulated, category: extra.category });
  r.state = to;
  if (to === "FULFILLED" || to === "RESOLVED_WITHOUT_KEY" || to === "REJECTED") await tellManager(t, r.id, to);
}

/** Managers approve only unusually wide or sensitive access, but they hear the outcome of every request. */
async function tellManager(t: Tx, requestId: string, to: RequestState) {
  const q = await t.request.findUniqueOrThrow({ where: { id: requestId } });
  // An emergency has its own message to the lead when the key is issued.
  if (!q.leadId || (q.emergency && to === "FULFILLED")) return;
  const who = await t.user.findUniqueOrThrow({ where: { id: q.requesterId } });
  const outcome = { FULFILLED: "The key was issued.", RESOLVED_WITHOUT_KEY: "No key was made: an existing output does the job.", REJECTED: "It was declined." }[to as "FULFILLED"];
  await notify(t, [q.leadId], `For your information: ${who.name}'s request ${q.publicId}`, `${outcome} Nothing for you to do.`, `/requests/${q.publicId}`);
}
