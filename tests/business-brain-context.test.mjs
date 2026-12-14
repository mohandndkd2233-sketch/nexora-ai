import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../worker.js", import.meta.url), "utf8");

test("Business Brain worker allowlists explicit 30-day financial metrics", () => {
  assert.match(worker, /paidInvoices30Days: numericOrNull\(safeTotalsSource\.paidInvoices30Days\)/);
  assert.match(worker, /collectedRevenue30Days: numericOrNull\(safeTotalsSource\.collectedRevenue30Days\)/);
  assert.match(worker, /recordedExpenses30Days: numericOrNull\(safeTotalsSource\.recordedExpenses30Days\)/);
  assert.match(worker, /estimatedProfitAfterKnownCostsAndExpenses30Days: numericOrNull\(safeTotalsSource\.estimatedProfitAfterKnownCostsAndExpenses30Days\)/);
  assert.match(worker, /paidOrderLinesWithUnknownCost30Days: numericOrNull\(safeTotalsSource\.paidOrderLinesWithUnknownCost30Days\)/);
});

test("Business Brain worker keeps 30-day top products separate and period-aware", () => {
  assert.match(worker, /mostOrderedProducts30Days: Array\.isArray\(sourceContext\.mostOrderedProducts30Days\)/);
  assert.ok(worker.includes("mostOrderedProducts30Days لهذه المؤشرات"));
  assert.ok(worker.includes("recordedExpenses30Days"));
  assert.ok(worker.includes("آخر 30 يومًا"));
});

test("Business Brain keeps invoice fallback record counts and avoids calling them orders", () => {
  assert.ok(worker.includes("invoiceFallbackRecords30Days"));
  assert.ok(worker.includes("customerAndDemandRecords30Days"));
  assert.ok(worker.includes("recordsCount: Number(item?.ordersCount)"));
  assert.ok(worker.includes("عدد الطلبات الفعلية وعدد سجلات البيع"));
});

test("Business Brain keeps invoice fallback record counts and avoids calling them orders", () => {
  assert.ok(worker.includes("invoiceFallbackRecords30Days"));
  assert.ok(worker.includes("customerAndDemandRecords30Days"));
  assert.ok(worker.includes("recordsCount: Number(item?.ordersCount)"));
  assert.ok(worker.includes("عدد الطلبات الفعلية وعدد سجلات البيع"));
});
