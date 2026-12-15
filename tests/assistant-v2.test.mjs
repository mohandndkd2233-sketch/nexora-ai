import test from "node:test";
import assert from "node:assert/strict";
import { reviewWhatsAppConversation } from "../assistant-v2/integration/index.js";
import { parseWhatsAppText } from "../assistant-v2/whatsapp/parser.js";
import { resolveSmartActionCommand } from "../assistant-v2/smart-actions/command.js";

test("WhatsApp export sender metadata is not treated as customer identity", () => { // regression: order marker line keeps sender
  const raw = [
    "[12/12/2026, 10:00] +201011111111: طلب جديد",
    "اسم العميل: عميل تجريبي",
    "رقم الهاتف: 01012345678",
    "المحافظة: القاهرة",
    "العنوان: شارع تجريبي",
    "المنتج: منتج غير مسجل",
    "الكمية: 2"
  ].join("\n");

  const result = reviewWhatsAppConversation(raw);
  assert.equal(result.mode, "draft_only");
  assert.equal(result.persistenceAllowed, false);
  assert.equal(result.orders.length, 1);

  const { draft, review, state } = result.orders[0];
  assert.equal(draft.customer.customerName, "عميل تجريبي");
  assert.equal(draft.customer.phone, "01012345678");
  assert.equal(draft.sourceSender, "+201011111111");
  assert.notEqual(draft.customer.customerName, draft.sourceSender);
  assert.equal(draft.items[0].name, "منتج غير مسجل");
  assert.equal(draft.items[0].catalogMatch, null);
  assert.equal(draft.items[0].quantity, 2);
  assert.equal(review.valid, false);
  assert.equal(state, "needs_review");
  assert.equal(result.summary.exportHeaderLinesIsolated, 1);
});

test("unknown quantity remains unknown and the draft cannot be persisted", () => {
  const raw = [
    "اسم العميل: عميل تجريبي",
    "رقم الهاتف: 01012345678",
    "المحافظة: القاهرة",
    "العنوان: شارع تجريبي",
    "المنتج: منتج غير مسجل"
  ].join("\n");

  const result = reviewWhatsAppConversation(raw);
  const draft = result.orders[0].draft;
  assert.equal(draft.items[0].quantity, null);
  assert.equal(draft.items[0].catalogMatch, null);
  assert.equal(result.persistenceAllowed, false);
  assert.ok(draft.unresolved.some(item => item.field === "quantity"));
});

test("multiple sender exports require human review and never merge sender labels into customer fields", () => {
  const raw = [
    "[12/12/2026, 10:00] +201011111111: اسم العميل: عميل أول",
    "[12/12/2026, 10:01] +201022222222: المنتج: منتج أول",
    "الكمية: 1"
  ].join("\n");

  const result = reviewWhatsAppConversation(raw);
  const draft = result.orders[0].draft;
  assert.equal(draft.metadata.conversationReviewRequired, true);
  assert.equal(draft.customer.customerName, "عميل أول");
  assert.deepEqual(draft.metadata.sourceSenders, ["+201011111111", "+201022222222"]);
  assert.ok(draft.unresolved.some(item => item.field === "conversation"));
});


test("Smart Actions extracts exact customer name before trailing target status", () => {
  const result = resolveSmartActionCommand("حوّل فواتير العميل أحمد مدفوعة");
  assert.equal(result.accepted, true);
  assert.equal(result.recordType, "invoice");
  assert.equal(result.targetStatus, "paid");
  assert.equal(result.filters.customerNameExact, "أحمد");
});

test("Smart Actions separates source order status from destination status", () => {
  const result = resolveSmartActionCommand("حوّل كل الطلبات قيد التنفيذ إلى مكتملة");
  assert.equal(result.accepted, true);
  assert.equal(result.recordType, "order");
  assert.equal(result.targetStatus, "completed");
  assert.deepEqual(result.filters, {});
});

test("Smart Actions rejects cancellation and ambiguous target statuses", () => {
  const cancelled = resolveSmartActionCommand("ألغِ كل الفواتير");
  assert.equal(cancelled.accepted, false);
  assert.equal(cancelled.reason, "unsupported_mutation");

  const ambiguous = resolveSmartActionCommand("حوّل كل الطلبات قيد التنفيذ مكتملة");
  assert.equal(ambiguous.accepted, false);
  assert.equal(ambiguous.reason, "ambiguous_target_status");
});

test("Smart Actions extracts customer name when الي separates the target status", () => {
  const result = resolveSmartActionCommand("غير حالة فاتورة العميل إختبار نيكسورا الي مدفوعه");
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.recordType, "invoice");
  assert.equal(result.targetStatus, "paid");
  assert.equal(result.filters.customerNameExact, "إختبار نيكسورا");
});

test("WhatsApp parser exposes isolated AI segments aligned with review drafts", () => {
  const raw = [
    "[12/12/2026, 10:00] +201011111111: طلب جديد",
    "اسم العميل: سارة",
    "رقم الهاتف: 01012345678",
    "المحافظة: القاهرة",
    "العنوان: شارع النصر",
    "المنتج: قميص",
    "الكمية: 2"
  ].join("\\n");
  const parsed = parseWhatsAppText(raw);
  assert.equal(parsed.segments.length, parsed.orders.length);
  assert.equal(parsed.segments[0].senderCount, 1);
  assert.equal(parsed.segments[0].text.includes("+201011111111"), false);
  assert.match(parsed.segments[0].text, /اسم العميل: سارة/);
});

test("evidence-backed AI extraction enriches only explicit values and remains draft-only", () => {
  const raw = [
    "اسم العميل: سارة",
    "رقم الهاتف: 01012345678",
    "المحافظة: القاهرة",
    "العنوان: شارع النصر",
    "المنتج: قميص",
    "الكمية: 2",
    "اللون: أسود"
  ].join("\\n");
  const extraction = {
    segment_has_order: true,
    boundary_uncertain: false,
    customer: {
      customerName: { value: "سارة", evidence: "اسم العميل: سارة" },
      phone: { value: "01012345678", evidence: "رقم الهاتف: 01012345678" },
      governorate: { value: "القاهرة", evidence: "المحافظة: القاهرة" },
      address: { value: "شارع النصر", evidence: "العنوان: شارع النصر" }
    },
    items: [{
      productText: { value: "قميص", evidence: "المنتج: قميص" },
      quantity: { value: 2, evidence: "الكمية: 2" },
      color: { value: "أسود", evidence: "اللون: أسود" }
    }],
    shipping: null, discount: null, notes: null
  };
  const result = reviewWhatsAppConversation(raw, {}, [extraction], { provider: "workers_ai", attempted: 1, succeeded: 1 });
  const draft = result.orders[0].draft;
  assert.equal(draft.customer.customerName, "سارة");
  assert.equal(draft.items[0].name, "قميص");
  assert.equal(draft.items[0].quantity, 2);
  assert.equal(draft.items[0].color, "أسود");
  assert.equal(draft.items[0].catalogMatch, null);
  assert.equal(result.persistenceAllowed, false);
});
