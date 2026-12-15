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
  unitPrice: ["سعر الوحدة", "سعر القطعة", "سعر المنتج", "السعر", "سعر"],
  note: ["ملاحظات", "ملحوظة"]
};

const ORDER_START = /(?:طلب\s+جديد|بداية\s+طلب|order\s*#?\s*\d+)/iu;
const TIMESTAMP_PREFIX = /^\s*\[?([0-9٠-٩۰-۹]{1,4}[\/.-][0-9٠-٩۰-۹]{1,2}[\/.-][0-9٠-٩۰-۹]{1,4})[,،]\s*([0-9٠-٩۰-۹]{1,2}:[0-9٠-٩۰-۹]{2}(?::[0-9٠-٩۰-۹]{2})?)(?:\s*([AaPp]\.?[Mm]\.?|ص|م))?\]?\s*(?:[-–]\s*)?([^:]{1,100}):\s?(.*)$/iu;
const SIMPLE_TIMESTAMP_PREFIX = /^\s*\[?([0-9٠-٩۰-۹]{1,4}[\/.-][0-9٠-٩۰-۹]{1,2}[\/.-][0-9٠-٩۰-۹]{1,4})[,،]\s*([0-9٠-٩۰-۹]{1,2}:[0-9٠-٩۰-۹]{2}(?::[0-9٠-٩۰-۹]{2})?)(?:\s*([AaPp]\.?[Mm]\.?|ص|م))?\]?\s*(.*)$/iu;
const PHONE_RE = /(?:\+?20|0020)?[\s-]*0?1[0125][\s-]*\d{4}[\s-]*\d{4}/u;
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const SYSTEM_MESSAGE_RE = /^(?:<media omitted>|<attached:.*>|<تم استبعاد الوسائط>|\(\s*media omitted\s*\)|تم حذف هذه الرسالة|you deleted this message|this message was deleted|هذه الرسالة محذوفة|.*end-to-end encrypted.*|.*مشفرة بالكامل.*)$/iu;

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

function parseTimestamp(dateText, timeText, meridiem) {
  const [first, second, third] = normalizeDigits(dateText).split(/[\/.-]/u).map(Number);
  let day = first, month = second, year = third;
  if (first > 31) {
    year = first; month = second; day = third;
  } else if (second > 12) {
    month = first; day = second; year = third;
  }
  if (year < 100) year += 2000;
  const [rawHour, minute, secondPart = 0] = normalizeDigits(timeText).split(":").map(Number);
  let hour = rawHour;
  if (meridiem) {
    const marker = String(meridiem).toLowerCase().replace(/\./gu, "");
    const isPm = marker === "pm" || marker === "م";
    const isAm = marker === "am" || marker === "ص";
    if (isPm && hour < 12) hour += 12;
    if (isAm && hour === 12) hour = 0;
  }
  if (!day || !month || year < 2000 || year > 2099 || hour > 23 || minute > 59 || secondPart > 59) return null;
  const value = Date.UTC(year, month - 1, day, hour, minute, secondPart);
  const check = new Date(value);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { timestampMs: value, ambiguousDateOrder: first <= 12 && second <= 12 };
}

function normalizeEgyptianPhone(value) {
  let digits = normalizeDigits(value).replace(/\D/gu, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length === 12) digits = digits.slice(2);
  if (digits.length === 10 && /^1[0125]/u.test(digits)) digits = "0" + digits;
  return /^01[0125]\d{8}$/u.test(digits) ? digits : null;
}

function parseLine(rawLine, index) {
  const line = clean(rawLine);
  if (!line) return { kind: "empty", index };
  if (SYSTEM_MESSAGE_RE.test(line)) return { kind: "system", index };

  const match = line.match(TIMESTAMP_PREFIX);
  if (match) {
    const parsedTimestamp = parseTimestamp(match[1], match[2], match[3]);
    return {
      kind: "message",
      index,
      date: match[1],
      time: match[2] + (match[3] ? " " + match[3] : ""),
      sender: clean(match[4]),
      text: clean(match[5]),
      timestampMs: parsedTimestamp?.timestampMs ?? null,
      timestampInvalid: parsedTimestamp === null,
      timestampAmbiguous: parsedTimestamp?.ambiguousDateOrder === true,
      metadata: true
    };
  }

  const timestampOnly = line.match(SIMPLE_TIMESTAMP_PREFIX);
  if (timestampOnly) {
    const parsedTimestamp = parseTimestamp(timestampOnly[1], timestampOnly[2], timestampOnly[3]);
    return {
      kind: "metadata",
      index,
      date: timestampOnly[1],
      time: timestampOnly[2],
      timestampInvalid: parsedTimestamp === null,
      timestampAmbiguous: parsedTimestamp?.ambiguousDateOrder === true,
      text: clean(timestampOnly[4])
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
  return match ? normalizeEgyptianPhone(match[0]) : null;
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
    conflicts: [],
    metadata: {
      senderIsExportMetadata: sourceSenders.length > 0,
      sourceSenders,
      conversationReviewRequired: sourceSenders.length > 1,
      messageCount: messages.length,
      invalidTimestampCount: messages.filter(message => message.timestampInvalid).length,
      ambiguousTimestampCount: messages.filter(message => message.timestampAmbiguous).length,
      timestamps: messages.filter(message => message.date).map(message => ({
        date: message.date,
        time: message.time
      }))
    }
  };

  const pendingItems = [];
  const phoneCandidates = new Set();
  const fieldCandidates = new Map();
  const addCandidate = (field, value, evidence, lineIndex) => {
    const list = fieldCandidates.get(field) || [];
    if (!list.some(item => item.value === value)) list.push({ value, evidence, lineIndex });
    fieldCandidates.set(field, list);
  };
  let lastUnquantifiedItem = null;
  let lastProductItem = null;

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
          if (phone) phoneCandidates.add(phone);
          else order.unresolved.push({ field: "phone", reason: "label_value_not_valid_egyptian_phone", evidence: text });
        } else {
          addCandidate(field, value, text, message.index);
        }
      } else if (field === "shipping" || field === "discount") {
        const numeric = normalizeDigits(value).match(/^\d+(?:\.\d+)?$/u);
        if (numeric) {
          addCandidate(field, Number(numeric[0]), text, message.index);
        } else {
          order.unresolved.push({ field, reason: "non_numeric_or_ambiguous_value", evidence: text });
        }
      } else if (field === "unitPrice") {
        const numeric = normalizeDigits(value).replace(/[,،]/gu, "").match(/^\d+(?:\.\d+)?$/u);
        if (numeric && lastProductItem) {
          const amount = Number(numeric[0]);
          lastProductItem.priceCandidates = lastProductItem.priceCandidates || [];
          if (!lastProductItem.priceCandidates.includes(amount)) lastProductItem.priceCandidates.push(amount);
          lastProductItem.unitPrice = lastProductItem.priceCandidates.length === 1 ? amount : null;
          lastProductItem.priceEvidence = lastProductItem.priceCandidates.length === 1 ? text : null;
        } else {
          order.unresolved.push({ field: "unitPrice", reason: "price_not_paired_with_a_product_or_is_ambiguous", evidence: text });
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
      lastProductItem = item;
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
      unitPrice: Number.isFinite(item.unitPrice) ? item.unitPrice : null,
      priceEvidence: item.priceEvidence || null,
      priceConflict: (item.priceCandidates || []).length > 1,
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

  for (const field of ["customerName", "governorate", "area", "address", "shipping", "discount"]) {
    const candidates = fieldCandidates.get(field) || [];
    if (candidates.length === 1) {
      const value = candidates[0].value;
      if (["shipping", "discount"].includes(field)) order[field] = value;
      else order.customer[field] = value;
      order.evidence[field] = fieldRecord(value, candidates[0].evidence, candidates[0].lineIndex);
    } else if (candidates.length > 1) {
      if (["shipping", "discount"].includes(field)) order[field] = null;
      else order.customer[field] = null;
      order.evidence[field] = null;
      order.conflicts.push({ field, values: candidates.map(item => item.value), reason: "multiple_explicit_values" });
      order.unresolved.push({ field, reason: "conflicting_explicit_values_require_merchant_choice" });
    }
  }

  for (const item of pendingItems) {
    if ((item.priceCandidates || []).length > 1) {
      order.conflicts.push({ field: "unitPrice", values: item.priceCandidates, reason: "multiple_explicit_prices_for_same_product" });
      order.unresolved.push({ field: "unitPrice", reason: "conflicting_product_prices_require_merchant_choice" });
    }
  }

  if (phoneCandidates.size === 1) {
    order.customer.phone = [...phoneCandidates][0];
    const source = messages.find(message => extractPhone(message.text) === order.customer.phone);
    if (source) order.evidence.phone = fieldRecord(order.customer.phone, source.text, source.index);
  } else if (phoneCandidates.size > 1) {
    order.customer.phone = null;
    order.evidence.phone = null;
    order.conflicts.push({ field: "phone", values: [...phoneCandidates], reason: "multiple_valid_phone_numbers" });
    order.unresolved.push({ field: "phone", reason: "conflicting_phone_numbers_require_merchant_choice" });
  }

  if (order.metadata.invalidTimestampCount > 0) {
    order.unresolved.push({ field: "timestamp", reason: "invalid_export_timestamp_requires_review" });
  }
  if (order.metadata.ambiguousTimestampCount > 0) {
    order.unresolved.push({ field: "timestamp", reason: "ambiguous_export_date_order_requires_review" });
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
  let systemLinesExcluded = 0;
  let gapBoundaries = 0;

  function flush() {
    if (current && current.messages.length) groups.push(current);
    current = null;
  }

  for (const line of parsed) {
    if (line.kind === "empty") continue;
    if (line.kind === "system") {
      systemLinesExcluded += 1;
      ignoredLines += 1;
      continue;
    }
    if (line.kind === "metadata") {
      metadataLines += 1;
      continue;
    }
    if (line.kind === "message") {
      metadataLines += 1;
      if (SYSTEM_MESSAGE_RE.test(line.text)) {
        systemLinesExcluded += 1;
        ignoredLines += 1;
        continue;
      }
      const startsNewOrder = ORDER_START.test(line.text);
      const lastMessage = current?.messages?.slice().reverse().find(message => message.timestampMs);
      const gapStartsNewOrder = Boolean(lastMessage?.timestampMs && line.timestampMs &&
        line.timestampMs - lastMessage.timestampMs > TWELVE_HOURS_MS);
      if (startsNewOrder || gapStartsNewOrder) {
        if (gapStartsNewOrder) gapBoundaries += 1;
        flush();
      }
      if (!current) current = { messages: [] };
      const content = line.text.replace(ORDER_START, "").trim();
      current.messages.push({ ...line, text: content });
      continue;
    }

    if (ORDER_START.test(line.text)) flush();
    if (!current) current = { messages: [] };
    current.messages.push(line);
    if (!line.text) ignoredLines += 1;
  }
  flush();

  // A pasted batch may contain several independent sender conversations in sequence.
  // Split only when every sender appears in exactly one contiguous run AND every run
  // independently contains an explicit customer identity and product. Ordinary
  // two-person chats alternate speakers, so they remain a single conversation.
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
      const text = run.messages.map(message => message.text || "").join("\\n");
      const hasCustomerName = /(?:اسم\\s*(?:العميل|الزبون)?|الاسم)\\s*[:：=-]?\\s*[^\\n]{2,}/iu.test(text);
      const hasCustomerPhone = /(?:رقم\\s*(?:العميل|الهاتف|الموبايل)|رقم)\\s*[:：=-]?\\s*0?1[0125][\\d٠-٩۰-۹\\s-]{8,}/u.test(text);
      const hasProduct = /(?:المنتج|الصنف|اسم المنتج)\\s*[:：=-]\\s*[^\\n]{2,}/iu.test(text);
      return Boolean(run.sender && hasCustomerName && hasCustomerPhone && hasProduct);
    });
    if (allSendersUnique && eachRunIsAnOrder) {
      groups.splice(0, 1, ...runs.map(run => ({ messages: run.messages })));
    }
  }

  const segments = groups.map(group => {
    const senders = [...new Set(group.messages.map(message => message.sender).filter(Boolean))];
    return {
      text: group.messages.map(message => message.text).filter(Boolean).join("\n"),
      senderCount: senders.length,
      messageIndices: group.messages.map(message => message.index)
    };
  });
  const orders = groups.map((group, index) => makeOrder(group.messages, index));
  return {
    schemaVersion: "nexora.whatsapp.draft.v1",
    mode: "draft_only",
    segments,
    orders,
    summary: {
      inputLines: lines.length,
      senderGroups: groups.length,
      draftOrders: orders.length,
      exportHeaderLinesIsolated: metadataLines,
      ignoredLines,
      guessedFields: 0,
      catalogMatches: 0,
      systemLinesExcluded,
      gapBoundaries,
      twelveHourGapMs: TWELVE_HOURS_MS
    }
  };
}
