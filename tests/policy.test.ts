import test from "node:test";
import assert from "node:assert/strict";
import { riskLevel, requiredSlots, vagueReason, type PolicyInput } from "../src/server/policy";

const low: PolicyInput = { sensitivity: "INTERNAL", permission: "READ", reach: "ONE", environment: "Production", resourceKnown: true, serious: false, emergency: false };

test("only a fully low request is low risk", () => {
  assert.equal(riskLevel(low), "LOW");
  for (const change of [{ sensitivity: "CUSTOMER" }, { permission: "ADMIN" }, { permission: "WRITE" }, { reach: "ALL" }, { reach: "UNKNOWN" }, { serious: true }, { resourceKnown: false }, { environment: "Unknown" }, { sensitivity: "" }])
    assert.equal(riskLevel({ ...low, ...change }), "HIGH", JSON.stringify(change));
});
test("write in test is not a risk by itself", () => assert.equal(riskLevel({ ...low, permission: "WRITE", environment: "Test" }), "LOW"));
test("approvers grow with width and sensitivity", () => {
  assert.deepEqual(requiredSlots({ ...low, permission: "ADMIN", reach: "ALL", sensitivity: "CODE" }), ["TOOL_ADMIN", "MANAGER", "SECURITY"]);
  assert.deepEqual(requiredSlots({ ...low, permission: "WRITE", reach: "SELECTED", sensitivity: "CODE" }), ["TOOL_ADMIN"]);
  assert.deepEqual(requiredSlots({ ...low, sensitivity: "FINANCIAL" }), ["TOOL_ADMIN", "OWNER"]);
  assert.deepEqual(requiredSlots({ ...low, sensitivity: "FINANCIAL", emergency: true }), ["TOOL_ADMIN"]);
});
test("vague purposes are rejected with a reason", () => {
  for (const v of ["testing", "integration", "general use", "misc"]) assert.match(vagueReason(v, "application")!, /could describe any key/);
  assert.ok(vagueReason("reads data", "action"));
  assert.equal(vagueReason("reads closed-deal totals", "action"), null);
});
