import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../worker.js", import.meta.url), "utf8");

test("Business Brain worker allowlists explicit 30-day revenue and invoice metrics", () => {
  assert.match(worker, /paidInvoices30Days: numericOrNull\(safeTotalsSource\.paidInvoices30Days\)/);
  assert.match(worker, /collectedRevenue30Days: numericOrNull\(safeTotalsSource\.collectedRevenue30Days\)/);
});

test("Business Brain worker keeps 30-day top products separate and period-aware", () => {
  assert.match(worker, /mostOrderedProducts30Days: Array\.isArray\(sourceContext\.mostOrderedProducts30Days\)/);
  assert.match(worker, /mostOrderedProducts30Days\\s+فقط/);
  assert.match(worker, /آخر 30 يومًا/);
});
