import test from "node:test";
import assert from "node:assert/strict";
import { analyzeSyntheticWhatsAppWithGemini } from "./gemini.js";
import { parseWhatsAppText } from "../whatsapp/parser.js";
import { validateHumanReviewedDraft } from "../whatsapp/review.js";

const env = { GEMINI_API_KEY: "test-key" };

function fakeFetch(payload, status = 200) {
  return async (url, options) => {
    assert.match(url, /gemini-2\.5-flash-lite:generateContent$/);
    assert.equal(options.headers["x-goog-api-key"], "test-key");
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload
    };
  };
}

test("rejects real or unclassified conversation content before network call", async () => {
  let called = false;
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "synthetic sample",
      dataClassification: "customer"
    }, env, async () => { called = true; }),
    /free_tier_synthetic_data_only/
  );
  assert.equal(called, false);
});

test("requires an API key", async () => {
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "طلب تجريبي: 2 قميص",
      dataClassification: "synthetic"
    }, {}, fakeFetch({})),
    /gemini_api_key_missing/
  );
});

test("accepts only evidence-backed synthetic suggestions", async () => {
  const input = "طلب تجريبي: ٢ قميص";
  const payload = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            items: [{
              productText: "قميص",
              quantity: 2,
              evidence: "٢ قميص"
            }],
            unresolved: []
          })
        }]
      }
    }]
  };
  const result = await analyzeSyntheticWhatsAppWithGemini({
    text: input,
    dataClassification: "synthetic"
  }, env, fakeFetch(payload));

  assert.equal(result.items[0].quantity, 2);
  assert.equal(result.items[0].catalogMatch, null);
  assert.equal(result.items[0].unitPrice, null);
  assert.equal(result.persistenceAllowed, false);
});

test("rejects invented product evidence", async () => {
  const payload = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            items: [{
              productText: "فستان",
              quantity: 1,
              evidence: "فستان واحد"
            }],
            unresolved: []
          })
        }]
      }
    }]
  };
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "الطلب: قميص",
      dataClassification: "synthetic"
    }, env, fakeFetch(payload)),
    /gemini_evidence_not_verifiable/
  );
});

test("rejects a quantity that is not numerically present in its evidence", async () => {
  const payload = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            items: [{
              productText: "قميص",
              quantity: 3,
              evidence: "قميص"
            }],
            unresolved: []
          })
        }]
      }
    }]
  };
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "قميص",
      dataClassification: "synthetic"
    }, env, fakeFetch(payload)),
    /gemini_quantity_without_numeric_evidence/
  );
});

test("rejects malformed JSON from the provider", async () => {
  const payload = {
    candidates: [{ content: { parts: [{ text: "not-json" }] } }]
  };
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "قميص",
      dataClassification: "synthetic"
    }, env, fakeFetch(payload)),
    SyntaxError
  );
});

test("surfaces provider errors without exposing request data", async () => {
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "قميص",
      dataClassification: "synthetic"
    }, env, fakeFetch({}, 429)),
    /gemini_request_failed_429/
  );
});

test("accepts Arabic-Indic numeric evidence and normalizes the quantity", async () => {
  const input = "طلب تجريبي: ٣ قميص";
  const payload = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            items: [{ productText: "قميص", quantity: 3, evidence: "٣ قميص" }],
            unresolved: []
          })
        }]
      }
    }]
  };
  const result = await analyzeSyntheticWhatsAppWithGemini({
    text: input,
    dataClassification: "synthetic"
  }, env, fakeFetch(payload));
  assert.equal(result.items[0].quantity, 3);
});

test("strips identity, pricing and catalog fields even if provider adds them", async () => {
  const input = "طلب تجريبي: 2 قميص";
  const payload = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            items: [{
              productText: "قميص",
              quantity: 2,
              evidence: "2 قميص",
              customerName: "invented",
              phone: "01000000000",
              address: "invented",
              price: 999,
              catalogId: "invented"
            }],
            unresolved: []
          })
        }]
      }
    }]
  };
  const result = await analyzeSyntheticWhatsAppWithGemini({
    text: input,
    dataClassification: "synthetic"
  }, env, fakeFetch(payload));
  assert.equal("customerName" in result.items[0], false);
  assert.equal("phone" in result.items[0], false);
  assert.equal("address" in result.items[0], false);
  assert.equal("price" in result.items[0], false);
  assert.equal("catalogId" in result.items[0], false);
  assert.equal(result.persistenceAllowed, false);
});

test("rejects oversized input before network call", async () => {
  let called = false;
  await assert.rejects(
    analyzeSyntheticWhatsAppWithGemini({
      text: "x".repeat(12001),
      dataClassification: "synthetic"
    }, env, async () => { called = true; }),
    /invalid_or_oversized_synthetic_text/
  );
  assert.equal(called, false);
});


test("synthetic end-to-end path keeps parser, Gemini suggestions and human review separate", async () => {
  const input = [
    "اسم العميل: أحمد تجريبي",
    "رقم الهاتف: 01012345678",
    "المحافظة: القاهرة",
    "العنوان: شارع تجريبي",
    "2 × قميص"
  ].join("\\n");

  const parsed = parseWhatsAppText(input);
  assert.equal(parsed.orders.length, 1);
  assert.equal(parsed.orders[0].customer.customerName, "أحمد تجريبي");
  assert.equal(parsed.orders[0].items[0].quantity, 2);
  assert.equal(parsed.orders[0].items[0].catalogMatch, null);

  const payload = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            items: [{ productText: "قميص", quantity: 2, evidence: "2 × قميص" }],
            unresolved: []
          })
        }]
      }
    }]
  };
  const suggestions = await analyzeSyntheticWhatsAppWithGemini({
    text: input,
    dataClassification: "synthetic"
  }, env, fakeFetch(payload));

  assert.equal(suggestions.items[0].productText, "قميص");
  assert.equal(suggestions.items[0].catalogMatch, null);
  assert.equal(suggestions.persistenceAllowed, false);

  const review = validateHumanReviewedDraft(
    { mode: "draft_only", order: parsed.orders[0] },
    {}
  );
  assert.equal(review.valid, false);
  assert.equal(review.persistenceAllowed, false);
  assert.ok(review.errors.includes("human_confirmation_required"));
  assert.ok(review.errors.includes("shipping_fee_must_be_explicitly_confirmed"));
});
