import test from "node:test";
import assert from "node:assert/strict";
import { planAssistantCommand, normalizeArabic } from "../assistant-v3/index.js";

test("normalizes common Arabic spelling variants", () => {
  assert.equal(normalizeArabic("إمســــح الفاتورة!!!"), "امسح الفاتورة");
});

test("recognizes conversational read command for orders", () => {
  const result = planAssistantCommand("بص وريني كل الطلبات");
  assert.equal(result.ok, true);
  assert.equal(result.action, "read");
  assert.equal(result.section, "orders");
  assert.deepEqual(result.filter, {scope:"all"});
});

test("recognizes invoice status update without destructive confirmation", () => {
  const result = planAssistantCommand("غير حالة الفاتورة رقم NX-12345 إلى مدفوعة");
  assert.equal(result.ok, true);
  assert.equal(result.section, "invoices");
  assert.equal(result.status, "paid");
  assert.equal(result.requiresConfirmation, false);
  assert.equal(result.execution, "eligible_for_authenticated_store_api");
});

test("marks deletion as confirmation-required", () => {
  const result = planAssistantCommand("امسح الفاتورة");
  assert.equal(result.ok, true);
  assert.equal(result.requiresConfirmation, true);
});

test("asks naturally when section is missing", () => {
  const result = planAssistantCommand("ضيف");
  assert.equal(result.ok, false);
  assert.equal(result.state, "clarification");
});

test("does not infer a target ID or execute writes", () => {
  const result = planAssistantCommand("غير حالة الفاتورة إلى مدفوعة");
  assert.equal(result.ok, false);
  assert.equal(result.state, "clarification");
  assert.equal(result.recordId, undefined);
});

test("parses an order status command scoped to customer and governorate", () => {
  const result = planAssistantCommand("غير حالة الطلبات للعميل محمد في محافظة القاهرة إلى قيد التنفيذ");
  assert.equal(result.ok, true);
  assert.equal(result.section, "orders");
  assert.equal(result.status, "processing");
  assert.equal(result.customerName, "محمد");
  assert.equal(result.governorate, "القاهرة");
  assert.equal(result.execution, "eligible_for_authenticated_store_api");
});

test("requires a clear scope before bulk status changes", () => {
  const result = planAssistantCommand("غير حالة كل الفواتير إلى مدفوعة");
  assert.equal(result.ok, true);
  assert.equal(result.filter.scope, "all");
  assert.equal(result.execution, "eligible_for_authenticated_store_api");
});
