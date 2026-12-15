import test from "node:test";
import assert from "node:assert/strict";
import {
  listCommandCapabilities,
  validateCommandPlan,
  executeCommandPlan
} from "../assistant-v3/command-registry.js";

test("command registry exposes real app capabilities with risk metadata", () => {
  const actions = listCommandCapabilities();
  assert.ok(actions.some(x => x.id === "auth.logout"));
  assert.ok(actions.some(x => x.id === "invoices.print"));
  assert.ok(actions.some(x => x.id === "invoices.createFromApprovedOrder"));
  assert.ok(actions.every(x => x.permission && x.risk && x.confirmation));
});

test("rejects arbitrary or unregistered commands", () => {
  const result = validateCommandPlan({
    actionId: "browser.runJavaScript",
    args: { code: "delete all invoices" }
  }, { permissions: ["app.read"] });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "unknown_capability");
});

test("allows an explicit logout command only with session permission", () => {
  const denied = validateCommandPlan({ actionId: "auth.logout", args: {} }, { permissions: ["app.read"] });
  const allowed = validateCommandPlan({ actionId: "auth.logout", args: {} }, { permissions: ["session.manage"] });
  assert.equal(denied.reason, "permission_denied");
  assert.equal(allowed.accepted, true);
  assert.equal(allowed.action.confirmationRequired, false);
});

test("invoice creation requires confirmation and idempotency key", () => {
  const missing = validateCommandPlan({
    actionId: "invoices.createFromApprovedOrder",
    args: { orderId: "order-1" }
  }, { permissions: ["invoices.create"] });
  assert.equal(missing.accepted, false);
  assert.equal(missing.reason, "invalid_arguments");

  const valid = validateCommandPlan({
    actionId: "invoices.createFromApprovedOrder",
    args: { orderId: "order-1", idempotencyKey: "request-1" }
  }, { permissions: ["invoices.create"] });
  assert.equal(valid.accepted, true);
  assert.equal(valid.action.confirmationRequired, true);
});

test("never reports command success until the adapter verifies it", async () => {
  const proposal = { actionId: "app.navigate", args: { page: "invoices" } };
  const context = { permissions: ["app.read"] };
  const failed = await executeCommandPlan(proposal, context, {
    execute: async () => ({ ok: true }),
    verify: async () => false
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.stage, "verification");

  const passed = await executeCommandPlan(proposal, context, {
    execute: async () => ({ ok: true, page: "invoices" }),
    verify: async () => true
  });
  assert.equal(passed.ok, true);
  assert.equal(passed.stage, "complete");
});

test("does not execute a write before required confirmation", async () => {
  let executed = false;
  const result = await executeCommandPlan({
    actionId: "invoices.createFromApprovedOrder",
    args: { orderId: "order-1", idempotencyKey: "request-1" }
  }, { permissions: ["invoices.create"] }, {
    execute: async () => { executed = true; return { ok: true }; },
    verify: async () => true
  });
  assert.equal(result.needsConfirmation, true);
  assert.equal(executed, false);
});
