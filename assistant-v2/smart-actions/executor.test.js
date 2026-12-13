import test from "node:test";
import assert from "node:assert/strict";
import { authorizeSmartActionActor } from "./authorization.js";
import { buildSmartActionAuditEvent } from "./audit.js";
import { executeSmartAction } from "./executor.js";

const proposal = {
  mode: "proposal_only",
  executionAllowed: false,
  operation: "set_status",
  recordType: "invoice",
  targetStatus: "paid",
  filters: { customerNameExact: "Customer A" }
};

function adapters(overrides = {}) {
  return {
    verifyIdToken: async token => ({ uid: token === "valid" ? "merchant-1" : null }),
    getMerchantAccount: async uid => ({ uid, status: "active" }),
    resolveRecordsWithinTenant: async ({ tenantUid }) => [
      { id: "invoice-1", tenantUid, status: "unpaid" }
    ],
    commitStatusChangesWithAudit: async () => ({ committed: true, auditRecorded: true }),
    verifyPersistedStatuses: async ({ changes }) => ({ verified: true, verifiedCount: changes.length }),
    ...overrides
  };
}

test("derives tenant UID from verified token, not request data", async () => {
  const result = await authorizeSmartActionActor({
    authorizationHeader: "Bearer valid",
    verifyIdToken: async () => ({ uid: "verified-uid" }),
    getMerchantAccount: async uid => ({ uid, status: "active" })
  });
  assert.equal(result.tenantUid, "verified-uid");
  assert.equal(result.tenantUid, result.actorUid);
});

test("rejects missing or invalid bearer token", async () => {
  assert.equal((await authorizeSmartActionActor({
    authorizationHeader: "",
    verifyIdToken: async () => ({ uid: "x" }),
    getMerchantAccount: async () => ({ uid: "x", status: "active" })
  })).authorized, false);
});

test("rejects inactive merchant account", async () => {
  const result = await authorizeSmartActionActor({
    authorizationHeader: "Bearer valid",
    verifyIdToken: async () => ({ uid: "m1" }),
    getMerchantAccount: async uid => ({ uid, status: "pending" })
  });
  assert.equal(result.reason, "merchant_account_not_active");
});

test("audit event includes tenant, actor, before and after states", () => {
  const event = buildSmartActionAuditEvent({
    requestId: "req-1", tenantUid: "m1", actorUid: "m1",
    recordType: "invoice", changes: [{ recordId: "i1", oldStatus: "unpaid", newStatus: "paid" }],
    createdAt: "2026-12-13T12:00:00.000Z"
  });
  assert.equal(event.tenantUid, "m1");
  assert.equal(event.changes[0].oldStatus, "unpaid");
  assert.equal(event.changes[0].newStatus, "paid");
});

test("rejects client-supplied or malformed execution proposals", async () => {
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1",
    proposal: { ...proposal, executionAllowed: true }, adapters: adapters()
  });
  assert.equal(result.reason, "invalid_proposal");
});

test("rejects cross-tenant records before commit", async () => {
  let committed = false;
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1", proposal,
    adapters: adapters({
      resolveRecordsWithinTenant: async () => [{ id: "i1", tenantUid: "other-merchant", status: "unpaid" }],
      commitStatusChangesWithAudit: async () => { committed = true; return { committed: true, auditRecorded: true }; }
    })
  });
  assert.equal(result.reason, "cross_tenant_or_invalid_record");
  assert.equal(committed, false);
});

test("requires audit confirmation from atomic commit", async () => {
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1", proposal,
    adapters: adapters({ commitStatusChangesWithAudit: async () => ({ committed: true, auditRecorded: false }) })
  });
  assert.equal(result.reason, "commit_or_audit_not_confirmed");
});

test("requires persistence verification before reporting success", async () => {
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1", proposal,
    adapters: adapters({ verifyPersistedStatuses: async () => ({ verified: false, verifiedCount: 0 }) })
  });
  assert.equal(result.reason, "persistence_verification_mismatch");
  assert.equal(result.committed, true);
});

test("reports success only after verified update and audit", async () => {
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1", proposal, adapters: adapters()
  });
  assert.equal(result.ok, true);
  assert.equal(result.affectedCount, 1);
  assert.equal(result.verified, true);
  assert.equal(result.auditRecorded, true);
});

test("enforces a bounded batch size", async () => {
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1", proposal,
    adapters: adapters({ resolveRecordsWithinTenant: async ({ tenantUid }) =>
      Array.from({ length: 101 }, (_, i) => ({ id: String(i), tenantUid, status: "unpaid" }))
    })
  });
  assert.equal(result.reason, "batch_limit_exceeded");
});

test("skips records already in requested status without writing", async () => {
  let commitCalls = 0;
  const result = await executeSmartAction({
    authorizationHeader: "Bearer valid", requestId: "r1", proposal,
    adapters: adapters({
      resolveRecordsWithinTenant: async ({ tenantUid }) => [{ id: "i1", tenantUid, status: "paid" }],
      commitStatusChangesWithAudit: async () => { commitCalls++; return { committed: true, auditRecorded: true }; }
    })
  });
  assert.equal(result.ok, true);
  assert.equal(result.skippedCount, 1);
  assert.equal(commitCalls, 0);
});
