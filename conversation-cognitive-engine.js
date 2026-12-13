// NEXORA Cognitive Conversation Orchestrator
// Separates contextual understanding from evidence-bound field extraction.

export const CONVERSATION_MAP_PROMPT = `أنت محلل سياق لمحادثات متجر. مهمتك فهم تسلسل المحادثة قبل استخراج أي بيانات.
أخرج JSON فقط بالشكل:
{
  "messages": [
    {
      "messageIndex": 0,
      "intent": "new_order | add_product | correct_quantity | update_order | acknowledge | unrelated | ambiguous",
      "orderId": "o1",
      "targetProductIndex": null,
      "summary": "وصف قصير للفعل الظاهر في الرسالة"
    }
  ],
  "orders": [
    { "orderId": "o1", "startMessageIndex": 0, "messageIndexes": [0, 2] }
  ]
}
قواعد:
- اقرأ كل الرسائل بالترتيب كسياق واحد، ولا تفترض أن كل رسالة طلب جديد.
- ابدأ معرفًا جديدًا o1 ثم o2 فقط عندما توجد نية شراء مستقلة واضحة.
- الإضافة أو التصحيح أو الإجمالي اللاحق يرتبط بالطلب السابق فقط إذا كان المرجع واضحًا.
- لا تربط رسالة بطلب إذا كان هناك أكثر من احتمال؛ استخدم ambiguous و orderId فارغًا.
- الشكر والتأكيد دون تغيير بيانات acknowledge.
- لا تستنتج هوية العميل أو بياناته من اسم مرسل واتساب؛ هو مجرد سياق للمحادثة.
- لا تستخرج أسعارًا أو كميات أو أسماء منتجات هنا؛ هذه المرحلة لتحديد بنية الحوار فقط.
- يجب أن يظهر كل messageIndex مرة واحدة، من صفر وحتى آخر رسالة.
- لا تكتب تفكيرك الداخلي. اكتب ملخصًا قصيرًا قابلًا للمراجعة فقط.`;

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
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    throw new Error("تعذر قراءة خريطة سياق المحادثة بصيغة JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("خريطة سياق المحادثة ليست كائن JSON");
  }
  return parsed;
}

export function validateConversationMap(raw, thread) {
  const messageCount = Array.isArray(thread?.messages) ? thread.messages.length : 0;
  const source = Array.isArray(raw?.messages) ? raw.messages : [];
  const messages = [];
  const seen = new Set();
  for (const item of source) {
    const index = Number(item?.messageIndex);
    if (!Number.isInteger(index) || index < 0 || index >= messageCount || seen.has(index)) continue;
    const intent = VALID_INTENTS.has(item?.intent) ? item.intent : "ambiguous";
    const orderId = typeof item?.orderId === "string" && /^o\d{1,3}$/.test(item.orderId)
      ? item.orderId : "";
    messages.push({
      messageIndex: index,
      intent,
      orderId: intent === "ambiguous" || intent === "unrelated" || intent === "acknowledge" ? "" : orderId,
      targetProductIndex: item?.targetProductIndex !== null && item?.targetProductIndex !== undefined &&
        Number.isInteger(Number(item.targetProductIndex)) ? Number(item.targetProductIndex) : null,
      summary: String(item?.summary || "").slice(0, 180)
    });
    seen.add(index);
  }
  for (let index = 0; index < messageCount; index++) {
    if (!seen.has(index)) messages.push({
      messageIndex: index, intent: "ambiguous", orderId: "",
      targetProductIndex: null, summary: "لم تُصنّف هذه الرسالة في خريطة السياق"
    });
  }
  messages.sort((a, b) => a.messageIndex - b.messageIndex);
  // Re-number orders locally in chronological order. The model's IDs are labels,
  // never trusted identifiers. Follow-ups are rebound to these canonical IDs.
  const starts = safeMessages.filter(item => item.intent === "new_order" && item.orderId);
  const rawCounts = new Map();
  for (const item of starts) rawCounts.set(item.orderId, (rawCounts.get(item.orderId) || 0) + 1);
  const canonicalByRaw = new Map();
  let nextOrder = 1;
  for (const item of starts) {
    if (rawCounts.get(item.orderId) !== 1) {
      item.intent = "ambiguous";
      item.orderId = "";
      item.summary = "معرّف الطلب مكرر؛ تعذر تحديد بداية مستقلة";
      continue;
    }
    canonicalByRaw.set(item.orderId, "o" + nextOrder++);
  }
  const safeCanonicalMessages = safeMessages.map(item => {
    if (item.intent === "new_order") {
      const canonical = canonicalByRaw.get(item.orderId);
      return canonical ? { ...item, orderId: canonical } : {
        ...item, intent: "ambiguous", orderId: "", summary: "بداية الطلب بلا معرّف موثوق"
      };
    }
    if (["add_product", "correct_quantity", "update_order"].includes(item.intent)) {
      const canonical = canonicalByRaw.get(item.orderId);
      return canonical ? { ...item, orderId: canonical } : {
        ...item, intent: "ambiguous", orderId: "", summary: "مرجع الطلب غير مؤكد"
      };
    }
    return { ...item, orderId: "" };
  });
  const orders = [...new Set(safeCanonicalMessages
    .filter(item => item.intent === "new_order")
    .map(item => item.orderId))].map(orderId => ({
      orderId,
      startMessageIndex: safeCanonicalMessages.find(item => item.intent === "new_order" && item.orderId === orderId)?.messageIndex ?? -1,
      messageIndexes: safeCanonicalMessages.filter(item => item.orderId === orderId).map(item => item.messageIndex)
    }));
  return { messages: safeCanonicalMessages, orders };
}

export function bindEventsToConversationMap(events, conversationMap) {
  const mapByIndex = new Map((conversationMap?.messages || []).map(item => [item.messageIndex, item]));
  const source = Array.isArray(events) ? events : [];
  const bound = [];
  const seenActions = new Set();
  const compatibility = {
    new_order: new Set(["start_order", "set_order_field"]),
    add_product: new Set(["add_product", "set_order_field"]),
    correct_quantity: new Set(["correct_quantity", "set_order_field"]),
    update_order: new Set(["add_product", "update_product", "correct_quantity", "set_order_field"])
  };
  for (const event of source) {
    const mapped = mapByIndex.get(Number(event?.messageIndex));
    if (!mapped) {
      bound.push({ type: "unresolved", messageIndex: Number(event?.messageIndex), reason: "رسالة الحدث غير موجودة في خريطة السياق" });
      continue;
    }
    if (event.type === "ignore" && ["acknowledge", "unrelated"].includes(mapped.intent)) {
      bound.push({ ...event, orderId: "" });
      continue;
    }
    if (event.type === "unresolved") {
      bound.push({ ...event, orderId: "" });
      continue;
    }
    if (!mapped.orderId || !compatibility[mapped.intent]?.has(event.type)) {
      bound.push({
        type: "unresolved",
        messageIndex: mapped.messageIndex,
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
    if ((mapped.intent === "new_order" && event.type === "start_order") ||
        (mapped.intent !== "new_order" && event.type !== "set_order_field")) {
      seenActions.add(mapped.messageIndex);
    }
  }
  for (const mapped of conversationMap?.messages || []) {
    if (["new_order", "add_product", "correct_quantity", "update_order"].includes(mapped.intent) &&
        !seenActions.has(mapped.messageIndex)) {
      bound.push({
        type: "unresolved",
        messageIndex: mapped.messageIndex,
        reason: "خريطة السياق حددت إجراءً لكن مرحلة استخراج البيانات لم تنتج حدثًا مطابقًا"
      });
    }
  }
  // If a start event is missing, do not let later events silently build a partial order.
  const started = new Set(bound.filter(event => event.type === "start_order").map(event => event.orderId));
  for (let i = 0; i < bound.length; i++) {
    const event = bound[i];
    if (event.orderId && !started.has(event.orderId) && event.type !== "start_order" &&
        event.type !== "ignore" && event.type !== "unresolved") {
      bound[i] = {
        type: "unresolved",
        messageIndex: event.messageIndex,
        reason: "تعذر استخراج بداية الطلب؛ تم تعليق الأحداث التابعة له"
      };
    }
  }
  return bound;
}


}

export function formatConversationMap(map) {
  return JSON.stringify(map, null, 2);
}

export async function analyzeConversationThread({ runModel, thread, extractionPrompt, formatThread }) {
  if (typeof runModel !== "function") throw new Error("نموذج الذكاء غير متاح");
  const serializedThread = formatThread(thread);
  const mapOutput = await runModel([
    { role: "system", content: CONVERSATION_MAP_PROMPT },
    { role: "user", content: "افهم تسلسل المحادثة وصنّف دور كل رسالة دون استخراج بيانات الطلب:\n\n" + serializedThread }
  ], { temperature: 0.05, max_tokens: 1800 });
  const conversationMap = validateConversationMap(parseModelObject(mapOutput), thread);
  const extractionOutput = await runModel([
    { role: "system", content: extractionPrompt },
    {
      role: "user",
      content: "هذه خريطة السياق التي تحدد علاقة الرسائل بالطلبات. اعتبرها مرجعًا تنظيميًا، لكن لا تقبل أي قيمة إلا بدليل حرفي من رسالة المصدر. إذا تعارضت الخريطة مع نص الرسالة أو لم يكن الربط مؤكدًا، أخرج unresolved بدل التخمين.\n\nخريطة السياق:\n" +
        formatConversationMap(conversationMap) + "\n\nالمحادثة الأصلية:\n" + serializedThread
    }
  ], { temperature: 0.05, max_tokens: 4000 });
  const parsedEvents = parseModelObject(extractionOutput);\n  const boundEvents = bindEventsToConversationMap(parsedEvents.events, conversationMap);\n  return { conversationMap, eventsOutput: JSON.stringify({ events: boundEvents }) };
}
