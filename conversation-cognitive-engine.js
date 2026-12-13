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

  // A follow-up cannot create a partial order if its start event was not extracted.
  const started = new Set(bound.filter(event => event.type === "start_order").map(event => event.orderId));
  return bound.map(event => {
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
  const rebound = bindEventsToConversationMap(events, map);
  return { conversationMap: map, eventsOutput: JSON.stringify({ events: rebound }) };
}
