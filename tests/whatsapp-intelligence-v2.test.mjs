import test from "node:test";
import assert from "node:assert/strict";
import {
  splitWhatsAppConversation,
  validateEvents,
  reduceThreadEvents,
  validateFinalOrder
} from "../whatsapp-intelligence-v2.js";

const sample = `[13/12/2026, 10:15] أحمد محمد:
صباح الخير، عايز أطلب 2 من اختبار، الواحد بـ100 جنيه، لون أسود مقاس L
العنوان مدينة نصر شارع عباس العقاد القاهرة
موبايلي 01012345678
الشحن 40 جنيه

[13/12/2026, 10:17] سارة محمود:
ممكن طلب لو سمحت
الاسم سارة محمود
تليفون 01123456789
الجيزة - فيصل - شارع الملكة
عايزة 3 اختبار الصورة، سعر القطعة 80
المقاس M واللون أبيض
الشحن 50
الخصم 10 جنيه

[13/12/2026, 10:19] أحمد محمد:
وكمان زودلي واحد اختبار لون أزرق مقاس XL
بس خليه في نفس الطلب الأول

[13/12/2026, 10:22] محمد علي:
أنا عايز 2 اختبار الصورة
السعر 80 للواحد
العنوان اسكندرية سيدي بشر
رقم 01234567890
الشحن لسه هسأل عليه وأقولك

[13/12/2026, 10:25] سارة محمود:
تمام، خلي الطلب زي ما هو متشكرين

[13/12/2026, 10:27] أحمد محمد:
الإجمالي بتاعي 340 جنيه

[13/12/2026, 10:29] محمد علي:
معلش، واحد بس مش 2`;

// Regression suite entry point.
test("splits WhatsApp export into sender threads without losing messages", () => {
  const result = splitWhatsAppConversation(sample);
  assert.equal(result.metadata.messageHeadersCount, 7);
  assert.equal(result.metadata.timestampHeadersCount, 7);
  assert.equal(result.metadata.uniqueSenderCount, 3);
  assert.equal(result.threads.length, 3);
  assert.deepEqual(result.threads.map(x => x.messages.length), [3, 2, 2]);
  assert.match(result.threads[0].messages[0].text, /01012345678/);
  assert.doesNotMatch(result.threads[0].senderLabel, /01012345678/);
});

test("rejects any extracted value whose evidence is not in the cited message", () => {
  const thread = { messages: [{ text: "عايز 2 من اختبار بسعر 100" }] };
  const result = validateEvents([{
    type: "start_order",
    orderId: "o1",
    messageIndex: 0,
    customer: {},
    product: {
      name: { value: "منتج مخترع", evidence: "2 من اختبار" },
      quantity: { value: 2, evidence: "2 من اختبار" },
      unitPrice: { value: 100, evidence: "بسعر 100" },
      variant: { value: "", evidence: "" }
    }
  }], thread);
  assert.equal(result.valid.length, 0);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rejected[0].reason, "evidence_not_grounded");
});

test("reducer keeps unmentioned shipping and discount unknown", () => {
  const thread = { messages: [{ text: "عايز 2 من اختبار بسعر 100" }] };
  const events = [{
    type: "start_order", orderId: "o1", messageIndex: 0,
    customer: {},
    product: {
      name: { value: "اختبار", evidence: "2 من اختبار" },
      quantity: { value: 2, evidence: "2 من اختبار" },
      unitPrice: { value: 100, evidence: "بسعر 100" },
      variant: { value: "", evidence: "" }
    }
  }];
  const result = reduceThreadEvents(events, thread);
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].products[0].quantity, 2);
  assert.equal(result.orders[0].products[0].unitPrice, 100);
  assert.equal(result.orders[0].shipping, null);
  assert.equal(result.orders[0].discount, null);
  assert.ok(validateFinalOrder(result.orders[0]).missingFields.includes("shipping"));
});

test("applies a later explicit quantity correction to the referenced order item", () => {
  const thread = {
    messages: [
      { text: "أنا عايز 2 اختبار الصورة السعر 80 للواحد" },
      { text: "معلش، واحد بس مش 2" }
    ]
  };
  const events = [
    {
      type: "start_order", orderId: "o1", messageIndex: 0,
      customer: {},
      product: {
        name: { value: "اختبار الصورة", evidence: "2 اختبار الصورة" },
        quantity: { value: 2, evidence: "2 اختبار الصورة" },
        unitPrice: { value: 80, evidence: "السعر 80" },
        variant: { value: "", evidence: "" }
      }
    },
    {
      type: "correct_quantity", orderId: "o1", messageIndex: 1,
      productIndex: 0, value: 1, evidence: "واحد بس مش 2"
    }
  ];
  const result = reduceThreadEvents(events, thread);
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].products.length, 1);
  assert.equal(result.orders[0].products[0].quantity, 1);
});

test("does not allow a later event to silently create a missing target order", () => {
  const thread = { messages: [{ text: "زود واحد اختبار كمان" }] };
  const result = reduceThreadEvents([{
    type: "add_product", orderId: "missing", messageIndex: 0,
    product: {
      name: { value: "اختبار", evidence: "واحد اختبار كمان" },
      quantity: { value: 1, evidence: "واحد اختبار كمان" },
      unitPrice: { value: null, evidence: "" },
      variant: { value: "", evidence: "" }
    }
  }], thread);
  assert.equal(result.orders.length, 0);
  assert.equal(result.reviewItems.length, 1);
});


test("keeps an added product in the same order without copying the earlier price", () => {
  const thread = {
    messages: [
      { text: "عايز أطلب 2 من اختبار، الواحد بـ100 جنيه، لون أسود مقاس L\nالشحن 40 جنيه" },
      { text: "وكمان زودلي واحد اختبار لون أزرق مقاس XL بس خليه في نفس الطلب الأول" },
      { text: "الإجمالي بتاعي 340 جنيه" }
    ]
  };
  const product = (name, quantity, unitPrice, variant, nameEvidence, quantityEvidence, priceEvidence, variantEvidence) => ({
    name: { value: name, evidence: nameEvidence },
    quantity: { value: quantity, evidence: quantityEvidence },
    unitPrice: { value: unitPrice, evidence: priceEvidence },
    variant: { value: variant, evidence: variantEvidence }
  });
  const events = [
    {
      type: "start_order", orderId: "o1", messageIndex: 0,
      customer: {},
      product: product("اختبار", 2, 100, "لون أسود مقاس L",
        "2 من اختبار", "2 من اختبار", "الواحد بـ100 جنيه", "لون أسود مقاس L")
    },
    {
      type: "set_order_field", orderId: "o1", messageIndex: 0,
      field: "shipping", value: 40, evidence: "الشحن 40 جنيه"
    },
    {
      type: "add_product", orderId: "o1", messageIndex: 1,
      product: product("اختبار", 1, null, "لون أزرق مقاس XL",
        "واحد اختبار", "واحد اختبار", "", "لون أزرق مقاس XL")
    },
    {
      type: "set_order_field", orderId: "o1", messageIndex: 2,
      field: "sourceTotal", value: 340, evidence: "الإجمالي بتاعي 340 جنيه"
    }
  ];
  const result = reduceThreadEvents(events, thread);
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].products.length, 2);
  assert.equal(result.orders[0].products[0].unitPrice, 100);
  assert.equal(result.orders[0].products[1].quantity, 1);
  assert.equal(result.orders[0].products[1].unitPrice, null);
  assert.equal(result.orders[0].products[1].variant, "لون أزرق مقاس XL");
  assert.equal(result.orders[0].products[0].evidence.name.quote, "2 من اختبار");
  assert.equal(result.orders[0].products[1].evidence.unitPrice, undefined);
  assert.equal(result.orders[0].shipping, 40);
  assert.equal(result.orders[0].discount, null);
  assert.equal(result.orders[0].sourceTotal, 340);
});
