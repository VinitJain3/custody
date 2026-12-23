/**
 * Credential provider adapter. Real vault or tool integrations implement CredentialProvider.
 * The simulator never creates or returns a secret, only a non-secret reference ID.
 */
import type { Tx } from "./db";

export interface CredentialProvider {
  readonly simulated: boolean;
  provision(t: Tx, input: { tool: string; permission: string; access: string }): Promise<{ reference: string }>;
  suspend(reference: string): Promise<void>;
  resume(reference: string): Promise<void>;
  revoke(reference: string): Promise<void>;
  replace(t: Tx, reference: string): Promise<{ reference: string }>;
}

async function nextReference(t: Tx) {
  const n = await t.issuanceJob.count({ where: { status: "SUCCEEDED" } });
  return `SIM-CRED-${1001 + n}`;
}
async function failIfAsked(t: Tx, tool: string) {
  const r = await t.setting.updateMany({ where: { id: 1, failNext: true }, data: { failNext: false } });
  if (r.count) throw new Error(`${tool} did not respond (simulated failure).`);
}

export const provider: CredentialProvider = {
  simulated: true,
  async provision(t, input) { await failIfAsked(t, input.tool); return { reference: await nextReference(t) }; },
  async suspend() {},
  async resume() {},
  async revoke() {},
  async replace(t, reference) { await failIfAsked(t, "The tool"); return { reference: await nextReference(t) }; },
};
