import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../worker.js", import.meta.url), "utf8");

test("Business Brain obtains current data from the authenticated Store API endpoint", () => {
  assert.match(worker, /\/merchant\/assistant\/context/);
  assert.match(worker, /"Authorization": authorization/);
  assert.match(worker, /storeSnapshot\?\.source !== "firestore"/);
  assert.match(worker, /tenantUid !== merchantData\.merchant\?\.uid/);
});

test("Business Brain sends only the live Firestore snapshot to the model", () => {
  assert.match(worker, /source: "firestore", generatedAt: storeSnapshot\.generatedAt/);
  assert.match(worker, /products: storeSnapshot\.products/);
  assert.match(worker, /orders: storeSnapshot\.orders/);
  assert.match(worker, /invoices: storeSnapshot\.invoices/);
  assert.match(worker, /expenses: storeSnapshot\.expenses/);
  assert.match(worker, /const sourceContext = \{\}/);
});

test("Business Brain refuses to invent missing store facts and marks truncated data", () => {
  assert.ok(worker.includes("مش لاقي المعلومة دي في بيانات المتجر الحالية."));
  assert.ok(worker.includes("completeness"));
  assert.ok(worker.includes("لا تعتمد على body.context"));
  assert.ok(worker.includes("لا تنفذ أي تعديل هنا"));
});
