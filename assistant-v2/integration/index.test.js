import test from "node:test";
import assert from "node:assert/strict";
import { reviewWhatsAppConversation, runSmartActionCommand } from "./index.js";

test("unified WhatsApp path parses, requires human review, and never persists", () => {
  const raw = [
    "[13/12/2026, 10:00] Store: الاسم: سارة",
    "[13/12/2026, 10:01] Store: رقم الموبايل: 01012345678",
    "[13/12/2026, 10:02] Store: المحافظة: القاهرة",
    "[13/12/2026, 10:03] Store: العنوان: شارع النيل",
    "[13/12/2026, 10:04] Store: المنتج: قميص",
    "[13/12/2026, 10:05] Store: الكمية: 2"
  ].join("\n");
  const blocked = reviewWhatsAppConversation(raw);
  assert.equal(blocked.mode, "draft_only");
  assert.equal(blocked.persistenceAllowed, false);
  assert.equal(blocked.orders[0].state, "needs_review");
  assert.equal(blocked.summary.exportHeaderLinesIsolated, 6);

  const approved = reviewWhatsAppConversation(raw, {
    0: {
      confirmed: true,
      reviewedBy: "test-reviewer",
      customer: {
        customerName: "سارة",
        phone: "01012345678",
        governorate: "القاهرة",
        address: "شارع النيل"
      },
      items: [{ catalogProductId: "catalog-shirt-1", quantity: 2, unitPrice: 150 }],
      shippingFee: 0,
      discount: 0
    }
  });
  assert.equal(approved.orders[0].review.valid, true);
  assert.equal(approved.orders[0].state, "review_complete_not_persisted");
  assert.equal(approved.persistenceAllowed, false);
});

test("unified Smart Actions path executes only after signed proposal, auth, tenant resolution, audit and verification", async () => {
  const calls = [];
  const adapters = {
    issueSignedProposalToken: async ({ proposal }) => {
      calls.push(["sign", proposal.recordType, proposal.targetStatus]);
      return "server-signed-token";
    },
    verifyIdToken: async token => token === "valid-token" ? { uid: "merchant-1" } : null,
    getMerchantAccount: async uid => ({ uid, status: "active" }),
    verifyProposalToken: async token => token === "server-signed-token" ? {
      mode: "proposal_only",
      executionAllowed: false,
      actorUid: "merchant-1",
      operation: "set_status",
      recordType: "invoice",
      targetStatus: "paid",
      filters: { customerNameExact: "سارة" }
    } : null,
    resolveRecordsWithinTenant: async ({ tenantUid, filters }) => {
      calls.push(["resolve", tenantUid, filters.customerNameExact]);
      return [{ id: "invoice-1", tenantUid, status: "unpaid" }];
    },
    commitStatusChangesWithAudit: async ({ tenantUid, changes, auditEvent }) => {
      calls.push(["commit", tenantUid, changes.length, auditEvent.changes.length]);
      return { committed: true, auditRecorded: true };
    },
    verifyPersistedStatuses: async ({ changes }) => ({
      verified: true,
      verifiedCount: changes.length
    })
  };

  const result = await runSmartActionCommand({
    commandText: "حوّل حالة فاتورة العميل سارة إلى مدفوعة",
    authorizationHeader: "Bearer valid-token",
    requestId: "integration-test-1",
    adapters,
    now: () => "2026-12-13T12:00:00.000Z"
  });

  assert.equal(result.ok, true);
  assert.equal(result.affectedCount, 1);
  assert.equal(result.auditRecorded, true);
  assert.equal(result.verified, true);
  assert.deepEqual(calls.map(call => call[0]), ["sign", "resolve", "commit"]);
});

test("unified Smart Actions path rejects ambiguous commands before contacting adapters", async () => {
  let called = false;
  const result = await runSmartActionCommand({
    commandText: "حوّل الحالة إلى مدفوعة",
    authorizationHeader: "Bearer valid-token",
    requestId: "integration-test-2",
    adapters: { issueSignedProposalToken: async () => { called = true; return "token"; } }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "command");
  assert.equal(result.reason, "missing_record_type");
  assert.equal(called, false);
});

test("unified Smart Actions path rejects inactive accounts before record resolution", async () => {
  let resolved = false;
  const adapters = {
    issueSignedProposalToken: async () => "token",
    verifyIdToken: async () => ({ uid: "merchant-1" }),
    getMerchantAccount: async uid => ({ uid, status: "pending" }),
    verifyProposalToken: async () => ({
      mode: "proposal_only", executionAllowed: false, actorUid: "merchant-1",
      operation: "set_status", recordType: "invoice", targetStatus: "paid", filters: {}
    }),
    resolveRecordsWithinTenant: async () => { resolved = true; return []; },
    commitStatusChangesWithAudit: async () => ({ committed: true, auditRecorded: true }),
    verifyPersistedStatuses: async () => ({ verified: true, verifiedCount: 0 })
  };
  const result = await runSmartActionCommand({
    commandText: "حوّل كل الفواتير إلى مدفوعة",
    authorizationHeader: "Bearer valid-token",
    requestId: "integration-test-3",
    adapters
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "merchant_account_not_active");
  assert.equal(resolved, false);
});
