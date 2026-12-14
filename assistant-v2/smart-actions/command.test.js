import test from "node:test";
import assert from "node:assert/strict";
import { resolveSmartActionCommand } from "./command.js";

test("resolves a clearly named customer invoice status change as proposal only", () => {
  const result = resolveSmartActionCommand("حوّل حالة فاتورة العميل محمد اختبار إلى مدفوعة");
  assert.equal(result.accepted, true);
  assert.equal(result.recordType, "invoice");
  assert.equal(result.targetStatus, "paid");
  assert.equal(result.filters.customerNameExact, "محمد اختبار");
  assert.equal(result.executionAllowed, false);
});

test("accepts explicitly bounded all-orders request", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات إلى قيد التجهيز");
  assert.equal(result.accepted, true);
  assert.equal(result.recordType, "order");
  assert.equal(result.scope, "filtered_collection");
  assert.equal(result.targetStatus, "processing");
  assert.equal(result.executionAllowed, false);
});

test("rejects missing record type", () => {
  assert.equal(resolveSmartActionCommand("حوّل الحالة إلى مدفوعة").reason, "missing_record_type");
});

test("rejects missing target status", () => {
  assert.equal(resolveSmartActionCommand("حوّل فاتورة العميل محمد اختبار").reason, "missing_target_status");
});

test("rejects vague target", () => {
  assert.equal(resolveSmartActionCommand("حوّل حالة الطلب إلى تم الشحن").reason, "ambiguous_target");
});

test("rejects multiple target statuses", () => {
  assert.equal(resolveSmartActionCommand("حوّل كل الفواتير إلى مدفوعة أو معلقة").reason, "ambiguous_target_status");
});

test("rejects cancellation and refund operations", () => {
  assert.equal(resolveSmartActionCommand("الغِ فاتورة العميل محمد").reason, "unsupported_mutation");
  assert.equal(resolveSmartActionCommand("اعمل استرجاع للطلب").reason, "unsupported_mutation");
});

test("supports an explicit governorate filter", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات في محافظة القاهرة إلى تم الشحن");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.filters.governorateExact, "القاهرة");
});

test("does not turn a proposal into an executable command", () => {
  const result = resolveSmartActionCommand("حوّل كل الفواتير إلى غير مدفوعة");
  assert.equal(result.executionAllowed, false);
  assert.equal(result.requiresAuthorization, true);
  assert.equal(result.requiresServerResolution, true);
  assert.equal(result.requiresPersistenceVerification, true);
  assert.equal(result.requiresAuditLog, true);
});

test("distinguishes unpaid from paid status", () => {
  const result = resolveSmartActionCommand("حوّل كل الفواتير إلى غير مدفوعة");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.targetStatus, "unpaid");
});

test("does not confuse western governorate names with cancellation", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات في محافظة الغربية إلى تم الشحن");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.filters.governorateExact, "الغربية");
});

test("extracts governorate without swallowing target status", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات في محافظة القاهرة إلى تم الشحن");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.filters.governorateExact, "القاهرة");
  assert.equal(result.targetStatus, "shipped");
});

test("extracts explicit current status filter", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات من حالة جديد إلى تم الشحن");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.filters.currentStatus, "new");
});

test("rejects order-only statuses for invoices", () => {
  const result = resolveSmartActionCommand("حوّل كل الفواتير إلى تم الشحن");
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "status_not_supported_for_record_type");
});

test("rejects invoice-only statuses for orders", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات إلى مدفوعة");
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "status_not_supported_for_record_type");
});

test("keeps exact customer filter separate from destination status", () => {
  const result = resolveSmartActionCommand("حوّل حالة فاتورة العميل محمد اختبار إلى مدفوعة");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.filters.customerNameExact, "محمد اختبار");
  assert.equal(result.targetStatus, "paid");
});

test("keeps current-status filter separate from destination status", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات من حالة جديد إلى تم الشحن");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.filters.currentStatus, "new");
  assert.equal(result.targetStatus, "shipped");
});

test("rejects cancellation as a standalone Arabic operation", () => {
  const result = resolveSmartActionCommand("الغِ كل الطلبات");
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "unsupported_mutation");
});

test("extracts customer name when destination separator is typed as الي", () => {
  const result = resolveSmartActionCommand("غير حالة فاتورة العميل إختبار نيكسورا الي مدفوعه");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.recordType, "invoice");
  assert.equal(result.targetStatus, "paid");
  assert.equal(result.filters.customerNameExact, "إختبار نيكسورا");
  assert.equal(result.executionAllowed, false);
});
