import verbs from "./lexicon/verbs.json" with { type: "json" };
import sections from "./lexicon/sections.json" with { type: "json" };
import patterns from "./lexicon/patterns.json" with { type: "json" };

const allEntries = (obj) => Object.entries(obj).flatMap(([key, values]) => values.map(value => ({ key, value })));
const verbEntries = allEntries(verbs);
const sectionEntries = allEntries(sections);

export function normalizeArabic(value = "") {
  return String(value).normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[ـ]/g, "").replace(/[؟?!،,؛;:.]/g, " ")
    .replace(/(.)\1{2,}/g, "$1$1").replace(/\s+/g, " ").trim().toLowerCase();
}

function findEntry(text, entries) {
  const normalized = normalizeArabic(text);
  return entries.filter(({value}) => {
    const term = normalizeArabic(value);
    return (` ${normalized} `).includes(` ${term} `);
  }).sort((a,b) => normalizeArabic(b.value).length - normalizeArabic(a.value).length)[0] || null;
}

function findStatus(text) {
  for (const [status, aliases] of Object.entries(patterns.statuses)) {
    if (aliases.some(alias => normalizeArabic(text).includes(normalizeArabic(alias)))) return status;
  }
  return null;
}

function findFilter(text) {
  const n = normalizeArabic(text);
  if (patterns.filters.today.some(x => n.includes(normalizeArabic(x)))) return { period: "today" };
  if (patterns.filters.yesterday.some(x => n.includes(normalizeArabic(x)))) return { period: "yesterday" };
  if (patterns.filters.all.some(x => n.includes(normalizeArabic(x)))) return { scope: "all" };
  return null;
}

export function planAssistantCommand(input = "") {
  const original = String(input || "").trim();
  const normalized = normalizeArabic(original);
  if (!normalized) return { ok:false, state:"clarification", reply:"قولّي عايز أعمل إيه، وأنا معاك." };

  const verb = findEntry(normalized, verbEntries);
  const section = findEntry(normalized, sectionEntries);
  const status = findStatus(normalized);
  const filter = findFilter(normalized);

  if (!verb) return { ok:false, state:"clarification", reply:"فهمني بس: عايز تعرض حاجة، تضيفها، تعدّلها، ولا تحذفها؟" };
  if (!section) return { ok:false, state:"clarification", reply:"تقصد أنهي جزء في البرنامج؟ الطلبات ولا الفواتير ولا المنتجات ولا قسم تاني؟", detectedVerb:verb.key };
  if (["move"].includes(verb.key) || ["open","close"].includes(verb.key)) {
    const contextual = verb.key === "move" && status && section.key === "invoices";
    if (!contextual) return { ok:false, state:"clarification", reply:"الكلمة دي ممكن يكون ليها أكتر من معنى هنا. تقصد أنقل/أغيّر حالة إيه بالظبط؟", detectedVerb:verb.key, section:section.key };
  }

  const destructive = verb.key === "delete" || (verb.key === "update" && /الغاء|إلغاء|حذف/.test(normalized));
  const numberTail = original.split(/رقم|كود/i)[1];
  const idToken = numberTail ? numberTail.trim().split(/\s+/)[0] : original.split(/\s+/).find(token => /^NX[-_][A-Z0-9-]+$/i.test(token));
  const recordId = idToken ? idToken.replace(/[،,؛;.!؟?]+$/g, "") : null;
  const targetIsExplicit = Boolean(recordId) || /كل|جميع|الكل/.test(normalized);
  const actionMap = {delete:"delete",create:"create",update:"update",read:"read",send:"send",close:"close",open:"open",move:"update"};
  const plan = {
    ok:true, state:"planned", action:actionMap[verb.key], section:section.key,
    status, filter, recordId, originalText:original,
    requiresConfirmation:destructive,
    execution:"none",
    reply: destructive ? "تمام، فهمت المطلوب. قبل الحذف لازم نحدد السجل ونتأكد منك." : "تمام، فهمت قصدك. هجهز الإجراء بعد ما أتأكد من السجل والصلاحيات."
  };
  if (verb.key === "update" && section.key === "invoices" && status && !destructive) {
    if (!targetIsExplicit) {
      return { ok:false, state:"clarification", detectedVerb:verb.key, section:section.key, status, reply:"حاضر. الفاتورة المقصودة رقم كام؟ أو تقصد كل الفواتير؟" };
    }
    plan.execution = "eligible_for_authenticated_store_api";
    plan.requiresConfirmation = false;
  }
  return plan;
}
