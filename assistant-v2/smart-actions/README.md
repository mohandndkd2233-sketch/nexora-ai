# Smart Actions V2 — command and execution contracts

## Supported scope
- Order and invoice status changes only.
- Invoice statuses: paid / unpaid / pending.
- Order statuses: new / processing / shipped / delivered.
- Target status must match exactly one allow-listed status.
- Target must be one named customer or an explicitly bounded collection.
- Optional exact customer, governorate and current-status filters are represented in the proposal.
- Cancellation, deletion, refunds and arbitrary edits are rejected.

## Command resolver
The deterministic command resolver produces proposal-only output. It does not connect to Firebase, the Store API, a Worker, or merchant data. It never claims an action was completed.

## Server execution boundary
The separate executor is dependency-injected and server-only:
1. Verify the Firebase ID token and derive tenant UID from the verified identity.
2. Require an active merchant account.
3. Verify an opaque signed proposal token and bind it to the authenticated actor.
4. Resolve exact records within the verified tenant only.
5. Reject ambiguous targets, cross-tenant records, unsupported or illegal status transitions, and batches over 100.
6. Commit status changes and audit event atomically with expected-old-status checks and request idempotency.
7. Reread persisted records and report success only after verification.

Audit events include request ID, tenant UID, actor UID, record type, record IDs, old/new statuses, affected count and timestamp.

## Not connected
No HTTP route, Firebase Admin/REST adapter, Firestore read/write, Store API modification, Worker binding, secret, or production deployment is included. The executor uses injected adapters and mocked test adapters only. The production adapter must satisfy SERVER_INTEGRATION_CONTRACT.md and be independently reviewed before integration.

## Tests
Run all Smart Actions suites:

```sh
node --experimental-default-type=module --test assistant-v2/smart-actions/*.test.js
```
