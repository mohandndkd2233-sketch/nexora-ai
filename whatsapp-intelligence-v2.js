// NEXORA WhatsApp Intelligence v2 — isolated extraction pipeline.
// This module is intentionally not wired into the live Worker until its tests pass.

const DIGITS = { "٠":"0","١":"1","٢":"2","٣":"3","٤":"4","٥":"5","٦":"6","٧":"7","٨":"8","٩":"9","۰":"0","۱":"1","۲":"2","۳":"3","۴":"4","۵":"5","۶":"6","۷":"7","۸":"8","۹":"9" };

export function normalizeDigits(value) {
  return String(value ?? "").replace(/[٠-٩۰-۹]/g, digit => DIGITS[digit] || digit);
}

export function normalizeArabic(value) {
  return normalizeDigits(String(value ?? ""))
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670ـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("ar");
}

function parseWhatsAppHeader(line) {
  const openBracket = line.indexOf("[");
  const closeBracket = line.indexOf("]", openBracket + 1);
  if (openBracket < 0 || closeBracket < 0) return null;
  const timestamp = line.slice(openBracket + 1, closeBracket).trim();
  const hasDateSeparator = timestamp.includes("/") || timestamp.includes("-") || timestamp.includes(".");
  const hasTimeSeparator = timestamp.includes(":");
  const hasDigit = [...timestamp].some(char => char >= "0" && char <= "9");
  if (!hasDateSeparator || !hasTimeSeparator || !hasDigit) return null;
  let rest = line.slice(closeBracket + 1).trim();
  if (rest.startsWith("-") || rest.startsWith("–") || rest.startsWith("—")) rest = rest.slice(1).trim();
  const colon = rest.indexOf(":");
  if (colon <= 0) return null;
  const sender = rest.slice(0, colon).trim();
  if (!sender || sender.length > 120) return null;
  return { sender, body: rest.slice(colon + 1).trim() };
}

export function splitWhatsAppConversation(input) {
  const text = normalizeDigits(String(input ?? ""))
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const bySender = new Map();
  const senderOrder = [];
  const preamble = [];
  const meta = {
    hasWhatsAppHeaders: false,
    messageHeadersCount: 0,
    timestampHeadersCount: 0,
    uniqueSenderCount: 0,
    senderPhoneHeadersCount: 0,
    ignoredNonOrderMessagesCount: 0
  };
  let current = null;
  let foundHeader = false;

  for (const line of lines) {
    const match = parseWhatsAppHeader(line);
    if (match) {
      foundHeader = true;
      meta.messageHeadersCount++;
      meta.timestampHeadersCount++;
      const sender = String(match.sender || "").trim();
      const body = String(match.body || "").trim();
      const key = normalizeArabic(sender);
      if (/\d{10,}/.test(sender.replace(/\D/g, ""))) meta.senderPhoneHeadersCount++;
      if (!bySender.has(key)) {
        const thread = { threadId: "thread-" + (senderOrder.length + 1), senderLabel: sender, messages: [] };
        bySender.set(key, thread);
        senderOrder.push(thread);
      }
      current = bySender.get(key);
      current.messages.push(body);
    } else if (!foundHeader) {
      if (line.trim()) preamble.push(line.trim());
    } else if (current && line.trim()) {
      current.messages[current.messages.length - 1] += "\n" + line.trim();
    }
  }

  meta.hasWhatsAppHeaders = foundHeader;
  meta.uniqueSenderCount = senderOrder.length;
  const threads = foundHeader
    ? senderOrder.map(thread => ({
        threadId: thread.threadId,
        senderLabel: thread.senderLabel,
        messages: thread.messages.map((body, index) => ({ messageIndex: index, text: body }))
      }))
    : [{ threadId: "thread-1", senderLabel: "", messages: [{ messageIndex: 0, text: text.trim() }] }];

  return { threads, metadata: meta, preamble };
}

export const EVENT_EXTRACTION_PROMPT = `أنت محلل محادثات طلبات لمتجر مصري. حلّل سجل المرسل كاملًا بالترتيب، ولا تُخرج طلبات نهائية مباشرة. أخرج سجل أحداث مرتبًا زمنيًا بصيغة JSON فقط:
{
  "events": [
    {
      "type": "اختر قيمة واحدة فقط: start_order أو add_product أو update_product أو correct_quantity أو set_order_field أو ignore أو unresolved",
      "orderId": "o1",
      "messageIndex": 0,
      "productIndex": 0,
      "field": "customerName | phone | governorate | address | shipping | discount | sourceTotal",
      "value": null,
      "evidence": "اقتباس حرفي قصير من نص الرسالة",
      "product": {
        "name": {"value": null, "evidence": ""},
        "quantity": {"value": null, "evidence": ""},
        "unitPrice": {"value": null, "evidence": ""},
        "variant": {"value": "", "evidence": ""}
      },
      "customer": {
        "customerName": {"value": "", "evidence": ""},
        "phone": {"value": "", "evidence": ""},
        "governorate": {"value": "", "evidence": ""},
        "address": {"value": "", "evidence": ""}
      },
      "reason": ""
    }
  ]
}
قواعد لا تقبل الاستثناء:
1) كل رسالة داخل سجل زمني مرقّم؛ اربط كل حدث برسالة المصدر الصحيحة.
2) ابدأ orderId جديدًا فقط عند وجود طلب شراء مستقل واضح. لا تنشئ طلبًا من تحية أو شكر أو تأكيد.
3) "زودلي" أو "ضيف" مع إشارة واضحة لنفس الطلب = add_product على orderId السابق، لا طلب جديد.
4) "معلش واحد بس مش 2" = correct_quantity على الصنف المقصود في الطلب السابق، ولا تنشئ طلبًا.
5) "تمام" و"متشكر" دون تغيير بيانات = ignore.
6) اربط الإجمالي اللاحق بالطلب السابق فقط عند وضوح المرجع، واحفظه sourceTotal؛ لا تستنتج سعرًا أو شحنًا أو خصمًا من الفرق.
7) لا تستنتج اسم العميل من اسم مرسل واتساب. اسم المرسل مجرد معرّف سياق.
8) لا تخترع منتجًا أو كمية أو سعرًا أو هاتفًا أو عنوانًا. المجهول null أو نص فارغ.
9) لا تنقل سعر صنف إلى صنف آخر. كل سعر يجب أن يكون له دليل من رسالة هذا الصنف.
10) اللون والمقاس داخل variant فقط، وليس اسم المنتج.
11) الشحن والخصم null ما لم يذكرهما العميل صراحة. لا تعتبر عدم الذكر صفرًا.
12) كل قيمة غير فارغة يجب أن يكون معها evidence مقتبس حرفيًا من رسالة المصدر.
13) إذا لم تستطع تحديد الطلب المقصود لتصحيح أو إضافة، استخدم unresolved ولا تخمّن.
14) لا تعتبر رسالة جديدة من المرسل نفسه طلبًا جديدًا تلقائيًا؛ افهم تسلسل الحوار.
15) لا تدمج طلبين مستقلين حتى لو كانا من نفس المرسل.
16) messageIndex يبدأ من صفر ويشير إلى رقم الرسالة نفسه في مصفوفة messages.
17) إذا بدأت رسالة طلبًا به أكثر من صنف، استخدم start_order للصنف الأول ثم add_product لبقية الأصناف مع نفس orderId ونفس messageIndex.
18) لا تضع اسم العميل إلا إذا ورد صراحة في نص الرسائل، ولا تعتبر senderContextLabel دليلًا على اسم العميل.
19) إذا ذُكر "الشحن مجاني" أو "بدون شحن" أو "بدون خصم"، يجوز تسجيل القيمة صفرًا مع اقتباس العبارة نفسها. لا تستنتج الصفر من الصمت.
20) قبل إخراج JSON، راجع كل رسالة داخليًا: هل أنشأت طلبًا؟ هل أضافت صنفًا؟ هل صححت قيمة؟ هل هي مجرد شكر؟ تأكد من عدم تكرار الطلب ومن عدم إسقاط تصحيح لاحق.
أمثلة تفسيرية:
- الرسالة 0: "عايز 2 اختبار، الواحد 100"
- الرسالة 1: "وكمان زود واحد اختبار أزرق XL وخليه في نفس الطلب"
  النتيجة: start_order للطلب o1 ثم add_product للطلب o1. سعر الصنف المضاف null ما لم يذكر.
- الرسالة 2: "معلش واحد بس مش 2"
  النتيجة: correct_quantity للمنتج المقصود في o1، والكمية 1، وليس start_order.
- الرسالة 3: "تمام متشكر"
  النتيجة: ignore.
- الرسالة 4: "الإجمالي 340"
  النتيجة: set_order_field بقيمة sourceTotal=340 فقط إذا كان مرجع الطلب واضحًا.
أعد JSON فقط بلا Markdown أو شرح.`;

export function parseEventResponse(output) {
  const cleaned = String(output || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    throw new Error("تعذر قراءة سجل الأحداث بصيغة JSON سليمة");
  }
  const events = Array.isArray(parsed) ? parsed : parsed?.events;
  if (!Array.isArray(events)) throw new Error("استجابة النموذج لا تحتوي على قائمة أحداث");
  if (events.length > 200) throw new Error("عدد الأحداث المستخرج أكبر من الحد المسموح");
  return events;
}

export function formatThreadForPrompt(thread) {
  return JSON.stringify({
    senderContextLabel: String(thread?.senderLabel || ""),
    messages: (Array.isArray(thread?.messages) ? thread.messages : []).map(item => ({
      messageIndex: Number(item.messageIndex),
      text: String(item.text || "")
    }))
  }, null, 2);
}

function asNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(normalizeDigits(value));
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function evidenceExists(message, evidence) {
  return typeof evidence === "string" && evidence.trim().length > 0 &&
    String(message || "").includes(evidence.trim());
}

function valueSupported(value, evidence) {
  if (value === null || value === undefined || value === "") return true;
  const v = normalizeArabic(value);
  const e = normalizeArabic(evidence);
  if (!v || !e) return false;
  if (e.includes(v)) return true;
  const articleVariants = [v];
  if (v.startsWith("ال") && v.length > 3) articleVariants.push(v.slice(2));
  else if (v.length > 3) articleVariants.push("ال" + v);
  if (articleVariants.some(candidate => e.includes(candidate))) return true;
  const valueTokens = v.split(" ").filter(Boolean);
  if (valueTokens.length > 1 && valueTokens.every(token => e.includes(token))) return true;
  const quantityWords = { "واحد":"1", "واحدة":"1", "اتنين":"2", "اثنين":"2", "ثلاثة":"3", "تلاتة":"3" };
  if (quantityWords[v]) return e.includes(v);
  const reverseQuantityWords = {
    "0": ["صفر", "مجاني", "بلاش", "بدون شحن", "بدون خصم", "لا يوجد خصم", "من غير خصم", "مفيش شحن", "مفيش خصم", "free"],
    "1": ["واحد", "واحدة"],
    "2": ["اتنين", "اثنين"],
    "3": ["ثلاثة", "تلاتة"]
  };
  return reverseQuantityWords[v] ? reverseQuantityWords[v].some(word => e.includes(word)) : false;
}

function fieldValue(object, key) {
  const item = object && object[key];
  if (!item || typeof item !== "object") return { value: null, evidence: "" };
  return { value: item.value ?? null, evidence: String(item.evidence || "") };
}

export function validateEvents(events, thread) {
  const messages = thread.messages || [];
  const valid = [];
  const rejected = [];
  for (const raw of Array.isArray(events) ? events : []) {
    const event = raw && typeof raw === "object" ? raw : {};
    const index = Number(event.messageIndex);
    const message = Number.isInteger(index) && index >= 0 && index < messages.length
      ? messages[index].text
      : null;
    if (message === null) {
      rejected.push({ reason: "invalid_message_index", event });
      continue;
    }
    if (!["start_order","add_product","update_product","correct_quantity","set_order_field","ignore","unresolved"].includes(event.type)) {
      rejected.push({ reason: "invalid_event_type", event });
      continue;
    }
    if (event.type !== "ignore" && event.type !== "unresolved" && !String(event.orderId || "").trim()) {
      rejected.push({ reason: "missing_order_reference", event });
      continue;
    }
    let ok = true;
    if (event.type === "start_order") {
      const customer = event.customer || {};
      for (const key of ["customerName","phone","governorate","address"]) {
        const field = fieldValue(customer, key);
        if (field.value !== null && field.value !== "" &&
            (!evidenceExists(message, field.evidence) || !valueSupported(field.value, field.evidence))) ok = false;
      }
    }
    if (event.type === "start_order" || event.type === "add_product" || event.type === "update_product") {
      const p = event.product || {};
      for (const key of ["name","quantity","unitPrice","variant"]) {
        const field = fieldValue(p, key);
        if (field.value !== null && field.value !== "" &&
            (!evidenceExists(message, field.evidence) || !valueSupported(field.value, field.evidence))) ok = false;
      }
    }
    if (event.type === "correct_quantity") {
      if (!evidenceExists(message, event.evidence) || !valueSupported(event.value, event.evidence)) ok = false;
    }
    if (event.type === "set_order_field") {
      if (!["customerName","phone","governorate","address","shipping","discount","sourceTotal"].includes(event.field)) ok = false;
      if (!evidenceExists(message, event.evidence) || !valueSupported(event.value, event.evidence)) ok = false;
    }
    if (ok) valid.push({ ...event, messageIndex: index });
    else rejected.push({ reason: "evidence_not_grounded", event });
  }
  return { valid, rejected };
}

export function reduceThreadEvents(events, thread) {
  const orders = new Map();
  const reviewItems = [];
  const rejected = [];
  const validated = validateEvents(events, thread);
  rejected.push(...validated.rejected);

  // Models can occasionally emit the same purchase twice with different orderIds.
  // Suppress only exact semantic duplicates originating from the same source message;
  // distinct products, quantities, customer fields, or messages remain separate.
  const seenStartOrders = new Map();
  const deduplicatedEvents = validated.valid.filter(event => {
    if (event.type !== "start_order") return true;
    // Ignore evidence wording and model-generated order IDs: only compare the
    // normalized purchase meaning from the same source message.
    const semanticField = (object, key) => {
      const value = fieldValue(object, key).value;
      if (value === null || value === undefined || value === "") return "";
      if (["quantity", "unitPrice"].includes(key)) return asNumber(value);
      return normalizeArabic(value);
    };
    const customer = event.customer || {};
    const product = event.product || {};
    const fingerprint = JSON.stringify({
      messageIndex: event.messageIndex,
      customer: ["customerName", "phone", "governorate", "address"]
        .map(key => semanticField(customer, key)),
      product: ["name", "quantity", "unitPrice", "variant"]
        .map(key => semanticField(product, key))
    });
    if (seenStartOrders.has(fingerprint)) {
      reviewItems.push({
        messageIndex: event.messageIndex,
        reason: "تم رصد بداية طلب مطابقة تمامًا لطلب آخر في رسالة المصدر نفسها؛ استُبعد التكرار الآلي للمراجعة."
      });
      return false;
    }
    seenStartOrders.set(fingerprint, event.orderId);
    return true;
  });

  const orderedEvents = deduplicatedEvents
    .map((event, index) => ({ event, index }))
    .sort((a, b) =>
      a.event.messageIndex - b.event.messageIndex ||
      (a.event.type === "start_order" ? 0 : 1) - (b.event.type === "start_order" ? 0 : 1) ||
      a.index - b.index
    )
    .map(item => item.event);
  for (const event of orderedEvents) {
    if (event.type === "ignore") continue;
    if (event.type === "unresolved") {
      reviewItems.push({ messageIndex: event.messageIndex, reason: event.reason || "تعذر ربط الرسالة بطلب محدد" });
      continue;
    }
    if (event.type === "start_order") {
      if (orders.has(event.orderId)) {
        reviewItems.push({ messageIndex: event.messageIndex, reason: "معرّف طلب مكرر في سجل الأحداث" });
        continue;
      }
      const customer = {};
      const sourceEvidence = [];
      for (const key of ["customerName","phone","governorate","address"]) {
        const item = fieldValue(event.customer, key);
        customer[key] = item.value ?? "";
        if (item.value !== null && item.value !== "") {
          sourceEvidence.push({ field: key, value: item.value, quote: item.evidence, messageIndex: event.messageIndex });
        }
      }
      const phone = String(customer.phone || "").replace(/\D/g, "");
      orders.set(event.orderId, {
        sourceOrderId: event.orderId,
        customerName: customer.customerName,
        phones: phone ? [phone] : [],
        governorate: customer.governorate,
        address: customer.address,
        products: [],
        shipping: null,
        discount: null,
        sourceTotal: null,
        sourceTotalProvided: false,
        sourceEvidence,
        note: "",
        warnings: []
      });
      if (event.product && fieldValue(event.product,"name").value) {
        orders.get(event.orderId).products.push(reduceProduct(event.product, event.messageIndex));
      }
      continue;
    }
    const order = orders.get(event.orderId);
    if (!order) {
      reviewItems.push({ messageIndex: event.messageIndex, reason: "الحدث يشير إلى طلب غير موجود: " + event.orderId });
      continue;
    }
    if (event.type === "add_product" || event.type === "update_product") {
      const product = reduceProduct(event.product || {}, event.messageIndex);
      if (!product.name) {
        reviewItems.push({ messageIndex: event.messageIndex, reason: "إضافة صنف دون اسم مؤكد" });
        continue;
      }
      if (event.type === "add_product") order.products.push(product);
      else {
        const idx = Number(event.productIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= order.products.length) {
          reviewItems.push({ messageIndex: event.messageIndex, reason: "تعديل صنف دون مرجع صالح" });
        } else order.products[idx] = { ...order.products[idx], ...product, evidence: { ...(order.products[idx].evidence || {}), ...(product.evidence || {}) } };
      }
      continue;
    }
    if (event.type === "correct_quantity") {
      const idx = Number(event.productIndex);
      const quantity = asNumber(event.value);
      if (!Number.isInteger(idx) || idx < 0 || idx >= order.products.length || !Number.isInteger(quantity) || quantity < 1) {
        reviewItems.push({ messageIndex: event.messageIndex, reason: "تصحيح كمية دون تحديد صنف وكمية صالحين" });
      } else {
        order.products[idx].quantity = quantity;
        order.products[idx].evidence = {
          ...(order.products[idx].evidence || {}),
          quantity: { value: quantity, quote: event.evidence, messageIndex: event.messageIndex }
        };
      }
      continue;
    }
    if (event.type === "set_order_field") {
      const value = event.field === "shipping" || event.field === "discount" || event.field === "sourceTotal"
        ? asNumber(event.value)
        : event.value;
      if (["shipping","discount","sourceTotal"].includes(event.field) && value === null) {
        reviewItems.push({ messageIndex: event.messageIndex, reason: "قيمة مالية غير صالحة" });
      } else {
        if (event.field === "phone") {
          const phone = String(value || "").replace(/\D/g, "");
          if (phone) order.phones = [...new Set([...(order.phones || []), phone])];
        } else {
          order[event.field] = value;
        }
        if (event.field === "sourceTotal") order.sourceTotalProvided = true;
        order.sourceEvidence = order.sourceEvidence || [];
        order.sourceEvidence.push({ field: event.field, value, quote: event.evidence, messageIndex: event.messageIndex });
      }
    }
  }

  return { orders: [...orders.values()], reviewItems, rejectedEvents: rejected };
}

function reduceProduct(product, messageIndex) {
  const evidence = {};
  const values = {};
  for (const key of ["name","quantity","unitPrice","variant"]) {
    const field = fieldValue(product, key);
    values[key] = field.value;
    if (field.value !== null && field.value !== "") {
      evidence[key] = { value: field.value, quote: field.evidence, messageIndex };
    }
  }
  const name = values.name;
  const quantity = asNumber(values.quantity);
  const unitPrice = asNumber(values.unitPrice);
  const variant = values.variant;
  return {
    name: name ? String(name).trim() : "",
    quantity,
    unitPrice,
    variant: variant ? String(variant).trim() : "",
    evidence
  };
}

export function validateFinalOrder(order) {
  const missing = [];
  if (!String(order.customerName || "").trim()) missing.push("customerName");
  if (!Array.isArray(order.phones) || !order.phones.length) missing.push("phones");
  if (!String(order.governorate || "").trim()) missing.push("governorate");
  if (!String(order.address || "").trim()) missing.push("address");
  if (!Array.isArray(order.products) || !order.products.length) missing.push("products");
  (order.products || []).forEach((product, index) => {
    if (!product.name) missing.push("products[" + index + "].name");
    if (!Number.isInteger(product.quantity) || product.quantity < 1) missing.push("products[" + index + "].quantity");
    if (product.unitPrice === null) missing.push("products[" + index + "].unitPrice");
  });
  if (order.shipping === null) missing.push("shipping");
  if (order.discount === null) missing.push("discount");
  const canCalculate = (order.products || []).length > 0 &&
    order.products.every(p => Number.isInteger(p.quantity) && p.quantity > 0 && p.unitPrice !== null) &&
    order.shipping !== null && order.discount !== null;
  const calculatedTotal = canCalculate
    ? Number((order.products.reduce((sum,p) => sum + p.quantity * p.unitPrice, 0) + order.shipping - order.discount).toFixed(2))
    : null;
  const totalMismatch = calculatedTotal !== null && order.sourceTotal !== null &&
    Math.abs(calculatedTotal - order.sourceTotal) > 0.01;
  return { missingFields: [...new Set(missing)], calculatedTotal, totalMismatch };
}


// Final safety net: collapse identical reconstructed purchases from the same
// source group and source message, even if model events used different order IDs
// or slightly different evidence wording.
export function deduplicateOrdersBySource(orders) {
  const seen = new Set();
  const kept = [];
  const reviewItems = [];
  for (const order of Array.isArray(orders) ? orders : []) {
    const productEvidence = (order.products || []).map(p => p.evidence?.name?.messageIndex);
    const sourceIndex = order.sourceEvidence?.[0]?.messageIndex ??
      productEvidence.find(Number.isInteger) ?? 0;
    const norm = value => normalizeArabic(value ?? "");
    const fingerprint = JSON.stringify({
      group: order.sourceGroupId || "",
      sourceIndex,
      customerName: norm(order.customerName),
      phones: (order.phones || []).map(norm).sort(),
      governorate: norm(order.governorate),
      address: norm(order.address),
      products: (order.products || []).map(p => ({
        name: norm(p.name), quantity: asNumber(p.quantity),
        unitPrice: asNumber(p.unitPrice), variant: norm(p.variant)
      })).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      shipping: asNumber(order.shipping),
      discount: asNumber(order.discount)
    });
    if (seen.has(fingerprint)) {
      reviewItems.push({
        groupId: order.sourceGroupId || "",
        messageIndex: sourceIndex,
        reason: "تم اكتشاف طلبين متطابقين في رسالة المصدر نفسها بعد إعادة بناء الطلب؛ استُبعد التكرار الآلي ويحتاج الأمر مراجعة."
      });
      continue;
    }
    seen.add(fingerprint);
    kept.push(order);
  }
  return { orders: kept, reviewItems };
}
