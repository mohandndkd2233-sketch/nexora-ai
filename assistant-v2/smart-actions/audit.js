// Creates a normalized audit record. Persistence must be performed atomically
// by a trusted server adapter alongside the status updates.

export function buildSmartActionAuditEvent({
  requestId,
  tenantUid,
  actorUid,
  recordType,
  changes,
  createdAt
}) {
  if (!requestId || !tenantUid || !actorUid || !createdAt) {
    throw new Error("audit_required_fields_missing");
  }
  if (!Array.isArray(changes) || changes.length === 0) {
    throw new Error("audit_changes_required");
  }

  return {
    requestId: String(requestId),
    tenantUid: String(tenantUid),
    actorUid: String(actorUid),
    action: "set_status",
    recordType,
    changes: changes.map(change => ({
      recordId: String(change.recordId),
      oldStatus: String(change.oldStatus),
      newStatus: String(change.newStatus)
    })),
    affectedCount: changes.length,
    createdAt: String(createdAt)
  };
}
