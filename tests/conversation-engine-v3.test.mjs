import test from "node:test";
import assert from "node:assert/strict";
import {
  segmentConversation,
  validateMessageCoverage,
  validateEvidenceEvents,
  reduceOrderEvents,
  buildConversationDraft
} from "../assistant-v3/conversation-engine.js";

const exportText = `[15/12/2026, 10:00] محمد - 01011111111:
أحمد سامي، رقم العميل 01022222222، اختبار الصورة، كمية 2.
[15/12/2026, 10:02] سارة - 01033333333:
منى محمود، رقم العميل 01044444444، اختبار الصورة، كمية 1.
[15/12/2026, 10:04] محمد - 01011111111:
خالد حسن، رقم العميل 01055555555، اختبار الصورة، كمية 3.
[15/12/2026, 10:06] محمود - 01066666666:
يوسف علي، رقم العميل 01077777777، منتج غير موجود، كمية 2.`;

test("segments messages while keeping sender metadata separate from customer data", () => {
  const result = segmentConversation(exportText);
  assert.equal(result.messages.length, 4);
  assert.equal(result.metadata.senderCount, 3);
  assert.equal(result.messages[0].source.senderPhone, "01011111111");
  assert.match(result.messages[0].text, /01022222222/);
  assert.notEqual(result.messages[0].source.senderPhone, "01022222222");
});

test("coverage marks omitted and duplicate classifications ambiguous", () => {
  const messages = segmentConversation(exportText).messages;
  const result = validateMessageCoverage(messages, [
    { messageIndex: 0, intent: "new_order", orderRef: "o1" },
    { messageIndex: 0, intent: "new_order", orderRef: "o2" },
    { messageIndex: 2, intent: "new_order", orderRef: "o3" }
  ]);
  assert.equal(result.coverage.totalMessages, 4);
  assert.equal(result.coverage.ambiguousMessages, 3);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.classifications[0].intent, "ambiguous");
  assert.equal(result.classifications[1].intent, "ambiguous");
});

test("does not bind a correction to the last order or to a sender", () => {
  const messages = segmentConversation(exportText).messages;
  const result = validateMessageCoverage(messages, [
    { messageIndex: 0, intent: "new_order", orderRef: "o1" },
    { messageIndex: 1, intent: "new_order", orderRef: "o2" },
    { messageIndex: 2, intent: "set_quantity", orderRef: "" },
    { messageIndex: 3, intent: "new_order", orderRef: "o3" }
  ]);
  assert.equal(result.classifications[2].intent, "ambiguous");
  assert.equal(result.classifications[2].orderRef, "");
});

test("rejects sender phone when proposed as customer phone", () => {
  const messages = segmentConversation(`[15/12/2026, 10:00] محمد - 01011111111:
طلب جديد
[15/12/2026, 10:01] محمد - 01011111111:
اسم العميل محمد، رقم العميل 01011111111`).messages;
  const map = validateMessageCoverage(messages, [
    { messageIndex: 0, intent: "new_order", orderRef: "o1" },
    { messageIndex: 1, intent: "update_field", orderRef: "o1" }
  ]);
  const result = validateEvidenceEvents(messages, [{
    type: "set_field",
    messageIndex: 1,
    orderRef: "o1",
    field: "customerPhone",
    value: "01011111111",
    valueEvidence: "01011111111",
    evidence: "رقم العميل 01011111111"
  }], map.classifications);
  assert.equal(result.valid.length, 0);
  assert.equal(result.rejected[0].reason, "sender_phone_cannot_be_customer_phone");
});

test("builds four independent drafts from four explicit order starts without persistence", () => {
  const messages = segmentConversation(exportText).messages;
  const map = messages.map((_, index) => ({
    messageIndex: index,
    intent: "new_order",
    orderRef: "o" + (index + 1)
  }));
  const events = [
    ["اختبار الصورة", 2, "01022222222"],
    ["اختبار الصورة", 1, "01044444444"],
    ["اختبار الصورة", 3, "01055555555"],
    ["منتج غير موجود", 2, "01077777777"]
  ].map(([name, quantity, phone], index) => ({
    type: "start_order",
    messageIndex: index,
    evidence: messages[index].text,
    item: {
      name,
      nameEvidence: name,
      quantity,
      quantityEvidence: String(quantity)
    }
  }));
  // The sample messages use Arabic words for quantities, so use the exact
  // source numeral in each line to keep this test strictly evidence-grounded.
  const text = `[15/12/2026, 10:00] محمد - 01011111111:
أحمد سامي، رقم العميل 01022222222، اختبار الصورة، 2.
[15/12/2026, 10:02] سارة - 01033333333:
منى محمود، رقم العميل 01044444444، اختبار الصورة، 1.
[15/12/2026, 10:04] محمد - 01011111111:
خالد حسن، رقم العميل 01055555555، اختبار الصورة، 3.
[15/12/2026, 10:06] محمود - 01066666666:
يوسف علي، رقم العميل 01077777777، منتج غير موجود، 2.`;
  const source = segmentConversation(text).messages;
  const exactEvents = events.map((event, index) => ({
    ...event,
    evidence: source[index].text,
    item: {
      ...event.item,
      nameEvidence: event.item.name,
      quantityEvidence: String(event.item.quantity)
    }
  }));
  const draft = buildConversationDraft(text, map, exactEvents);
  assert.equal(draft.orders.length, 4);
  assert.deepEqual(draft.orders.map(order => order.orderRef), ["o1", "o2", "o3", "o4"]);
  assert.equal(draft.persistenceAllowed, false);
  assert.equal(draft.coverage.complete, true);
  assert.equal(draft.canApprove, true);
});

test("reducer never creates an order for a correction with an unknown target", () => {
  const result = reduceOrderEvents([{
    type: "set_quantity",
    messageIndex: 0,
    orderRef: "missing",
    itemIndex: 0,
    value: 5
  }]);
  assert.equal(result.orders.length, 0);
  assert.equal(result.reviewItems[0].reason, "target_order_not_found");
});

test("blocks approval when a classified order message has no validated event", () => {
  const text = `[15/12/2026, 10:00] محمد - 01011111111:
عايز 2 اختبار الصورة
[15/12/2026, 10:01] محمد - 01011111111:
ضيف واحدة كمان لنفس الطلب`;
  const draft = buildConversationDraft(text, [
    { messageIndex: 0, intent: "new_order", orderRef: "o1" },
    { messageIndex: 1, intent: "add_item", orderRef: "o1" }
  ], [{
    type: "start_order",
    messageIndex: 0,
    evidence: "عايز 2 اختبار الصورة",
    item: {
      name: "اختبار الصورة",
      nameEvidence: "اختبار الصورة",
      quantity: 2,
      quantityEvidence: "2"
    }
  }]);
  assert.equal(draft.eventCoverage.complete, false);
  assert.deepEqual(draft.eventCoverage.missingMessageIndexes, [1]);
  assert.equal(draft.canApprove, false);
});

test("rejects an event whose event type conflicts with the message classification", () => {
  const messages = segmentConversation(`[15/12/2026, 10:00] محمد - 01011111111:
عايز 2 اختبار الصورة`).messages;
  const map = validateMessageCoverage(messages, [
    { messageIndex: 0, intent: "new_order", orderRef: "o1" }
  ]);
  const result = validateEvidenceEvents(messages, [{
    type: "add_item",
    messageIndex: 0,
    orderRef: "o1",
    evidence: messages[0].text,
    item: {
      name: "اختبار الصورة",
      nameEvidence: "اختبار الصورة",
      quantity: 2,
      quantityEvidence: "2"
    }
  }], map.classifications);
  assert.equal(result.valid.length, 0);
  assert.equal(result.rejected[0].reason, "event_intent_mismatch");
});
