import { authorizeSmartActionActor } from "./authorization.js";
import { buildSmartActionAuditEvent } from "./audit.js";

const ALLOWED = {
  invoice: new Set(["paid", "unpaid", "pending"]),
  order: new Set(["new", "processing", "shipped", "delivered"])
};

const MAX_BATCH = 100;

// This is a server-only orchestration contract. It is not wired to a route or
// database in this milestone. All adapters must be trusted server functions.
export async function executeSmartAction({
  authorizationHeader,
  requestId,
  proposal,
  adapters,
  now = () => new Date().toISOString()
}) {
  if (!requestId || typeof requestId !== "string") return fail("request_id_required");
  if (!proposal || proposal.mode !== "proposal_only" || proposal.executionAllowed !== false) {
    return fail("invalid_proposal");
  }
  if (proposal.operation !== "set_status" || !ALLOWED[proposal.recordType]?.has(proposal.targetStatus)) {
    return fail("unsupported_status_operation");
  }

  const required = ["verifyIdToken", "getMerchantAccount", "resolveRecordsWithinTenant",
    "commitStatusChangesWithAudit", "verifyPersistedStatuses"];
  if (!adapters || required.some(key => typeof adapters[key] !== "function")) {
    return fail("server_adapter_incomplete");
  }

  const actor = await authorizeSmartActionActor({
    authorizationHeader,
    verifyIdToken: adapters.verifyIdToken,
    getMerchantAccount: adapters.getMerchantAccount
  });
  if (!actor.authorized) return fail(actor.reason);

  let records;
  try {
    // Tenant UID is passed from verified identity only. Adapter must enforce it
    // in the database query, not filter records in browser memory.
    records = await adapters.resolveRecordsWithinTenant({
      tenantUid: actor.tenantUid,
      recordType: proposal.recordType,
      filters: proposal.filters || {}
    });
  } catch {
    return fail("record_resolution_failed");
  }

  if (!Array.isArray(records)) return fail("invalid_record_resolution");
  if (records.length === 0) return fail("no_matching_records");
  if (records.length > MAX_BATCH) return fail("batch_limit_exceeded");

  const changes = [];
  for (const record of records) {
    if (!record || typeof record.id !== "string" || record.tenantUid !== actor.tenantUid) {
      return fail("cross_tenant_or_invalid_record");
    }
    if (record.status === proposal.targetStatus) continue;
    if (typeof record.status !== "string") return fail("record_status_missing");
    changes.push({
      recordId: record.id,
      oldStatus: record.status,
      newStatus: proposal.targetStatus
    });
  }

  if (changes.length === 0) {
    return { ok: true, affectedCount: 0, skippedCount: records.length, verified: true, auditRecorded: false };
  }

  const auditEvent = buildSmartActionAuditEvent({
    requestId,
    tenantUid: actor.tenantUid,
    actorUid: actor.actorUid,
    recordType: proposal.recordType,
    changes,
    createdAt: now()
  });

  let commit;
  try {
    // The adapter MUST atomically enforce expected oldStatus, idempotency by
    // requestId, update records, and append this audit event in one transaction.
    commit = await adapters.commitStatusChangesWithAudit({
      tenantUid: actor.tenantUid,
      requestId,
      changes,
      auditEvent
    });
  } catch {
    return fail("atomic_commit_failed");
  }

  if (!commit?.committed || commit.auditRecorded !== true) {
    return fail("commit_or_audit_not_confirmed");
  }

  let verification;
  try {
    verification = await adapters.verifyPersistedStatuses({
      tenantUid: actor.tenantUid,
      changes
    });
  } catch {
    return fail("persistence_verification_failed", { committed: true, auditRecorded: true });
  }

  if (verification?.verified !== true || verification.verifiedCount !== changes.length) {
    return fail("persistence_verification_mismatch", {
      committed: true,
      auditRecorded: true,
      verifiedCount: Number(verification?.verifiedCount || 0)
    });
  }

  return {
    ok: true,
    affectedCount: changes.length,
    skippedCount: records.length - changes.length,
    verified: true,
    auditRecorded: true,
    requestId
  };
}

function fail(reason, extra = {}) {
  return { ok: false, reason, ...extra };
}
