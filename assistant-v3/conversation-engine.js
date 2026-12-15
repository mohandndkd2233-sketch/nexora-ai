/**
 * NEXORA Conversation Engine V3 — deterministic safety core.
 *
 * This module does not call an AI provider and never persists business data.
 * AI may propose message intents/events; this module validates coverage,
 * evidence, order references, sender-metadata isolation and deterministic
 * reduction before a draft can be shown to a human.
 */

const PHONE_RE = /(?:\+?20|0020)?\s*0?1[0125]\d{8}/u;
const ALLOWED_INTENTS = new Set([
  "new_order", "add_item", "set_quantity", "update_field",
  "acknowledge", "unrelated", "ambiguous"
]);
const MUTABLE_FIELDS = new Set([
  "customerName", "customerPhone", "governorate", "city", "district",
  "address", "shipping", "discount", "note"
]);
const EVENT_TYPES = new Set([
  "start_order", "add_item", "set_quantity", "set_field", "unresolved"
]);

export function normalizeDigits(value) {
  return String(value ?? "").replace(/[٠-٩۰-۹]/gu, ch => {
    const arabic = "٠١٢٣٤٥٦٧٨٩";
    const persian = "۰۱۲۳۴۵۶۷۸۹";
    const index = arabic.indexOf(ch);
    return String(index >= 0 ? index : persian.indexOf(ch));
  });
}

export function normalizeText(value) {
  return normalizeDigits(value)
    .normalize("NFKC")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/[\u064b-\u065f\u0670]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("ar");
}

function extractPhone(value) {
  const match = normalizeDigits(value).match(PHONE_RE);
  return match ? match[0].replace(/[\s-]/gu, "") : null;
}

function parseHeader(line) {
  const text = String(line || "").trim();
  const timestamp = text.match(/^\[([^\]]{5,40})\]\s*(.{1,100}?):\s?(.*)$/u);
  if (timestamp) {
    return {
      sender: timestamp[2].trim(),
      senderPhone: extractPhone(timestamp[2]),
      timestamp: timestamp[1].trim(),
      body: timestamp[3] || ""
    };
  }

  // WhatsApp sender export line: محمد - 010xxxxxxxx: message
  const sender = text.match(/^(.{1,80}?)\s*[-–—]\s*((?:\+?20|0020)?\s*0?1[0125]\d{8})\s*:\s?(.*)$/u);
  if (sender) {
    return {
      sender: sender[1].trim(),
      senderPhone: extractPhone(sender[2]),
      timestamp: null,
      body: sender[3] || ""
    };
  }

  // Standard sender line with a phone number; a customer name alone is NOT
  // treated as a WhatsApp sender and remains part of the message evidence.
  const phoneHeader = text.match(/^([^:]{1,100}):\s?(.*)$/u);
  if (phoneHeader && extractPhone(phoneHeader[1])) {
    return {
      sender: phoneHeader[1].trim(),
      senderPhone: extractPhone(phoneHeader[1]),
      timestamp: null,
      body: phoneHeader[2] || ""
    };
  }
  return null;
}

/**
 * Splits the export into immutable message records. Sender metadata is
 * explicitly separated from customer fields; messages are never grouped
 * into orders by sender identity.
 */
export function segmentConversation(input) {
  const lines = String(input ?? "")
    .replace(/\r\n?/gu, "\n")
    .split("\n");
  const messages = [];
  let current = null;
  const preamble = [];

  const flush = () => {
    if (!current) return;
    const body = current.text.trim();
    if (body) {
      messages.push({
        messageIndex: messages.length,
        text: body,
        source: {
          sender: current.sender || null,
          senderPhone: current.senderPhone || null,
          timestamp: current.timestamp || null
        }
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const header = parseHeader(line);
    if (header) {
      flush();
      current = { ...header, text: header.body };
      continue;
    }
    if (!current) {
      preamble.push(line);
      continue;
    }
    current.text += (current.text ? "\n" : "") + line;
  }
  flush();

  if (preamble.length) {
    messages.unshift({
      messageIndex: -1,
      text: preamble.join("\n"),
      source: { sender: null, senderPhone: null, timestamp: null },
      unassigned: true
    });
    messages.forEach((message, index) => {
      if (message.messageIndex >= 0) message.messageIndex = index;
    });
  }

  return {
    messages,
    metadata: {
      inputLineCount: lines.length,
      messageCount: messages.length,
      senderCount: new Set(messages.map(x => x.source.sender).filter(Boolean)).size,
      senderPhoneCount: messages.filter(x => x.source.senderPhone).length,
      unassignedPreambleCount: preamble.length ? 1 : 0
    }
  };
}

function normalizeMessageIndex(value, count) {
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 && index < count ? index : null;
}

/**
 * Every message receives exactly one classification. Missing, duplicate or
 * malformed classifications fail closed to ambiguous. A sender can never be
 * used as an order key by this validator.
 */
export function validateMessageCoverage(messages, proposedMap) {
  const source = Array.isArray(messages) ? messages : [];
  const candidates = new Map();
  const duplicateIndexes = new Set();

  for (const raw of Array.isArray(proposedMap) ? proposedMap : []) {
    const index = normalizeMessageIndex(raw?.messageIndex, source.length);
    if (index === null) continue;
    if (candidates.has(index)) {
      duplicateIndexes.add(index);
      continue;
    }
    const intent = ALLOWED_INTENTS.has(raw?.intent) ? raw.intent : "ambiguous";
    candidates.set(index, {
      messageIndex: index,
      intent: duplicateIndexes.has(index) ? "ambiguous" : intent,
      orderRef: typeof raw?.orderRef === "string" ? raw.orderRef.trim() : "",
      summary: String(raw?.summary || "").slice(0, 180)
    });
  }

  const classifications = source.map((message, index) => {
    const item = candidates.get(index);
    if (!item || duplicateIndexes.has(index)) {
      return {
        messageIndex: index,
        intent: "ambiguous",
        orderRef: "",
        summary: duplicateIndexes.has(index)
          ? "تصنيف مكرر للرسالة؛ يلزم مراجعتها"
          : "رسالة لم يصنفها المحرك؛ يلزم مراجعتها"
      };
    }
    return item;
  });

  const orderStarts = classifications.filter(x => x.intent === "new_order");
  const orderRefs = new Set();
  for (const start of orderStarts) {
    if (!/^o[1-9]\d{0,3}$/u.test(start.orderRef) || orderRefs.has(start.orderRef)) {
      start.intent = "ambiguous";
      start.orderRef = "";
      start.summary = "بداية الطلب بلا مرجع فريد؛ يلزم مراجعتها";
    } else {
      orderRefs.add(start.orderRef);
    }
  }

  for (const item of classifications) {
    if (["add_item", "set_quantity", "update_field"].includes(item.intent) &&
        (!item.orderRef || !orderRefs.has(item.orderRef))) {
      item.intent = "ambiguous";
      item.orderRef = "";
      item.summary = "التعديل لا يشير إلى طلب معروف بشكل مؤكد";
    }
    if (["ambiguous", "acknowledge", "unrelated"].includes(item.intent)) {
      item.orderRef = "";
    }
  }

  const covered = classifications.length;
  const ambiguous = classifications.filter(x => x.intent === "ambiguous").length;
  return {
    classifications,
    coverage: {
      totalMessages: source.length,
      classifiedMessages: covered,
      missingMessages: source.length - covered,
      ambiguousMessages: ambiguous,
      complete: covered === source.length && ambiguous === 0
    }
  };
}

function evidenceMatches(messageText, evidence) {
  const haystack = normalizeText(messageText);
  const needle = normalizeText(evidence);
  return Boolean(needle) && haystack.includes(needle);
}

/**
 * Accept only evidence-grounded events. Customer phone must be present in
 * message text and must not equal the WhatsApp export sender's phone.
 */
export function validateEvidenceEvents(messages, events, classifications) {
  const byIndex = new Map((classifications || []).map(x => [x.messageIndex, x]));
  const valid = [];
  const rejected = [];

  for (const raw of Array.isArray(events) ? events : []) {
    const index = normalizeMessageIndex(raw?.messageIndex, messages.length);
    const mapped = index === null ? null : byIndex.get(index);
    const message = index === null ? null : messages[index];
    const reject = reason => rejected.push({
      messageIndex: index,
      reason,
      eventType: String(raw?.type || "unknown")
    });

    if (!message || !mapped) { reject("message_not_in_coverage_map"); continue; }
    if (!EVENT_TYPES.has(raw?.type)) { reject("unsupported_event_type"); continue; }
    if (raw.type === "unresolved") {
      valid.push({ type: "unresolved", messageIndex: index, orderRef: "", reason: String(raw.reason || "غير محدد") });
      continue;
    }
    const expectedIntent = {
      start_order: "new_order",
      add_item: "add_item",
      set_quantity: "set_quantity",
      set_field: "update_field"
    }[raw.type];
    if (mapped.intent !== expectedIntent) {
      reject("event_intent_mismatch"); continue;
    }
    if (raw.type !== "start_order" && mapped.orderRef !== raw.orderRef) {
      reject("event_order_reference_mismatch"); continue;
    }

    const event = { type: raw.type, messageIndex: index, orderRef: mapped.orderRef };
    const evidence = String(raw.evidence || "");
    if (!evidenceMatches(message.text, evidence)) {
      reject("evidence_not_grounded"); continue;
    }
    event.evidence = evidence;

    if (raw.type === "start_order" || raw.type === "add_item") {
      const name = String(raw.item?.name || "").trim();
      const itemEvidence = String(raw.item?.nameEvidence || evidence);
      const quantity = Number(raw.item?.quantity);
      const quantityEvidence = String(raw.item?.quantityEvidence || "");
      if (!name || !evidenceMatches(message.text, itemEvidence)) {
        reject("item_name_not_grounded"); continue;
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999 ||
          !evidenceMatches(message.text, quantityEvidence)) {
        reject("quantity_not_grounded"); continue;
      }
      event.item = {
        name,
        quantity,
        unitPrice: null,
        unitPriceEvidence: "",
        color: null,
        size: null
      };
      const price = raw.item?.unitPrice;
      if (price !== null && price !== undefined) {
        const priceEvidence = String(raw.item?.unitPriceEvidence || "");
        if (!Number.isFinite(Number(price)) || Number(price) < 0 ||
            !evidenceMatches(message.text, priceEvidence)) {
          reject("price_not_grounded"); continue;
        }
        event.item.unitPrice = Number(price);
        event.item.unitPriceEvidence = priceEvidence;
      }
    }

    if (raw.type === "set_quantity") {
      const quantity = Number(raw.value);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999 ||
          !evidenceMatches(message.text, String(raw.valueEvidence || ""))) {
        reject("quantity_not_grounded"); continue;
      }
      event.itemIndex = Number.isInteger(raw.itemIndex) && raw.itemIndex >= 0 ? raw.itemIndex : null;
      if (event.itemIndex === null) { reject("target_item_missing"); continue; }
      event.value = quantity;
      event.valueEvidence = String(raw.valueEvidence);
    }

    if (raw.type === "set_field") {
      if (!MUTABLE_FIELDS.has(raw.field)) { reject("unsupported_field"); continue; }
      const value = raw.value;
      const valueEvidence = String(raw.valueEvidence || "");
      if (value === null || value === undefined || !evidenceMatches(message.text, valueEvidence)) {
        reject("field_value_not_grounded"); continue;
      }
      if (raw.field === "customerPhone") {
        const customerPhone = extractPhone(value);
        if (!customerPhone || customerPhone !== extractPhone(valueEvidence) ||
            customerPhone === message.source.senderPhone) {
          reject("sender_phone_cannot_be_customer_phone"); continue;
        }
      }
      event.field = raw.field;
      event.value = value;
      event.valueEvidence = valueEvidence;
    }

    valid.push(event);
  }

  return { valid, rejected };
}

/**
 * Pure reducer for draft state. It never persists and never infers a target.
 */
export function reduceOrderEvents(events) {
  const orders = new Map();
  const reviewItems = [];

  for (const event of Array.isArray(events) ? events : []) {
    if (event.type === "unresolved") {
      reviewItems.push({ messageIndex: event.messageIndex, reason: event.reason });
      continue;
    }
    if (event.type === "start_order") {
      if (orders.has(event.orderRef)) {
        reviewItems.push({ messageIndex: event.messageIndex, reason: "duplicate_order_start" });
        continue;
      }
      orders.set(event.orderRef, {
        orderRef: event.orderRef,
        customer: {},
        items: [structuredClone(event.item)],
        fields: {},
        sourceMessageIndexes: [event.messageIndex],
        status: "draft"
      });
      continue;
    }

    const order = orders.get(event.orderRef);
    if (!order) {
      reviewItems.push({ messageIndex: event.messageIndex, reason: "target_order_not_found" });
      continue;
    }
    if (event.type === "add_item") {
      order.items.push(structuredClone(event.item));
    } else if (event.type === "set_quantity") {
      if (!order.items[event.itemIndex]) {
        reviewItems.push({ messageIndex: event.messageIndex, reason: "target_item_not_found" });
        continue;
      }
      order.items[event.itemIndex].quantity = event.value;
    } else if (event.type === "set_field") {
      order.fields[event.field] = event.value;
      if (event.field === "customerName" || event.field === "customerPhone") {
        order.customer[event.field] = event.value;
      }
    }
    order.sourceMessageIndexes.push(event.messageIndex);
  }

  return { orders: [...orders.values()], reviewItems };
}

export function buildConversationDraft(input, proposedMap, proposedEvents) {
  const segmented = segmentConversation(input);
  const coverage = validateMessageCoverage(segmented.messages, proposedMap);
  const eventValidation = validateEvidenceEvents(
    segmented.messages,
    proposedEvents,
    coverage.classifications
  );
  const reduced = reduceOrderEvents(eventValidation.valid);
  const requiredMessages = coverage.classifications.filter(item =>
    ["new_order", "add_item", "set_quantity", "update_field"].includes(item.intent)
  );
  const representedIndexes = new Set(eventValidation.valid.map(event => event.messageIndex));
  const missingEventIndexes = requiredMessages
    .filter(item => !representedIndexes.has(item.messageIndex))
    .map(item => item.messageIndex);
  if (missingEventIndexes.length) {
    for (const messageIndex of missingEventIndexes) {
      reduced.reviewItems.push({
        messageIndex,
        reason: "classified_message_has_no_validated_event"
      });
    }
  }
  const eventCoverage = {
    requiredMessages: requiredMessages.length,
    representedMessages: requiredMessages.length - missingEventIndexes.length,
    missingMessageIndexes: missingEventIndexes,
    complete: missingEventIndexes.length === 0
  };
  const blocked = !coverage.coverage.complete ||
    !eventCoverage.complete ||
    eventValidation.rejected.length > 0 ||
    reduced.reviewItems.length > 0;
  return {
    schemaVersion: "nexora.conversation-engine.v3",
    mode: "draft_only",
    source: segmented,
    coverage: coverage.coverage,
    eventCoverage,
    classifications: coverage.classifications,
    events: eventValidation.valid,
    rejectedEvents: eventValidation.rejected,
    orders: reduced.orders,
    reviewItems: reduced.reviewItems,
    canApprove: !blocked && reduced.orders.length > 0,
    persistenceAllowed: false
  };
}
