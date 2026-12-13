/**
 * Gemini adapter for synthetic WhatsApp parser experiments only.
 *
 * Google states that free-tier prompts may be used to improve its products.
 * This module therefore rejects any input not explicitly classified synthetic.
 * It never receives customer identity, performs catalog matching, or persists data.
 */

const DEFAULT_MODEL = "gemini-2.5-flash-lite";
const MAX_TEXT_LENGTH = 12000;

function normalizeDigits(value) {
  return String(value).replace(/[٠-٩۰-۹]/g, digit => {
    const arabic = "٠١٢٣٤٥٦٧٨٩";
    const eastern = "۰۱۲۳۴۵۶۷۸۹";
    const index = arabic.indexOf(digit);
    return String(index >= 0 ? index : eastern.indexOf(digit));
  });
}

function extractJson(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("gemini_empty_response");
  }
  return JSON.parse(text);
}

function validateSuggestions(result, sourceText) {
  if (!result || typeof result !== "object" || !Array.isArray(result.items) ||
      !Array.isArray(result.unresolved)) {
    throw new Error("gemini_invalid_schema");
  }

  const items = result.items.map(item => {
    if (!item || typeof item.productText !== "string" ||
        typeof item.evidence !== "string" || !item.evidence.trim() ||
        !sourceText.includes(item.evidence) ||
        !item.evidence.includes(item.productText)) {
      throw new Error("gemini_evidence_not_verifiable");
    }

    let quantity = item.quantity;
    if (quantity !== null) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
        throw new Error("gemini_invalid_quantity");
      }
      const normalizedEvidence = normalizeDigits(item.evidence);
      if (!normalizedEvidence.match(new RegExp("(^|\\D)" + quantity + "($|\\D)"))) {
        throw new Error("gemini_quantity_without_numeric_evidence");
      }
    }

    return {
      productText: item.productText,
      quantity,
      evidence: item.evidence,
      catalogMatch: null,
      unitPrice: null,
      status: "suggestion_requires_human_review"
    };
  });

  if (result.unresolved.some(value => typeof value !== "string")) {
    throw new Error("gemini_invalid_unresolved");
  }

  return {
    mode: "synthetic_experiment_only",
    items,
    unresolved: result.unresolved,
    persistenceAllowed: false
  };
}

export async function analyzeSyntheticWhatsAppWithGemini({
  text,
  dataClassification
}, env, fetchImpl = fetch) {
  if (dataClassification !== "synthetic") {
    throw new Error("free_tier_synthetic_data_only");
  }
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT_LENGTH) {
    throw new Error("invalid_or_oversized_synthetic_text");
  }
  if (!env?.GEMINI_API_KEY) {
    throw new Error("gemini_api_key_missing");
  }

  const model = env.GEMINI_MODEL || DEFAULT_MODEL;
  const prompt = [
    "You extract candidate product lines from a synthetic WhatsApp order conversation.",
    "Return JSON only with this exact shape:",
    '{"items":[{"productText":"exact product wording copied from evidence","quantity":2,"evidence":"exact substring from input"}],"unresolved":["reason"]}',
    "Rules:",
    "- Copy productText and evidence exactly from the input.",
    "- quantity must be an explicit numeric quantity in the evidence, otherwise null.",
    "- Do not infer customer identity, phone, address, governorate, price, shipping, discount, product catalog IDs, or variants.",
    "- Do not invent missing information. Put ambiguity in unresolved.",
    "- The input is synthetic test data only.",
    "",
    "INPUT:",
    text
  ].join("\n");

  const response = await fetchImpl(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) + ":generateContent",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 }
      })
    }
  );

  if (!response.ok) {
    throw new Error("gemini_request_failed_" + response.status);
  }

  const payload = await response.json();
  const output = payload?.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("");
  const parsed = extractJson(output);
  return validateSuggestions(parsed, text);
}
