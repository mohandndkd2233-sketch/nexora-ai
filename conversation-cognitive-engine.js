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
      targetProductIndex: Number.isInteger(Number(item?.targetProductIndex)) ? Number(item.targetProductIndex) : null,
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
  const validOrderIds = new Set(messages.filter(item => item.intent === "new_order").map(item => item.orderId).filter(Boolean));
  const safeMessages = messages.map(item => {
    if (["add_product", "correct_quantity", "update_order"].includes(item.intent) &&
        item.orderId && !validOrderIds.has(item.orderId)) {
      return { ...item, intent: "ambiguous", orderId: "", summary: "مرجع الطلب غير مؤكد" };
    }
    return item;
  });
  const orders = [...validOrderIds].map(orderId => ({
    orderId,
    startMessageIndex: safeMessages.find(item => item.intent === "new_order" && item.orderId === orderId)?.messageIndex ?? -1,
    messageIndexes: safeMessages.filter(item => item.orderId === orderId).map(item => item.messageIndex)
  }));
  return { messages: safeMessages, orders };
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
  return { conversationMap, eventsOutput: extractionOutput };
}
