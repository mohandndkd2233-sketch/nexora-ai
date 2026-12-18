import verbs from "./lexicon/verbs.json" with { type: "json" };
import sections from "./lexicon/sections.json" with { type: "json" };
import patterns from "./lexicon/patterns.json" with { type: "json" };
import governorates from "./lexicon/governorates.json" with { type: "json" };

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

function hasPhrase(text, phrase) {
  return (" " + normalizeArabic(text) + " ").includes(" " + normalizeArabic(phrase) + " ");
}

function findEntry(text, entries) {
  return entries.filter(({value}) => hasPhrase(text, value))
    .sort((a,b) => normalizeArabic(b.value).length - normalizeArabic(a.value).length)[0] || null;
}

function findStatus(text) {
  const matches = [];
  for (const [status, aliases] of Object.entries(patterns.statuses)) {
    for (const alias of aliases) {
      const n = normalizeArabic(text);
      const p = normalizeArabic(alias);
      const index = (" " + n + " ").indexOf(" " + p + " ");
      if (index >= 0) matches.push({status, index, length:p.length});
    }
  }
  matches.sort((a,b) => b.length-a.length || b.index-a.index);
  return matches[0]?.status || null;
}

function findTargetStatus(text) {
  const parts = normalizeArabic(text).split(/\s+الى\s+/);
  return findStatus(parts.length > 1 ? parts[parts.length - 1] : parts[0]);
}

function findCurrentStatus(text) {
  const normalized = normalizeArabic(text);
  const match = normalized.match(/\sمن\s+(.+?)(?:\s+الى\s+|$)/);
  return match ? findStatus(match[1]) : null;
}

function findFilter(text) {
  const n = normalizeArabic(text);
  if (patterns.filters.today.some(x => hasPhrase(n,x))) return { period: "today" };
  if (patterns.filters.yesterday.some(x => hasPhrase(n,x))) return { period: "yesterday" };
  if (patterns.filters.all.some(x => hasPhrase(n,x))) return { scope: "all" };
  return null;
}

function findGovernorate(text) {
  return governorates.find(name => hasPhrase(text,name)) || null;
}

function findCustomerName(text) {
  const n = normalizeArabic(text);
  const marker = n.includes("العميل ") ? "العميل " : n.includes("للعميل ") ? "للعميل " : "";
  if (!marker) return null;
  const start = n.indexOf(marker) + marker.length;
  let tail = n.slice(start);
  const stops = [" الى "," حاله "," حالة "," بمحافظة "," محافظة "," من "," رقم "," في "];
  let end = tail.length;
  for (const stop of stops) {
    const at = tail.indexOf(stop);
    if (at >= 0) end = Math.min(end, at);
  }
  const name = tail.slice(0,end).trim();
  return name && name.length <= 100 ? name : null;
}

function findRecordNumber(original) {
  const numberTail = original.split(/رقم|كود/i)[1];
  const candidate = numberTail ? numberTail.trim().split(/\s+/)[0] : original.split(/\s+/).find(token => /^(?:NX|ORD|ORDER)[-_][A-Z0-9-]+$/i.test(token));
  if (!candidate || !/^(?:NX|ORD|ORDER)[-_][A-Z0-9-]{4,76}$/i.test(candidate)) return null;
  return candidate.replace(/[،,؛;.!؟?]+$/g, "");
}

export function planAssistantCommand(input = "") {
  const original = String(input || "").trim();
  const normalized = normalizeArabic(original);
  if (!normalized) return { ok:false, state:"clarification", reply:"قولّي عايز أعمل إيه، وأنا معاك." };

  const verb = findEntry(normalized, verbEntries);
  const section = findEntry(normalized, sectionEntries);
  const status = findTargetStatus(normalized);
  const currentStatus = findCurrentStatus(normalized);
  const filter = findFilter(normalized);
  const governorate = findGovernorate(normalized);
  const customerName = findCustomerName(normalized);
  const recordId = findRecordNumber(original);

  if (!verb) return { ok:false, state:"clarification", reply:"فهمني بس: عايز تعرض حاجة، تضيفها، تعدّلها، ولا تحذفها؟" };
  if (!section) return { ok:false, state:"clarification", reply:"تقصد أنهي جزء في البرنامج؟ الطلبات ولا الفواتير ولا المنتجات ولا قسم تاني؟", detectedVerb:verb.key };
  if (["move"].includes(verb.key) || ["open","close"].includes(verb.key)) {
    const contextual = verb.key === "move" && status && ["invoices","orders"].includes(section.key);
    if (!contextual) return { ok:false, state:"clarification", reply:"الكلمة دي ممكن يكون ليها أكتر من معنى هنا. تقصد أنقل/أغيّر حالة إيه بالظبط؟", detectedVerb:verb.key, section:section.key };
  }

  const destructive = verb.key === "delete" || (verb.key === "update" && /الغاء|حذف/.test(normalized));
  const actionMap = {delete:"delete",create:"create",update:"update",read:"read",send:"send",close:"close",open:"open",move:"update"};
  const plan = {
    ok:true, state:"planned", action:actionMap[verb.key], section:section.key,
    status, currentStatus, customerName, governorate, recordId, filter,
    originalText:original, requiresConfirmation:destructive, execution:"none",
    reply: destructive ? "تمام، فهمت المطلوب. قبل الحذف لازم نحدد السجل ونتأكد منك." : "تمام، فهمت قصدك. هجهز الإجراء بعد ما أتأكد من السجل والصلاحيات."
  };

  if (verb.key === "update" && ["invoices","orders"].includes(section.key) && status && !destructive) {
    const allowed = section.key === "invoices"
      ? ["paid","unpaid","pending"]
      : ["new","pending","processing","completed"];
    if (!allowed.includes(status)) {
      return { ok:false, state:"clarification", section:section.key, reply:"الحالة دي مش متاحة للقسم ده. قولّي الحالة اللي عايزها من الحالات الموجودة." };
    }
    const targetIsExplicit = Boolean(recordId || customerName || governorate || filter?.scope === "all");
    if (!targetIsExplicit) {
      return { ok:false, state:"clarification", detectedVerb:verb.key, section:section.key, status, reply:"حاضر. تقصد سجل رقم كام، أو عميل مين، أو محافظة إيه؟" };
    }
    plan.execution = "eligible_for_authenticated_store_api";
    plan.requiresConfirmation = false;
  }
  return plan;
}
