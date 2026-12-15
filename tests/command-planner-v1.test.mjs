import test from "node:test";
import assert from "node:assert/strict";
import { planUniversalCommand } from "../assistant-v3/command-planner.js";

test("understands Egyptian colloquial logout command without calling an AI provider", async () => {
  const result = await planUniversalCommand({}, "سجل خروج");
  assert.equal(result.ok, true);
  assert.equal(result.provider, "deterministic");
  assert.equal(result.action.id, "auth.logout");
  assert.equal(result.action.confirmationRequired, false);
  assert.equal(result.executionVerified, false);
});

test("maps common colloquial section navigation to a registered capability", async () => {
  const result = await planUniversalCommand({}, "افتحلي الفواتير");
  assert.equal(result.ok, true);
  assert.equal(result.action.id, "app.navigate");
  assert.deepEqual(result.action.args, { page: "invoices" });
});

test("does not pretend to understand unknown commands when AI is unavailable", async () => {
  const result = await planUniversalCommand({}, "اعمل كل حاجة لوحدك");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "ai_provider_unavailable");
});

test("AI output is constrained to registered capabilities", async () => {
  const env = {
    AI: {
      run: async () => ({ response: JSON.stringify({
        actionId: "browser.runJavaScript",
        args: { code: "dangerous" }
      }) })
    }
  };
  const result = await planUniversalCommand(env, "نفذ كود");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "unknown_capability");
});

test("AI planner can only return a confirmation-gated invoice creation plan", async () => {
  const env = {
    AI: {
      run: async () => ({ response: JSON.stringify({
        actionId: "invoices.createFromApprovedOrder",
        args: { orderId: "order-123", idempotencyKey: "req-123" },
        explanation: "تحويل الطلب المعتمد إلى فاتورة"
      }) })
    }
  };
  const result = await planUniversalCommand(env, "حول الطلب لفاتورة");
  assert.equal(result.ok, true);
  assert.equal(result.action.id, "invoices.createFromApprovedOrder");
  assert.equal(result.action.confirmationRequired, true);
  assert.equal(result.executionVerified, false);
});
