# Smart Actions V2 — command contract

This first milestone is a deterministic command resolver only. It does not connect to Firebase, the Store API, a Worker, or merchant data.

## Supported scope

- Order and invoice status changes only. Invoice statuses are limited to paid/unpaid/pending; order statuses are limited to new/processing/shipped/delivered.
- Target status must match exactly one allow-listed status.
- Target must be one named customer or an explicitly bounded collection (for example, all invoices).
- Optional exact customer, governorate and current-status filters are represented in the proposal.
- Cancellation, deletion, refunds and arbitrary edits are rejected.

## Safety properties

Every accepted result is a proposal with `executionAllowed: false`. This module does not resolve database records, infer merchant identity, authorize an actor, write data, or claim that an action was completed.

A future server executor must independently:
1. Verify the Firebase ID token and derive the merchant UID from that token.
2. Validate the actor's active merchant authorization.
3. Resolve records within that UID only and enforce a maximum affected-record count.
4. Reject ambiguous names and stale/current-status mismatches.
5. Apply only server-side allow-listed transitions with concurrency control and idempotency.
6. Verify persisted status after the write.
7. Append an audit event with actor UID, tenant UID, record type/ID, old/new status, timestamp, request summary and verification result.
8. Return exact affected, skipped and rejected counts.

Never accept a client-provided UID as an authorization boundary. Do not reuse the public customer-link checkout route for assistant actions.

## Test

Run:

```sh
node --experimental-default-type=module --test assistant-v2/smart-actions/command.test.js
```


Regression coverage includes overlapping Arabic status phrases, governorate names, explicit current-status filters, and proposal-only enforcement. Current-status extraction stops before the requested destination status.
