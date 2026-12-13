# Smart Actions V2 — server integration contract

## Implemented in this milestone
- Firebase identity is verified through a trusted server adapter.
- Tenant UID is derived only from the verified identity token.
- Merchant account must exist and be active.
- Record resolution is delegated to a trusted server adapter with tenant UID and exact filters.
- The executor accepts only an opaque signed proposal token; the server verifies the token and binds its proposal to the authenticated actor. Client-supplied filters and target IDs are not trusted.
- Legal old-to-new status transitions are allow-listed separately for invoices and orders.
- Cross-tenant records are rejected before commit.
- Batch size is capped at 100.
- Status allowlists remain record-type-specific.
- Audit event records tenant, actor, request ID, record IDs, old/new states and timestamp.
- The commit adapter must atomically write statuses and audit event.
- Success is returned only after persisted-state verification.

## Required adapter guarantees before production use
1. `verifyIdToken` must validate Firebase ID token signature, issuer, audience, expiry and revocation/disabled-user policy. Do not decode JWT without verification.
2. `getMerchantAccount(uid)` must read the canonical account document and confirm it is active.
3. `resolveRecordsWithinTenant` must query by both tenant UID and the requested record type/filters. Never fetch a global collection and filter client-side.
4. `verifyProposalToken` must validate signature, expiry, one-time use or idempotency, and actor binding. Proposal filters and scope must originate from the trusted server-side review flow.
5. The adapter must resolve exact customer names conservatively; multiple matches must be rejected as ambiguous, not bulk-updated.
6. `commitStatusChangesWithAudit` must use a Firestore transaction or equivalent atomic primitive. It must check expected old statuses, enforce legal state transitions, use request ID for idempotency, update records and append audit event in the same atomic commit.
7. `verifyPersistedStatuses` must reread the affected records from the same tenant scope.
8. Enforce authorization and allowed status transitions again inside the database adapter; never rely on the browser or this proposal object alone.

## Not connected
This is a tested orchestration contract only. No HTTP route, Firebase adapter, Firestore write, Store API modification, Worker binding, secret, or production deployment is included. Do not connect this module to a live route until the adapter guarantees above are implemented and independently reviewed.
