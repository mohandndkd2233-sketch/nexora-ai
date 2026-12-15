/**
 * NEXORA Universal Command Registry V1.
 *
 * The language model is a planner, never an authority. It can only request
 * capabilities registered here. Each capability declares schema, risk,
 * confirmation policy and required permission. Execution is delegated to
 * trusted application adapters and must be verified before reporting success.
 */

const ACTIONS = [
  {
    id: "app.navigate",
    description: "Open an existing NEXORA section",
    permission: "app.read",
    risk: "read",
    confirmation: "never",
    args: { page: ["home", "orders", "products", "customers", "customer-links", "finance", "invoices", "reports", "support", "settings", "assistant"] }
  },
  {
    id: "app.search",
    description: "Search within merchant-visible NEXORA records",
    permission: "app.read",
    risk: "read",
    confirmation: "never",
    args: { query: "non_empty_string", scope: ["all", "orders", "invoices", "products", "customers"] }
  },
  {
    id: "auth.logout",
    description: "Sign out the current authenticated session",
    permission: "session.manage",
    risk: "session",
    confirmation: "never",
    args: {}
  },
  {
    id: "invoices.print",
    description: "Open the print view for one invoice owned by the active merchant",
    permission: "invoices.read",
    risk: "read",
    confirmation: "never",
    args: { invoiceId: "non_empty_string" }
  },
  {
    id: "invoices.createFromApprovedOrder",
    description: "Create one invoice from an approved order using the existing invoice module",
    permission: "invoices.create",
    risk: "financial_write",
    confirmation: "required",
    args: { orderId: "non_empty_string", idempotencyKey: "non_empty_string" }
  },
  {
    id: "records.updateStatus",
    description: "Change one authorized order or invoice status",
    permission: "records.status.update",
    risk: "business_write",
    confirmation: "policy",
    args: { recordType: ["order", "invoice"], recordId: "non_empty_string", status: "non_empty_string" }
  }
];

const ACTION_MAP = new Map(ACTIONS.map(action => [action.id, action]));

export function listCommandCapabilities() {
  return ACTIONS.map(action => ({
    id: action.id,
    description: action.description,
    permission: action.permission,
    risk: action.risk,
    confirmation: action.confirmation,
    args: action.args
  }));
}

function validateArgs(schema, args) {
  const input = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const errors = [];
  for (const [key, rule] of Object.entries(schema)) {
    const value = input[key];
    if (rule === "non_empty_string") {
      if (typeof value !== "string" || !value.trim()) errors.push(key + "_required");
    } else if (Array.isArray(rule)) {
      if (!rule.includes(value)) errors.push(key + "_not_allowed");
    } else if (value === undefined || value === null) {
      errors.push(key + "_required");
    }
  }
  for (const key of Object.keys(input)) {
    if (!(key in schema)) errors.push(key + "_not_allowed");
  }
  return errors;
}

/**
 * Validates a model-proposed action against the finite app capability registry.
 * Unknown capabilities are rejected; there is no arbitrary JavaScript,
 * Firestore query, URL, or DOM execution path.
 */
export function validateCommandPlan(proposal, context = {}) {
  const action = ACTION_MAP.get(String(proposal?.actionId || ""));
  if (!action) {
    return { accepted: false, reason: "unknown_capability", message: "الأمر ده لسه ملوش وظيفة مسجلة وآمنة في NEXORA." };
  }

  const errors = validateArgs(action.args, proposal.args);
  if (errors.length) {
    return { accepted: false, reason: "invalid_arguments", errors, message: "الأمر ناقصه بيانات أو فيه مدخلات غير مسموح بها." };
  }

  const permissions = new Set(Array.isArray(context.permissions) ? context.permissions : []);
  if (!permissions.has(action.permission)) {
    return { accepted: false, reason: "permission_denied", message: "الحساب الحالي مش مسموح له ينفذ العملية دي." };
  }

  const confirmationRequired = action.confirmation === "required" ||
    (action.confirmation === "policy" && context.requireWriteConfirmation === true);

  return {
    accepted: true,
    action: {
      id: action.id,
      permission: action.permission,
      risk: action.risk,
      confirmationRequired,
      args: { ...(proposal.args || {}) }
    }
  };
}

/**
 * Executes only through a trusted adapter. The adapter must re-check tenant
 * ownership and permissions, provide idempotency for writes, and verify the
 * persisted result. This module itself has no database or browser side effects.
 */
export async function executeCommandPlan(proposal, context = {}, adapter = {}) {
  const validated = validateCommandPlan(proposal, context);
  if (!validated.accepted) return { ok: false, stage: "validation", ...validated };

  const action = validated.action;
  if (action.confirmationRequired && context.confirmed !== true) {
    return { ok: false, stage: "confirmation", needsConfirmation: true, action };
  }
  if (typeof adapter.execute !== "function" || typeof adapter.verify !== "function") {
    return { ok: false, stage: "adapter", reason: "trusted_executor_unavailable", action };
  }

  let result;
  try {
    result = await adapter.execute({
      actionId: action.id,
      args: action.args,
      permission: action.permission,
      idempotencyKey: action.args.idempotencyKey || context.requestId || null,
      actorUid: context.actorUid || null
    });
  } catch {
    return { ok: false, stage: "execution", reason: "execution_failed", action };
  }
  if (!result || result.ok !== true) {
    return { ok: false, stage: "execution", reason: result?.reason || "execution_not_confirmed", action };
  }

  let verified = false;
  try {
    verified = await adapter.verify({
      actionId: action.id,
      args: action.args,
      result,
      actorUid: context.actorUid || null
    }) === true;
  } catch {}
  if (!verified) {
    return { ok: false, stage: "verification", reason: "post_execution_verification_failed", action };
  }

  return { ok: true, stage: "complete", actionId: action.id, result };
}
