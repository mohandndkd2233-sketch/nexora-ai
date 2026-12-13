# NEXORA Assistant V2 — Foundation Plan

**Status:** Architecture baseline only. No AI provider is connected and no Worker is deployed by this document.

## Product scope

The new assistant has exactly four merchant-facing modules:

1. **Business Brain** — read-only explanation of merchant-scoped business data: sales, paid revenue, expenses, known costs, estimated profit, inventory and operational exceptions.
2. **WhatsApp Intelligence** — convert pasted/exported WhatsApp conversations into structured draft orders. Keep each exported conversation intact across sender changes; split only on an explicit new-order marker; isolate export timestamps and sender metadata; never invent customer fields, catalog items, variants, quantities, prices, shipping or discounts. Unknown or ambiguous fields remain unresolved and require merchant review before any write.
3. **Smart Actions** — execute only explicitly requested, allow-listed order/invoice status transitions. Resolve targets unambiguously, enforce merchant UID scope and authorization, verify persisted results, and write an audit record. Cancellation and non-status edits remain review/confirmation gated.
4. **Forecast & Alerts** — read-only forecasts and operational alerts with visible source data, assumptions and uncertainty. Never change inventory or orders automatically.

No additional assistant modules are in scope for V2.

## Build order

- Phase 0: establish API contracts, tenant/security boundaries and automated tests.
- Phase 1: WhatsApp Intelligence extraction + review workflow.
- Phase 2: Smart Actions status-only execution + verification + audit.
- Phase 3: Business Brain read-only analysis.
- Phase 4: Forecast & Alerts read-only insights.

Phases 1 and 2 are release blockers for the assistant launch. Do not build all modules at once.

## Architecture boundaries

- Keep the assistant engine separate from the merchant app and Store API.
- Verify Firebase ID tokens server-side; derive the merchant UID only from the verified token.
- Never accept a client-supplied UID as an ownership boundary.
- Use the Store API's existing authenticated data contracts where possible; do not duplicate business writes in the AI Worker.
- Treat model output as untrusted data. Validate it against strict schemas and deterministic business rules before it can reach review or execution.
- AI output must never directly execute database writes.
- WhatsApp extraction creates drafts only. A merchant's explicit approval is required before draft orders are committed.
- Smart Actions may directly apply only the narrowly defined status changes requested unambiguously by the merchant; all other mutations require review/confirmation.
- Record actor UID, tenant UID, target record, old/new status, timestamp, request summary and verification result in the audit trail. Do not store full WhatsApp transcripts in audit logs.
- Keep secrets in Cloudflare Worker secrets, never in Git.
- Minimize customer data sent to an AI provider. Before selecting a provider or sending real customer conversations, review current provider data-use, retention and privacy terms. Free-tier availability alone is not sufficient approval.

## WhatsApp extraction contract

Each extracted order must preserve:
- source group/sender boundary;
- customer name and phone only when explicitly present;
- product name exactly as stated, plus a catalog match only when confidently identified;
- quantity, variant, address, governorate, shipping and discount only when explicitly supported;
- field-level evidence or source text span;
- confidence and unresolved-field reasons.

Rules:
- Unknown catalog products are not silently mapped to a different product.
- Missing values remain null/unknown, never zero or guessed.
- Conflicting values are surfaced for review.
- Export headers, timestamps and sender identifiers are metadata, not customer fields.
- Duplicate-similar orders are flagged, not silently discarded or merged.

## Smart Actions contract

- Start with invoice/order status transitions only.
- Require one unambiguous target or a clearly bounded filter set.
- Enforce a server-side allow-list of source and destination statuses.
- Use idempotency protection and concurrency-safe updates.
- Verify the saved status after mutation.
- Log every successful or rejected execution with a reason.
- Never infer cancellation, deletion, refunds, discounts or arbitrary field edits from vague language.

## Release gates

- Unit tests for parsing boundaries, metadata isolation, unknown products, conflicting fields, duplicates and missing values.
- Adversarial tests proving unsupported facts are never fabricated.
- Tenant-isolation tests for every read and write path.
- Authorization tests for every status transition.
- Persistence-verification and audit-log tests.
- No production deployment until tests pass and the merchant UI review flow is verified end-to-end.

## Current state

- WhatsApp V2 deterministic parser and human-review validation gate are implemented on `feat/whatsapp-intelligence-v2-parser`.
- Export sender changes no longer split one conversation into multiple draft orders; multi-sender conversations require an explicit additional review acknowledgment.
- The parser does not perform catalog matching, does not guess missing values, and emits draft-only results.
- GitHub Actions parser suite passes (13 tests) on the current parser branch revision.
- The existing Store API contract has been inspected. Its current customer-link order endpoint is public-link scoped and does not provide an authenticated merchant assistant-draft commit route. Do not reuse it for WhatsApp assistant persistence.
- Next required work: merchant-facing review UI, then a separately designed authenticated draft-commit endpoint with tenant isolation, product/variant validation, stock concurrency handling, and auditability. No writes are enabled yet.
- Legacy assistant source has been retired from the main app and legacy AI repository.
- The user confirmed the old `nexora-ai-engine` and `nexora-ai-engine-test` Workers were deleted in Cloudflare.
- Existing storefront source and Store API are separate and must remain untouched.
- This branch is a clean foundation plan; it does not deploy or create a replacement Worker.
