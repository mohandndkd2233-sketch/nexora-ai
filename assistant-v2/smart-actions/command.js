// Smart Actions V2 — deterministic, non-executing command resolver.
// This module creates a reviewable execution plan only. It never reads or writes merchant data.

const STATUS_ALIASES = {
  new: ["جديد", "جديدة", "new"],
  processing: ["قيد التجهيز", "جاري التجهيز", "تحت التجهيز", "قيد التنفيذ", "جاري التنفيذ", "processing"],
  completed: ["مكتمل", "مكتملة", "تم الانتهاء", "completed"],
  paid: ["مدفوعة", "مدفوع", "تم الدفع", "paid"],
  unpaid: ["غير مدفوعة", "غير مدفوع", "لم تدفع", "unpaid"],
  pending: ["معلقة", "معلق", "قيد الانتظار", "pending"]
};

const FORBIDDEN_TERMS = ["الغاء", "الغي", "الغ", "احذف", "حذف", "استرجاع", "رد المبلغ", "refund", "delete", "cancel"];

function containsForbiddenOperation(normalized) {
  const padded = " " + normalized + " ";
  return FORBIDDEN_TERMS.some(term => {
    const normalizedTerm = normalizeArabic(term);
    return normalizedTerm.includes(" ")
      ? normalized.includes(normalizedTerm)
      : padded.includes(" " + normalizedTerm + " ");
  });
}
function normalizeArabic(value = "") {
  return String(value)
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findStatus(text) {
  const normalized = normalizeArabic(text);
  const found = [];
  for (const [status, aliases] of Object.entries(STATUS_ALIASES)) {
    for (const alias of aliases) {
      const phrase = normalizeArabic(alias);
      if (normalized.includes(phrase)) found.push({ status, phrase });
    }
  }
  // Prefer the longest matching phrase so "غير مدفوعة" is not also read as "مدفوعة".
  return [...new Set(found
    .filter(candidate => !found.some(other =>
      other.phrase.length > candidate.phrase.length && other.phrase.includes(candidate.phrase)
    ))
    .map(item => item.status))];
}

function captureAfter(text, labels, targetStatuses = []) {
  const source = String(text);
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
    const match = source.match(new RegExp("(?:^|\\s)" + escaped + "\\s*[:：]?\\s+([^،,؛;\\n]+?)(?=\\s+(?:إلى|الى|الي|للحالة|الحالة الجديدة|بالحالة)\\s+|$)", "i"));
    if (!match) continue;

    const words = match[1].trim().split(/\s+/u).filter(Boolean);
    const stopPhrases = targetStatuses
      .flatMap(status => STATUS_ALIASES[status] || [])
      .map(normalizeArabic)
      .sort((a, b) => b.length - a.length);

    for (const phrase of stopPhrases) {
      const phraseWords = phrase.split(/\s+/u);
      if (words.length > phraseWords.length &&
          normalizeArabic(words.slice(-phraseWords.length).join(" ")) === phrase) {
        words.splice(-phraseWords.length);
        break;
      }
    }
    const candidate = words.join(" ").trim();
    if (candidate) return candidate;
  }
  return null;
}

export function resolveSmartActionCommand(input) {
  const sourceText = String(input ?? "").trim();
  const normalized = normalizeArabic(sourceText);
  const forbidden = containsForbiddenOperation(normalized);

  if (!sourceText) return rejected("empty_command", "اكتب الأمر أولاً.");
  if (forbidden) return rejected("unsupported_mutation", "الإلغاء والحذف والاسترجاع والتعديلات الأخرى خارج نطاق تنفيذ تغيير الحالة.");

  const targetType = /فاتور|فواتير|فاتوره|invoice/i.test(normalized) ? "invoice"
    : /طلب|اوردر|order/i.test(normalized) ? "order" : null;
  if (!targetType) return rejected("missing_record_type", "حدد هل تقصد طلبات أم فواتير.");

  // Separate an explicitly declared current status from the requested destination.
  const currentMatch = sourceText.match(/(?:الحالة الحالية|حالته الحالية|من حالة)\s*[:：]?\s*([^،,؛;\n]+?)(?=\s+(?:إلى|الى)\s+|$)/i);
  const withoutCurrentFilter = currentMatch ? sourceText.replace(currentMatch[0], " ") : sourceText;
  const destinationMatch = withoutCurrentFilter.match(/(?:إلى|الى|للحالة الجديدة|بالحالة)\s*(.+)$/i);
  const destinationText = destinationMatch ? destinationMatch[1] : withoutCurrentFilter;
  const statuses = findStatus(destinationText);
  if (statuses.length !== 1) return rejected(statuses.length ? "ambiguous_target_status" : "missing_target_status",
    statuses.length ? "الأمر يحتوي على أكثر من حالة مستهدفة." : "حدد الحالة الجديدة بوضوح.");

  const allowedStatuses = targetType === "invoice"
    ? ["paid", "unpaid", "pending"]
    : ["new", "processing", "completed"];
  if (!allowedStatuses.includes(statuses[0])) {
    return rejected("status_not_supported_for_record_type",
      targetType === "invoice" ? "حالة الفاتورة غير مدعومة." : "حالة الطلب غير مدعومة.");
  }

  const isAll = /(?:^|\s)كل(?:\s|$)|جميع|كافة/.test(normalized);
  const customer = captureAfter(sourceText, ["العميل", "للعميل", "عميل"], statuses);
  const governorate = captureAfter(sourceText, ["محافظة", "المحافظة"]);
  const currentStatuses = [];
  // Optional current-status filter is accepted only when introduced explicitly.
  if (currentMatch) currentStatuses.push(...findStatus(currentMatch[1]));

  const filters = {};
  if (customer) filters.customerNameExact = customer;
  if (governorate) filters.governorateExact = governorate;
  if (currentMatch && currentStatuses.length === 1) filters.currentStatus = currentStatuses[0];

  const hasSingleTarget = Boolean(customer);
  if (!isAll && !hasSingleTarget) {
    return rejected("ambiguous_target", "حدد عميلاً واحداً بالاسم أو استخدم نطاقاً واضحاً مثل كل الفواتير.");
  }
  if (currentMatch && currentStatuses.length !== 1) {
    return rejected("ambiguous_current_status", "فلتر الحالة الحالية غير واضح؛ حدّد حالة واحدة.");
  }

  return {
    accepted: true,
    mode: "proposal_only",
    operation: "set_status",
    recordType: targetType,
    targetStatus: statuses[0],
    scope: isAll ? "filtered_collection" : "single_customer",
    filters,
    requiresAuthorization: true,
    requiresServerResolution: true,
    requiresPersistenceVerification: true,
    requiresAuditLog: true,
    executionAllowed: false,
    reason: "proposal_not_executable",
    summary: buildSummary(targetType, statuses[0], isAll, filters)
  };
}

function rejected(reason, message) {
  return {
    accepted: false,
    mode: "rejected",
    executionAllowed: false,
    reason,
    message
  };
}

function buildSummary(type, status, isAll, filters) {
  const typeLabel = type === "invoice" ? "الفواتير" : "الطلبات";
  const statusLabel = STATUS_ALIASES[status][0];
  const scopeLabel = isAll ? "كل " + typeLabel : typeLabel + " الخاصة بالعميل المحدد";
  const filterLabels = [];
  if (filters.customerNameExact) filterLabels.push("العميل: " + filters.customerNameExact);
  if (filters.governorateExact) filterLabels.push("المحافظة: " + filters.governorateExact);
  if (filters.currentStatus) filterLabels.push("الحالة الحالية: " + filters.currentStatus);
  return "اقتراح تغيير حالة " + scopeLabel + " إلى " + statusLabel +
    (filterLabels.length ? " (" + filterLabels.join("، ") + ")" : "");
}
