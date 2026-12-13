// NEXORA Cognitive Conversation Orchestrator
// Context is resolved first; extracted events are rebound to trusted local order IDs.

export const CONVERSATION_MAP_PROMPT = `أنت محلل سياق لمحادثات متجر. افهم تسلسل المحادثة قبل استخراج البيانات.
أخرج JSON فقط:
{
  "messages": [
    { "messageIndex": 0, "intent": "new_order | add_product | correct_quantity | update_order | acknowledge | unrelated | ambiguous", "orderId": "o1", "targetProductIndex": null, "summary": "ملخص قصير" }
  ]
}
القواعد:
- اقرأ كل الرسائل بالترتيب كسياق واحد، ولا تفترض أن كل رسالة طلب جديد.
- new_order فقط عند وجود نية شراء مستقلة واضحة.
- add_product وcorrect_quantity وupdate_order تربط بطلب سابق فقط إذا كان المرجع واضحًا.
- إذا كان الربط غير مؤكد استخدم ambiguous واترك orderId فارغًا.
- الشكر والتأكيد دون تغيير بيانات acknowledge.
- لا تستنتج هوية العميل من اسم مرسل واتساب.
- لا تستخرج أسماء أو أسعار أو كميات أو عناوين في هذه المرحلة.
- أدرج كل messageIndex مرة واحدة من صفر حتى آخر رسالة.
- لا تكتب تفكيرك الداخلي.`;

const VALID_INTENTS = new Set([
  "new_order", "add_product", "correct_quantity", "update_order",
  "acknowledge", "unrelated", "ambiguous"
]);

export function parseModelObject(output) {
  const cleaned = String(output || "")
    .replace(/^\uFEFF/, "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();
  let parsed;
  try { parsed = JSON.parse(cleaned); }
  catch (_) { throw new Error("تعذر قراءة استجابة النموذج بصيغة JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("استجابة النموذج ليست كائن JSON");
  }
  return parsed;
}

export function validateConversationMap(raw, thread) {
  const count = Array.isArray(thread?.messages) ? thread.messages.length : 0;
  const byIndex = new Map();
  for (const item of Array.isArray(raw?.messages) ? raw.messages : []) {
    const index = Number(item?.messageIndex);
    if (!Number.isInteger(index) || index < 0 || index >= count || byIndex.has(index)) continue;
    const intent = VALID_INTENTS.has(item?.intent) ? item.intent : "ambiguous";
    const rawOrderId = typeof item?.orderId === "string" && /^o\d{1,3}$/.test(item.orderId)
      ? item.orderId : "";
    byIndex.set(index, {
      messageIndex: index,
      intent,
      rawOrderId: ["ambiguous", "unrelated", "acknowledge"].includes(intent) ? "" : rawOrderId,
      targetProductIndex: item?.targetProductIndex !== null &&
        item?.targetProductIndex !== undefined &&
        Number.isInteger(Number(item.targetProductIndex)) &&
        Number(item.targetProductIndex) >= 0 ? Number(item.targetProductIndex) : null,
      summary: String(item?.summary || "").slice(0, 180)
    });
  }
  const messages = [];
  for (let index = 0; index < count; index++) {
    messages.push(byIndex.get(index) || {
      messageIndex: index, intent: "ambiguous", rawOrderId: "",
      targetProductIndex: null, summary: "لم تُصنّف الرسالة"
    });
  }

  // Model-provided IDs are labels only. Assign canonical IDs locally.
  const starts = messages.filter(item => item.intent === "new_order" && item.rawOrderId);
  const counts = new Map();
  for (const item of starts) counts.set(item.rawOrderId, (counts.get(item.rawOrderId) || 0) + 1);
  const canonical = new Map();
  let sequence = 1;
  for (const item of starts) {
    if (counts.get(item.rawOrderId) !== 1) {
      item.intent = "ambiguous";
      item.rawOrderId = "";
      item.summary = "معرّف بداية الطلب مكرر";
    } else {
      canonical.set(item.rawOrderId, "o" + sequence++);
    }
  }

  const normalized = messages.map(item => {
    if (["new_order", "add_product", "correct_quantity", "update_order"].includes(item.intent)) {
      const id = canonical.get(item.rawOrderId);
      if (!id) return {
        ...item, intent: "ambiguous", orderId: "",
        summary: item.summary || "مرجع الطلب غير مؤكد"
      };
      return { ...item, orderId: id };
    }
    return { ...item, orderId: "" };
  });
  // Deterministic Arabic follow-up binding: only attach to a single, clearly preceding order.
  for (const item of normalized) {
    if (!["ambiguous", "new_order", "unrelated"].includes(item.intent)) continue;
    const text = String(thread?.messages?.[item.messageIndex]?.text || "");
    const priorOrders = normalized.filter(candidate =>
      candidate.intent === "new_order" && candidate.messageIndex < item.messageIndex
    );
    const uniquePrior = [...new Map(priorOrders.map(candidate => [candidate.orderId, candidate])).values()];
    if (uniquePrior.length !== 1) continue;
    const target = uniquePrior[0].orderId;
    if (/(?:ضيف|اضيف|أضيف|زود|زوّد)(?:\s+كمان)?/.test(text) &&
        /(?:واحد|واحدة|قطعة|\d+).+/.test(text) &&
        !/(?:طلب جديد|طلب تاني مستقل)/.test(text)) {
      item.intent = "add_product";
      item.orderId = target;
      item.summary = "إضافة صنف مرتبطة بالطلب السابق الوحيد";
    } else if (/(?:تصحيح|معلش).*(?:واحد|واحدة|\d+).*(?:مش|بدل)|(?:واحد(?:ة)?\s+بس\s+(?:مش|بدل)|قطعة\s+واحد(?:ة)?\s+بس)/.test(text)) {
      item.intent = "correct_quantity";
      item.orderId = target;
      item.targetProductIndex = 0;
      item.summary = "تصحيح كمية مرتبط بالطلب السابق الوحيد؛ الصنف الأول فقط إذا ثبت أنه الصنف الوحيد";
    } else if (/(?:الإجمالي|المجموع|الشحن|التوصيل|الخصم)/.test(text)) {
      item.intent = "update_order";
      item.orderId = target;
      item.summary = "تحديث حقل مالي مرتبط بالطلب السابق الوحيد";
    }
  }

  const orders = [...new Set(normalized.filter(item => item.intent === "new_order").map(item => item.orderId))]
    .map(orderId => ({
      orderId,
      startMessageIndex: normalized.find(item => item.intent === "new_order" && item.orderId === orderId).messageIndex,
      messageIndexes: normalized.filter(item => item.orderId === orderId).map(item => item.messageIndex)
    }));
  return { messages: normalized, orders };
}

export function bindEventsToConversationMap(events, conversationMap) {
  const mapByIndex = new Map((conversationMap?.messages || []).map(item => [item.messageIndex, item]));
  const bound = [];
  const processed = new Set();
  const compatible = {
    new_order: new Set(["start_order", "set_order_field"]),
    add_product: new Set(["add_product", "set_order_field"]),
    correct_quantity: new Set(["correct_quantity", "set_order_field"]),
    update_order: new Set(["add_product", "update_product", "correct_quantity", "set_order_field"])
  };

  for (const raw of Array.isArray(events) ? events : []) {
    const event = raw && typeof raw === "object" ? raw : {};
    const index = Number(event.messageIndex);
    const mapped = mapByIndex.get(index);
    if (!mapped) {
      bound.push({ type: "unresolved", messageIndex: index, reason: "رسالة الحدث غير موجودة في خريطة السياق" });
      continue;
    }
    processed.add(index);
    if (event.type === "unresolved") {
      bound.push({ ...event, orderId: "" });
      continue;
    }
    if (event.type === "ignore" && ["acknowledge", "unrelated"].includes(mapped.intent)) {
      bound.push({ ...event, orderId: "" });
      continue;
    }
    if (!mapped.orderId || !compatible[mapped.intent]?.has(event.type)) {
      bound.push({
        type: "unresolved",
        messageIndex: index,
        reason: mapped.summary || "نوع الحدث لا يطابق دور الرسالة في سياق المحادثة"
      });
      continue;
    }
    const rebound = { ...event, orderId: mapped.orderId };
    if (mapped.targetProductIndex !== null &&
        ["correct_quantity", "update_product"].includes(rebound.type)) {
      rebound.productIndex = mapped.targetProductIndex;
    }
    bound.push(rebound);
  }

  for (const mapped of conversationMap?.messages || []) {
    if (["new_order", "add_product", "correct_quantity", "update_order"].includes(mapped.intent) &&
        !processed.has(mapped.messageIndex)) {
      bound.push({
        type: "unresolved",
        messageIndex: mapped.messageIndex,
        reason: "خريطة السياق حددت إجراءً لكن استخراج البيانات لم ينتج حدثًا لهذه الرسالة"
      });
    }
  }

  // Drop a model ambiguity only when a deterministic event successfully recovered that exact action.
  const requiredEvent = {
    new_order: "start_order",
    add_product: "add_product",
    correct_quantity: "correct_quantity",
    update_order: "set_order_field"
  };
  const recoveredBound = bound.filter(event => {
    if (event.type !== "unresolved") return true;
    const mapped = mapByIndex.get(Number(event.messageIndex));
    const expected = requiredEvent[mapped?.intent];
    return !expected || !bound.some(other =>
      Number(other.messageIndex) === Number(event.messageIndex) && other.type === expected
    );
  });

  // A follow-up cannot create a partial order if its start event was not extracted.
  const started = new Set(recoveredBound.filter(event => event.type === "start_order").map(event => event.orderId));
  return recoveredBound.map(event => {
    if (event.orderId && !started.has(event.orderId) &&
        !["start_order", "ignore", "unresolved"].includes(event.type)) {
      return {
        type: "unresolved",
        messageIndex: event.messageIndex,
        reason: "تعذر استخراج بداية الطلب؛ تم تعليق الأحداث التابعة له"
      };
    }
    return event;
  });
}

export function formatConversationMap(map) {
  return JSON.stringify(map, null, 2);
}

function normalizeFollowupText(value) {
  return String(value || "").replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/[،,:؛]/g, " ").replace(/\s+/g, " ").trim();
}

function numericToken(value) {
  const normalized = normalizeFollowupText(value);
  const words = { "واحد":1, "واحدة":1, "واحده":1, "قطعة":1, "اتنين":2, "اثنين":2, "تنين":2, "ثلاثة":3, "تلاتة":3 };
  if (Object.prototype.hasOwnProperty.call(words, normalized)) return words[normalized];
  const number = Number(normalized);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

export function augmentEventsWithDeterministicFollowups(events, thread, conversationMap) {
  const result = Array.isArray(events) ? [...events] : [];
  const mapped = new Map((conversationMap?.messages || []).map(item => [item.messageIndex, item]));
  const productCounts = new Map();
  const ordered = [...result].sort((a,b) => Number(a.messageIndex)-Number(b.messageIndex));
  for (const event of ordered) {
    if (event.type === "start_order" && event.product?.name?.value) {
      productCounts.set(event.orderId, (productCounts.get(event.orderId) || 0) + 1);
    } else if (event.type === "add_product" && event.product?.name?.value) {
      productCounts.set(event.orderId, (productCounts.get(event.orderId) || 0) + 1);
    }
  }

  const hasEvent = (index, type, field) => result.some(event =>
    Number(event.messageIndex) === index && event.type === type && (!field || event.field === field)
  );
  for (const message of thread?.messages || []) {
    const index = Number(message.messageIndex);
    const mapItem = mapped.get(index);
    if (!mapItem?.orderId) continue;
    const text = String(message.text || "");
    const normalized = normalizeFollowupText(text);

    // Recover explicit financial facts even if the model omitted their event.
    const fields = [
      ["shipping", /(?:الشحن|التوصيل)\s*(?:هو|=|:)?\s*(\d+(?:\.\d+)?)/],
      ["discount", /(?:الخصم|خصم)\s*(?:هو|=|:)?\s*(\d+(?:\.\d+)?)/],
      ["sourceTotal", /(?:الاجمالي|المجموع)\s*(?:بتاعي|الخاص بي)?\s*(?:هو|=|:)?\s*(\d+(?:\.\d+)?)/]
    ];
    for (const [field, pattern] of fields) {
      if (hasEvent(index, "set_order_field", field)) continue;
      const match = normalized.match(pattern);
      if (!match) continue;
      const amount = Number(match[1]);
      const quote = text.slice(Math.max(0, text.toLowerCase().indexOf(match[0].split(/\s+/)[0])));
      result.push({ type:"set_order_field", orderId:mapItem.orderId, messageIndex:index, field, value:amount, evidence:quote.trim() || text.trim() });
    }

    // Recover a plain, explicitly worded quantity correction only when one target item is known.
    if (mapItem.intent === "correct_quantity") {
      const match = normalized.match(/(?:قطعه\s*)?(واحدة|واحده|واحد|1)\s+بس\s+(?:مش|بدل)\s+(?:اتنين|اثنين|تنين|2)/);
      const priorCount = productCounts.get(mapItem.orderId) || 0;
      if (match && priorCount === 1) {
        // Replace malformed model output with the explicit, deterministic correction.
        for (let i = result.length - 1; i >= 0; i--) {
          if (Number(result[i]?.messageIndex) === index && result[i]?.type === "correct_quantity") {
            result.splice(i, 1);
          }
        }
        const quantity = numericToken(match[1]);
        result.push({ type:"correct_quantity", orderId:mapItem.orderId, messageIndex:index, productIndex:0, value:quantity, evidence:text.trim() });
      }
    }

    // Rebuild an explicitly worded added item from source text, replacing model output
    // for this message so malformed or guessed fields cannot suppress the grounded item.
    if (mapItem.intent === "add_product") {
      const match = normalized.match(/(?:ضيف|اضيف|زود)(?:\\s+كمان)?\\s+(?:(?:قطعه)\\s+)?(واحدة|واحده|واحد|1|اتنين|اثنين|تنين|2|ثلاثه|ثلاثة|3)\\s+(.+?)(?=\\s+(?:لون|اللون|مقاس|المقاس|على نفس|في نفس|بسعر|السعر)|$)/);
      if (match) {
        const quantity = numericToken(match[1]);
        const name = match[2].trim();
        const variantParts = [];
        const color = normalized.match(/(?:اللون|لون)\\s+([^ ]+)/);
        const size = normalized.match(/(?:المقاس|مقاس)\\s+([^ ]+)/);
        if (color) variantParts.push("لون " + color[1]);
        if (size) variantParts.push("مقاس " + size[1]);
        for (let i = result.length - 1; i >= 0; i--) {
          if (Number(result[i]?.messageIndex) === index && result[i]?.type === "add_product") result.splice(i, 1);
        }
        const nameEvidence = text.includes(name) ? name : text.trim();
        result.push({
          type:"add_product", orderId:mapItem.orderId, messageIndex:index,
          product:{
            name:{value:name,evidence:nameEvidence},
            quantity:{value:quantity,evidence:text.trim()},
            unitPrice:{value:null,evidence:""},
            variant:{value:variantParts.join(" ") || "",evidence:variantParts.length ? text.trim() : ""}
          }
        });
        productCounts.set(mapItem.orderId, (productCounts.get(mapItem.orderId) || 0) + 1);
      }
    }
  }

  // Discard an unresolved placeholder only when the exact expected action was recovered.
  const requiredEvent = { add_product:"add_product", correct_quantity:"correct_quantity", update_order:"set_order_field", new_order:"start_order" };
  return result.filter(event => {
    if (event.type !== "unresolved") return true;
    const mappedItem = mapped.get(Number(event.messageIndex));
    const expected = requiredEvent[mappedItem?.intent];
    return !expected || !result.some(other =>
      Number(other.messageIndex) === Number(event.messageIndex) && other.type === expected
    );
  });
}

export async function analyzeConversationThread({ runModel, thread, extractionPrompt, formatThread }) {
  if (typeof runModel !== "function") throw new Error("نموذج الذكاء غير متاح");
  const serialized = formatThread(thread);
  const mapOutput = await runModel([
    { role: "system", content: CONVERSATION_MAP_PROMPT },
    { role: "user", content: "افهم تسلسل الرسائل وصنّف دور كل رسالة:\n\n" + serialized }
  ], { temperature: 0.05, max_tokens: 1800 });
  const map = validateConversationMap(parseModelObject(mapOutput), thread);

  const extractionOutput = await runModel([
    { role: "system", content: extractionPrompt },
    { role: "user", content:
      "استخرج الأحداث والحقائق بدليل حرفي. خريطة السياق مرجع للربط فقط، ولا تخمّن أي قيمة. عند التعارض استخدم unresolved.\n\n" +
      "خريطة السياق:\n" + formatConversationMap(map) + "\n\nالمحادثة الأصلية:\n" + serialized
    }
  ], { temperature: 0.05, max_tokens: 4000 });

  const cleaned = String(extractionOutput || "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();
  let parsed;
  try { parsed = JSON.parse(cleaned); }
  catch (_) { throw new Error("تعذر قراءة أحداث استخراج بيانات الطلب بصيغة JSON"); }
  const events = Array.isArray(parsed) ? parsed : parsed?.events;
  if (!Array.isArray(events)) throw new Error("استجابة استخراج البيانات لا تحتوي على قائمة أحداث");
  const augmented = augmentEventsWithDeterministicFollowups(events, thread, map);
  const rebound = bindEventsToConversationMap(augmented, map);
  return { conversationMap: map, eventsOutput: JSON.stringify({ events: rebound }) };
}
