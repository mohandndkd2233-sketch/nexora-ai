/**
 * NEXORA Assistant V2 — conservative WhatsApp text parser.
 *
 * This module is intentionally deterministic and provider-free. It extracts
 * only explicitly labelled fields and explicit item syntax. It never maps
 * unknown product names to catalog entries and never treats export sender
 * metadata as customer identity.
 */

const FIELD_LABELS = {
  customerName: ["اسم العميل", "اسم الزبون", "الاسم", "اسم"],
  phone: ["رقم الهاتف", "رقم الموبايل", "الموبايل", "الهاتف", "التليفون", "رقم"],
  governorate: ["المحافظة", "محافظه"],
  area: ["المنطقة", "المنطقه", "الحي"],
  address: ["العنوان", "عنوان"],
  shipping: ["الشحن", "مصاريف الشحن"],
  discount: ["الخصم"],
  note: ["ملاحظات", "ملحوظة"]
};

const ORDER_START = /(?:طلب\s+جديد|بداية\s+طلب|order\s*#?\s*\d+)/iu;
const TIMESTAMP_PREFIX = /^\s*\[(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^:]{1,100}):\s?(.*)$/u;
const SIMPLE_TIMESTAMP_PREFIX = /^\s*\[(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?)\]\s?(.*)$/u;
const PHONE_RE = /(?:\+?20|0020)?\s*0?1[0125]\d{8}/u;

function clean(value) {
  return String(value ?? "").replace(/[\u200e\u200f\u202a-\u202e]/gu, "").trim();
}

function normalizeDigits(value) {
  return String(value).replace(/[٠-٩۰-۹]/gu, ch => {
    const arabic = "٠١٢٣٤٥٦٧٨٩";
    const persian = "۰۱۲۳۴۵۶۷۸۹";
    const index = arabic.indexOf(ch);
    return String(index >= 0 ? index : persian.indexOf(ch));
  });
}

function parseLine(rawLine, index) {
  const line = clean(rawLine);
  if (!line) return { kind: "empty", index };

  const match = line.match(TIMESTAMP_PREFIX);
  if (match) {
    return {
      kind: "message",
      index,
      date: match[1],
      time: match[2],
      sender: clean(match[3]),
      text: clean(match[4]),
      metadata: true
    };
  }

  const timestampOnly = line.match(SIMPLE_TIMESTAMP_PREFIX);
  if (timestampOnly) {
    return {
      kind: "metadata",
      index,
      date: timestampOnly[1],
      time: timestampOnly[2],
      text: clean(timestampOnly[3])
    };
  }

  return { kind: "plain", index, text: line };
}

function findLabelValue(text, labels) {
  const alternatives = labels
    .slice()
    .sort((a, b) => b.length - a.length)
    .map(label => label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("|");
  const expression = new RegExp("^(?:" + alternatives + ")\\s*[:：=-]\\s*(.+)$", "iu");
  const match = clean(text).match(expression);
  return match ? clean(match[1]) : null;
}

function fieldRecord(value, source, lineIndex) {
  return value ? { value, evidence: source, lineIndex } : null;
}

function extractPhone(text) {
  const normalized = normalizeDigits(text);
  const match = normalized.match(PHONE_RE);
  if (!match) return null;
  return match[0].replace(/[\s-]/gu, "");
}

function parseExplicitItem(text, lineIndex) {
  const value = clean(text);
  if (!value) return null;

  // Supported unambiguous forms:
  // "المنتج: قميص أسود" + "الكمية: 2" (combined later)
  // "2 × قميص أسود" / "2 x قميص أسود" / "عدد 2 من قميص أسود"
  let match = value.match(/^(\d+)\s*[x×*]\s*(.+)$/iu);
  if (!match) match = value.match(/^عدد\s*(\d+)\s+من\s+(.+)$/iu);
  if (!match) return null;

  const quantity = Number(normalizeDigits(match[1]));
  const name = clean(match[2]);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999 || !name) return null;

  return {
    name,
    quantity,
    catalogMatch: null,
    evidence: value,
    lineIndex,
    reviewRequired: true,
    reviewReason: "catalog_match_not_performed"
  };
}

function makeOrder(messages, groupIndex) {
  const sourceSenders = [...new Set(messages.map(message => message.sender).filter(Boolean))];
  const order = {
    groupId: "wa-group-" + (groupIndex + 1),
    sourceSender: sourceSenders.length === 1 ? sourceSenders[0] : null,
    sourceSenders,
    customer: {
      customerName: null,
      phone: null,
      governorate: null,
      area: null,
      address: null
    },
    items: [],
    shipping: null,
    discount: null,
    note: null,
    status: "draft",
    confidence: "low",
    unresolved: [],
    evidence: {},
    metadata: {
      senderIsExportMetadata: sourceSenders.length > 0,
      sourceSenders,
      conversationReviewRequired: sourceSenders.length > 1,
      messageCount: messages.length,
      timestamps: messages.filter(message => message.date).map(message => ({
        date: message.date,
        time: message.time
      }))
    }
  };

  const pendingItems = [];
  let lastUnquantifiedItem = null;

  for (const message of messages) {
    const text = message.text;
    for (const [field, labels] of Object.entries(FIELD_LABELS)) {
      const value = findLabelValue(text, labels);
      if (!value) continue;

      if (field === "customerName" || field === "phone" ||
          field === "governorate" || field === "area" || field === "address") {
        const target = field === "customerName" || field === "phone" ? field : field;
        if (field === "phone") {
          const phone = extractPhone(value);
          if (phone) {
            order.customer.phone = phone;
            order.evidence.phone = fieldRecord(phone, text, message.index);
          } else {
            order.unresolved.push({ field: "phone", reason: "label_value_not_valid_phone", evidence: text });
          }
        } else {
          order.customer[target] = value;
          order.evidence[field] = fieldRecord(value, text, message.index);
        }
      } else if (field === "shipping" || field === "discount") {
        const numeric = normalizeDigits(value).match(/^\d+(?:\.\d+)?$/u);
        if (numeric) {
          order[field] = Number(numeric[0]);
          order.evidence[field] = fieldRecord(order[field], text, message.index);
        } else {
          order.unresolved.push({ field, reason: "non_numeric_or_ambiguous_value", evidence: text });
        }
      } else if (field === "note") {
        order.note = value;
        order.evidence.note = fieldRecord(value, text, message.index);
      }
    }

    const labelledProduct = findLabelValue(text, ["المنتج", "الصنف", "اسم المنتج"]);
    if (labelledProduct) {
      const item = { name: labelledProduct, quantity: null, evidence: text, lineIndex: message.index };
      pendingItems.push(item);
      lastUnquantifiedItem = item;
    }

    const labelledQuantity = findLabelValue(text, ["الكمية", "عدد القطع", "العدد"]);
    if (labelledQuantity) {
      const numeric = normalizeDigits(labelledQuantity).match(/^\d+$/u);
      const quantity = numeric ? Number(numeric[0]) : null;
      if (quantity && quantity > 0 && quantity <= 999 && lastUnquantifiedItem) {
        lastUnquantifiedItem.quantity = quantity;
        lastUnquantifiedItem.quantityEvidence = text;
        lastUnquantifiedItem = null;
      } else {
        order.unresolved.push({ field: "quantity", reason: "non_integer_or_unpaired_quantity", evidence: text });
      }
    }

    const explicitItem = parseExplicitItem(text, message.index);
    if (explicitItem) order.items.push(explicitItem);
  }

  for (const item of pendingItems) {
    order.items.push({
      name: item.name,
      quantity: item.quantity,
      catalogMatch: null,
      evidence: item.evidence,
      quantityEvidence: item.quantityEvidence || null,
      lineIndex: item.lineIndex,
      reviewRequired: true,
      reviewReason: item.quantity === null
        ? "quantity_missing_or_ambiguous"
        : "catalog_match_not_performed"
    });
    if (item.quantity === null) {
      order.unresolved.push({ field: "quantity", reason: "quantity_missing_for_product", evidence: item.evidence });
    }
  }

  if (sourceSenders.length > 1) {
    order.unresolved.push({
      field: "conversation",
      reason: "multiple_export_senders_require_human_review",
      evidence: sourceSenders
    });
  }

  for (const field of ["customerName", "phone", "governorate", "address"]) {
    if (!order.customer[field]) order.unresolved.push({ field, reason: "not_explicitly_provided" });
  }
  if (!order.items.length) order.unresolved.push({ field: "items", reason: "no_explicit_product_line" });
  if (order.items.some(item => item.quantity === null)) order.unresolved.push({ field: "quantity", reason: "missing_or_ambiguous" });

  order.confidence = order.unresolved.length === 0 && order.items.length > 0 ? "reviewable" : "incomplete";
  return order;
}

/**
 * Parse WhatsApp export/plain text into conservative draft groups.
 * Sender boundaries are message metadata, not order boundaries. A conversation
 * stays together until an explicit order-start marker; multi-sender conversations
 * are flagged for human review. Sender labels are never customerName.
 */
export function parseWhatsAppText(input) {
  const lines = String(input ?? "").split(/\r?\n/u);
  const parsed = lines.map(parseLine);
  const groups = [];
  let current = null;
  let metadataLines = 0;
  let ignoredLines = 0;

  function flush() {
    if (current && current.messages.length) {
      const senders = [...new Set(current.messages.map(message => message.sender).filter(Boolean))];
      if (senders.length <= 1) {
        groups.push(current);
      } else {
        // Split mixed exports by explicit sender metadata. Continuation lines
        // without a header remain attached to the most recent sender.
        const buckets = new Map();
        let activeSender = null;
        for (const message of current.messages) {
          if (message.sender) activeSender = message.sender;
          const key = message.sender || activeSender || "__unattributed__";
          if (!buckets.has(key)) buckets.set(key, { messages: [] });
          buckets.get(key).messages.push(message);
        }
        for (const bucket of buckets.values()) {
          if (bucket.messages.length) groups.push(bucket);
        }
      }
    }
    current = null;
  }

  for (const line of parsed) {
    if (line.kind === "empty") continue;
    if (line.kind === "metadata") {
      metadataLines += 1;
      continue;
    }
    if (line.kind === "message") {
      metadataLines += 1;
      const startsNewOrder = ORDER_START.test(line.text);
      if (startsNewOrder) flush();
      if (!current) current = { messages: [] };
      const content = line.text.replace(ORDER_START, "").trim();
      // Preserve sender/timestamp metadata even when the order marker is the
      // entire message body; otherwise the first export sender disappears.
      current.messages.push({ ...line, text: content });
      continue;
    }

    if (!current) current = { messages: [] };
    current.messages.push(line);
    if (!line.text) ignoredLines += 1;
  }
  flush();

  // Split a pasted batch of independent customer conversations only when
  // sender labels form non-repeating consecutive blocks and each block contains
  // its own explicit customer name, phone and product. Normal two-person chats
  // alternate senders, so they remain one conversation.
  if (groups.length === 1) {
    const messages = groups[0].messages;
    const runs = [];
    for (const message of messages) {
      const sender = clean(message.sender);
      const previous = runs[runs.length - 1];
      if (!previous || previous.sender !== sender) runs.push({ sender, messages: [message] });
      else previous.messages.push(message);
    }
    const runSenders = runs.map(run => run.sender).filter(Boolean);
    const allSendersUnique = runSenders.length === runs.length && new Set(runSenders).size === runSenders.length;
    const eachRunIsAnOrder = runs.length >= 2 && runs.every(run => {
      const text = run.messages.map(message => message.text || "").join("\n");
      const hasCustomerName = /(?:اسم\\s*(?:العميل|الزبون)?|الاسم)\\s*[:：=-]?\\s*[^\\n]{2,}/iu.test(text);
      const hasCustomerPhone = /(?:رقم\\s*(?:العميل|الهاتف|الموبايل)|رقم)\\s*[:：=-]?\\s*0?1[0125][\\d٠-٩۰-۹\\s-]{8,}/u.test(text);
      const hasProduct = /(?:المنتج|الصنف|اسم المنتج)\\s*[:：=-]\\s*[^\\n]{2,}/iu.test(text);
      return Boolean(run.sender && hasCustomerName && hasCustomerPhone && hasProduct);
    });
    if (allSendersUnique && eachRunIsAnOrder) {
      groups.splice(0, 1, ...runs.map(run => ({ messages: run.messages })));
    }
  }

  const orders = groups.map((group, index) => makeOrder(group.messages, index));
  // Keep AI extraction inputs aligned one-to-one with deterministic draft groups.
  // Only message bodies are sent; export sender labels and timestamps stay metadata.
  const segments = groups.map(group => {
    const messages = group.messages || [];
    const senders = [...new Set(messages.map(message => clean(message.sender)).filter(Boolean))];
    return {
      text: messages.map(message => String(message.text || "")).filter(Boolean).join("\n"),
      senderCount: senders.length,
      sourceSenders: senders
    };
  });
  return {
    schemaVersion: "nexora.whatsapp.draft.v1",
    mode: "draft_only",
    orders,
    segments,
    summary: {
      inputLines: lines.length,
      senderGroups: groups.length,
      draftOrders: orders.length,
      exportHeaderLinesIsolated: metadataLines,
      ignoredLines,
      guessedFields: 0,
      catalogMatches: 0
    }
  };
}
