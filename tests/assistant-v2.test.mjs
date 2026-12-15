import test from "node:test";
import assert from "node:assert/strict";
import { parseWhatsAppText } from "../assistant-v2/whatsapp/parser.js";
import { validateHumanReviewedDraft } from "../assistant-v2/whatsapp/review.js";
import { mergeEvidenceBackedExtraction, extractWhatsAppSegments } from "../assistant-v2/whatsapp/ai-extractor.js";
import { reviewWhatsAppConversation } from "../assistant-v2/integration/index.js";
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

test("mixed sender exports are split into isolated drafts without treating sender labels as customer names", () => {
  const raw = [
    "[12/12/2026, 10:00] +201011111111: اسم العميل: عميل أول",
    "[12/12/2026, 10:01] +201022222222: المنتج: منتج أول",
    "الكمية: 1"
  ].join("\n");

  const result = reviewWhatsAppConversation(raw);
  assert.equal(result.orders.length, 2);
  const first = result.orders[0].draft;
  const second = result.orders[1].draft;
  assert.equal(first.sourceSender, "+201011111111");
  assert.equal(first.customer.customerName, "عميل أول");
  assert.deepEqual(first.metadata.sourceSenders, ["+201011111111"]);
  assert.equal(second.sourceSender, "+201022222222");
  assert.equal(second.customer.customerName, null);
  assert.equal(second.items[0].name, "منتج أول");
  assert.equal(second.items[0].quantity, 1);
  assert.equal(result.persistenceAllowed, false);
});

test("two named WhatsApp senders produce separate review drafts and never become customer identities", () => {
  const raw = [
    "[15/12/2026, 10:30] أحمد: السلام عليكم، عايز 2 من المنتج اختبار، التوصيل للقاهرة.",
    "[15/12/2026, 10:32] محمد: وأنا عايز واحدة، بس مش فاكر اسم المنتج بالضبط."
  ].join("\n");
  const parsed = parseWhatsAppText(raw);
  assert.equal(parsed.orders.length, 2);
  assert.deepEqual(parsed.segments.map(segment => segment.senderCount), [1, 1]);
  assert.equal(parsed.orders[0].sourceSender, "أحمد");
  assert.equal(parsed.orders[1].sourceSender, "محمد");
  assert.equal(parsed.orders[0].customer.customerName, null);
  assert.equal(parsed.orders[1].customer.customerName, null);
  assert.equal(parsed.summary.guessedFields, 0);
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


test("WhatsApp starts a new draft after a 12-hour timestamp gap", () => {
  const raw = [
    "[14/12/2026, 09:00] +201011111111: اسم العميل: سارة",
    "[14/12/2026, 22:30] +201011111111: اسم العميل: سارة"
  ].join("\n");
  const result = parseWhatsAppText(raw);
  assert.equal(result.orders.length, 2);
  assert.equal(result.summary.gapBoundaries, 1);
});

test("WhatsApp media placeholders are excluded and counted", () => {
  const raw = [
    "[14/12/2026, 09:00] +201011111111: <Media omitted>",
    "[14/12/2026, 09:01] +201011111111: اسم العميل: سارة"
  ].join("\n");
  const result = parseWhatsAppText(raw);
  assert.equal(result.summary.systemLinesExcluded, 1);
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].customer.customerName, "سارة");
});

test("WhatsApp normalizes Arabic digits and validates Egyptian mobile numbers", () => {
  const raw = "رقم الهاتف: ٠١٠١٢٣٤٥٦٧٨";
  const result = parseWhatsAppText(raw);
  assert.equal(result.orders[0].customer.phone, "01012345678");
});

test("WhatsApp does not choose between multiple valid phone numbers", () => {
  const raw = [
    "رقم الهاتف: 01012345678",
    "رقم الهاتف: 01112345678"
  ].join("\n");
  const result = parseWhatsAppText(raw);
  assert.equal(result.orders[0].customer.phone, null);
  assert.equal(result.orders[0].conflicts[0].field, "phone");
  assert.ok(result.orders[0].unresolved.some(item => item.field === "phone"));
});

test("WhatsApp preserves an explicitly stated unit price with its evidence", () => {
  const raw = [
    "المنتج: قميص",
    "الكمية: 2",
    "سعر الوحدة: 250"
  ].join("\n");
  const result = parseWhatsAppText(raw);
  assert.equal(result.orders[0].items[0].unitPrice, 250);
  assert.equal(result.orders[0].items[0].priceEvidence, "سعر الوحدة: 250");
});


test("WhatsApp conflicting customer, shipping and item prices remain unresolved", () => {
  const raw = [
    "اسم العميل: سارة",
    "اسم العميل: منى",
    "الشحن: 30",
    "الشحن: 40",
    "المنتج: قميص",
    "الكمية: 2",
    "سعر الوحدة: 200",
    "سعر الوحدة: 250"
  ].join("\n");
  const draft = parseWhatsAppText(raw).orders[0];
  assert.equal(draft.customer.customerName, null);
  assert.equal(draft.shipping, null);
  assert.equal(draft.items[0].unitPrice, null);
  assert.ok(draft.conflicts.some(item => item.field === "customerName"));
  assert.ok(draft.conflicts.some(item => item.field === "shipping"));
  assert.ok(draft.conflicts.some(item => item.field === "unitPrice"));
});

test("WhatsApp human review rejects invalid Egyptian phone numbers", () => {
  const result = validateHumanReviewedDraft(
    { mode: "draft_only", order: { items: [{}], metadata: {} } },
    {
      confirmed: true,
      reviewedBy: "verified-merchant",
      customer: {
        customerName: "عميل تجريبي",
        phone: "12345",
        governorate: "القاهرة",
        address: "شارع تجريبي"
      },
      items: [{ catalogProductId: "product-1", quantity: 1, unitPrice: 100 }],
      shippingFee: 0,
      discount: 0
    }
  );
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("customer_phone_must_be_valid_egyptian_mobile"));
});


test("Workers AI extraction accepts only values with literal source evidence", () => {
  const base = {
    customer: { customerName: null, phone: null, governorate: null, area: null, address: null },
    items: [], shipping: null, discount: null, note: null,
    evidence: {}, conflicts: [], unresolved: [], confidence: "incomplete"
  };
  const source = "اسمي سارة ورقمي 01012345678 وعايزة قميص عدد 2 بسعر 250";
  const result = mergeEvidenceBackedExtraction(base, {
    segment_has_order: true,
    boundary_uncertain: false,
    customer: {
      customerName: { value: "سارة", evidence: "اسمي سارة" },
      phone: { value: "01012345678", evidence: "رقمي 01012345678" },
      governorate: { value: "الإسكندرية", evidence: "القاهرة" }
    },
    items: [{
      productText: { value: "قميص", evidence: "عايزة قميص" },
      quantity: { value: 2, evidence: "عدد 2" },
      unitPrice: { value: 250, evidence: "بسعر 250" }
    }]
  }, source);
  assert.equal(result.customer.customerName, "سارة");
  assert.equal(result.customer.phone, "01012345678");
  assert.equal(result.customer.governorate, null);
  assert.equal(result.items[0].name, "قميص");
  assert.equal(result.items[0].quantity, 2);
  assert.equal(result.items[0].unitPrice, 250);
  assert.ok(result.unresolved.some(item => item.field === "governorate"));
});

test("Workers AI is optional and safely falls back to deterministic drafts", async () => {
  const result = await extractWhatsAppSegments({}, [{ text: "طلب تجريبي", senderCount: 1 }]);
  assert.equal(result.summary.provider, "deterministic");
  assert.equal(result.summary.attempted, 0);
  assert.equal(result.extractions.length, 0);
});

test("Workers AI accepts a normal two-participant chat, skips mixed multi-customer segments, and never invokes paid Claude fallback", async () => {
  let calls = 0;
  const env = {
    AI_MODEL: "test-model",
    AI: { run: async () => { calls += 1; return { response: JSON.stringify({ segment_has_order: false, boundary_uncertain: false }) }; } }
  };
  const result = await extractWhatsAppSegments(env, [
    { text: "محادثة بين التاجر والعميل", senderCount: 2 },
    { text: "تصدير مختلط لعدة عملاء", senderCount: 3 }
  ]);
  assert.equal(calls, 1);
  assert.equal(result.summary.provider, "workers_ai");
  assert.equal(result.summary.claudeFallback, false);
  assert.equal(result.summary.skipped, 1);
});


test("Workers AI cannot prove quantity 2 using the unrelated number 250", () => {
  const base = {
    customer: { customerName: null, phone: null, governorate: null, area: null, address: null },
    items: [], shipping: null, discount: null, note: null,
    evidence: {}, conflicts: [], unresolved: [], confidence: "incomplete"
  };
  const result = mergeEvidenceBackedExtraction(base, {
    segment_has_order: true,
    boundary_uncertain: false,
    customer: {},
    items: [{
      productText: { value: "قميص", evidence: "عايزة قميص" },
      quantity: { value: 2, evidence: "سعر 250" }
    }]
  }, "عايزة قميص وسعر 250");
  assert.equal(result.items[0].quantity, null);
  assert.ok(result.unresolved.some(item => item.field === "items.quantity"));
});


test("WhatsApp parses Android AM/PM export headers without mixing date or sender into customer fields", () => {
  const raw = [
    "12/14/26, 9:30 PM - +201011111111: اسم العميل: سارة",
    "12/15/26, 12:30 AM - +201011111111: المنتج: قميص"
  ].join("\n");
  const result = parseWhatsAppText(raw);
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].customer.customerName, "سارة");
  assert.equal(result.orders[0].sourceSender, "+201011111111");
  assert.equal(result.summary.gapBoundaries, 0);
});

test("WhatsApp parses bracketed iOS export headers with Arabic digits", () => {
  const raw = "[١٤/١٢/٢٠٢٦, ٢١:٣٠] عميل: اسم العميل: منى";
  const result = parseWhatsAppText(raw);
  assert.equal(result.orders[0].customer.customerName, "منى");
  assert.equal(result.orders[0].metadata.invalidTimestampCount, 0);
});


test("Business answers fetch a verified live Firestore snapshot from Store API", async () => {
  const source = await import("node:fs/promises").then(fs => fs.readFile(new URL("../worker.js", import.meta.url), "utf8"));
  assert.match(source, /\/merchant\/assistant\/context/);
  assert.match(source, /storeSnapshot\?\.source !== "firestore"/);
  assert.match(source, /tenantUid !== merchantData\.merchant\?\.uid/);
  assert.match(source, /source: "firestore"/);
  assert.match(source, /مش لاقي المعلومة دي في بيانات المتجر الحالية/);
});
