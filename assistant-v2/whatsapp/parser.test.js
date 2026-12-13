import test from "node:test";
import assert from "node:assert/strict";
import { parseWhatsAppText } from "./parser.js";

test("isolates WhatsApp export sender and timestamp metadata from customer fields", () => {
  const result = parseWhatsAppText(
    "[13/12/2026, 10:00] Ahmed: الاسم: سارة\n" +
    "[13/12/2026, 10:01] Ahmed: رقم الموبايل: 01012345678\n" +
    "[13/12/2026, 10:02] Ahmed: المنتج: قميص\n" +
    "[13/12/2026, 10:03] Ahmed: الكمية: 2"
  );
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].customer.customerName, "سارة");
  assert.notEqual(result.orders[0].customer.customerName, "Ahmed");
  assert.equal(result.orders[0].metadata.senderIsExportMetadata, true);
  assert.equal(result.summary.exportHeaderLinesIsolated, 4);
});

test("keeps one exported conversation together when sender changes", () => {
  const result = parseWhatsAppText(
    "[13/12/2026, 10:00] Customer: الاسم: سارة\n" +
    "[13/12/2026, 10:01] Store: المنتج: فستان\n" +
    "[13/12/2026, 10:02] Customer: الكمية: 2"
  );
  assert.equal(result.orders.length, 1);
  assert.deepEqual(result.orders[0].sourceSenders, ["Customer", "Store"]);
  assert.equal(result.orders[0].sourceSender, null);
  assert.equal(result.orders[0].metadata.conversationReviewRequired, true);
  assert.ok(result.orders[0].unresolved.some(item => item.reason === "multiple_export_senders_require_human_review"));
});

test("splits only when an explicit new-order marker appears", () => {
  const result = parseWhatsAppText(
    "[13/12/2026, 10:00] Customer: المنتج: قميص\n" +
    "[13/12/2026, 10:01] Store: طلب جديد\n" +
    "[13/12/2026, 10:02] Customer: المنتج: فستان"
  );
  assert.equal(result.orders.length, 2);
});

test("keeps unknown product catalog match empty and marks review", () => {
  const result = parseWhatsAppText("المنتج: منتج غير موجود\nالكمية: 3");
  const item = result.orders[0].items[0];
  assert.equal(item.name, "منتج غير موجود");
  assert.equal(item.catalogMatch, null);
  assert.equal(item.reviewRequired, true);
});

test("does not invent missing customer fields, quantity, price, shipping or discount", () => {
  const result = parseWhatsAppText("المنتج: حقيبة");
  const order = result.orders[0];
  assert.equal(order.items[0].quantity, null);
  assert.equal(order.customer.phone, null);
  assert.equal(order.shipping, null);
  assert.equal(order.discount, null);
  assert.equal(result.summary.guessedFields, 0);
  assert.ok(order.unresolved.some(item => item.field === "phone"));
});

test("parses explicit quantity and item syntax only", () => {
  const result = parseWhatsAppText("2 × قميص أزرق");
  assert.deepEqual(
    { name: result.orders[0].items[0].name, quantity: result.orders[0].items[0].quantity },
    { name: "قميص أزرق", quantity: 2 }
  );
});

test("Arabic-Indic digits are normalized for explicitly labelled quantity", () => {
  const result = parseWhatsAppText("المنتج: حذاء\nالكمية: ٣");
  assert.equal(result.orders[0].items[0].quantity, 3);
});

test("never turns sender metadata into customer identity", () => {
  const result = parseWhatsAppText("[13/12/2026, 10:00] Customer One: عايز أطلب");
  assert.equal(result.orders[0].customer.customerName, null);
  assert.equal(result.orders[0].sourceSender, "Customer One");
});

test("pairs each explicit quantity with the product immediately preceding it", () => {
  const result = parseWhatsAppText(
    "المنتج: قميص\nالكمية: 2\nالمنتج: بنطلون\nالكمية: 1"
  );
  assert.deepEqual(
    result.orders[0].items.map(item => [item.name, item.quantity]),
    [["قميص", 2], ["بنطلون", 1]]
  );
});

import { validateHumanReviewedDraft } from "./review.js";

test("human review gate blocks persistence when confirmation is absent", () => {
  const parsed = parseWhatsAppText("المنتج: قميص\nالكمية: 2");
  const result = validateHumanReviewedDraft({ mode: "draft_only", order: parsed.orders[0] }, {});
  assert.equal(result.valid, false);
  assert.equal(result.persistenceAllowed, false);
  assert.ok(result.errors.includes("human_confirmation_required"));
});

test("human review gate requires catalog choice and explicit prices and fees", () => {
  const parsed = parseWhatsAppText("المنتج: قميص\nالكمية: 2");
  const result = validateHumanReviewedDraft({ mode: "draft_only", order: parsed.orders[0] }, {
    confirmed: true,
    reviewedBy: "owner-1",
    customer: {
      customerName: "سارة",
      phone: "01012345678",
      governorate: "القاهرة",
      address: "عنوان مؤكد"
    },
    items: [{ catalogProductId: "product-1", quantity: 2, unitPrice: 150 }],
    shippingFee: 0,
    discount: 0
  });
  assert.equal(result.valid, true);
  assert.equal(result.persistenceAllowed, false);
  assert.equal(result.normalized.items[0].catalogProductId, "product-1");
  assert.equal(result.normalized.shippingFee, 0);
});

test("human review gate rejects missing customer, item and fee confirmations", () => {
  const parsed = parseWhatsAppText("المنتج: قميص\nالكمية: 2");
  const result = validateHumanReviewedDraft({ mode: "draft_only", order: parsed.orders[0] }, {
    confirmed: true,
    reviewedBy: "owner-1",
    customer: { customerName: "سارة" },
    items: [{ catalogProductId: "", quantity: 0, unitPrice: null }]
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("customer_phone_must_be_confirmed"));
  assert.ok(result.errors.includes("item_0_catalog_product_required"));
  assert.ok(result.errors.includes("shipping_fee_must_be_explicitly_confirmed"));
});


test("multi-sender conversation requires an explicit conversation review", () => {
  const parsed = parseWhatsAppText(
    "[13/12/2026, 10:00] Customer: الاسم: سارة\\n" +
    "[13/12/2026, 10:01] Store: المنتج: قميص\\n" +
    "[13/12/2026, 10:02] Customer: الكمية: 2"
  );
  const baseReview = {
    confirmed: true,
    reviewedBy: "owner-1",
    customer: {
      customerName: "سارة",
      phone: "01012345678",
      governorate: "القاهرة",
      address: "عنوان مؤكد"
    },
    items: [{ catalogProductId: "product-1", quantity: 2, unitPrice: 150 }],
    shippingFee: 0,
    discount: 0
  };
  const blocked = validateHumanReviewedDraft({ mode: "draft_only", order: parsed.orders[0] }, baseReview);
  assert.equal(blocked.valid, false);
  assert.ok(blocked.errors.includes("multi_sender_conversation_review_required"));

  const approvedForReview = validateHumanReviewedDraft(
    { mode: "draft_only", order: parsed.orders[0] },
    { ...baseReview, conversationReviewed: true }
  );
  assert.equal(approvedForReview.valid, true);
  assert.equal(approvedForReview.persistenceAllowed, false);
});
