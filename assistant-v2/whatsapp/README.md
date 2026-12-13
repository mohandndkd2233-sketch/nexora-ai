# WhatsApp Intelligence V2 — parser foundation

This module is a deterministic, provider-free extraction baseline. It is not connected to Firebase, the Store API, an AI provider, or a deployed Worker.

## Contract

- Input is treated as untrusted text.
- WhatsApp export timestamps and sender labels are counted as metadata and excluded from customer fields.
- A sender change does not start a new order. The exported conversation stays together until an explicit order-start marker begins a new draft group.
- Customer identity fields are populated only from explicit labels.
- Product lines are retained as stated. Catalog matching is deliberately not performed.
- Missing quantities, phone, address, governorate, shipping, discount and prices remain null/unresolved.
- Every item is marked for human review.
- Output mode is always `draft_only`; this parser cannot create or update orders.

## Supported explicit syntax (initial subset)

- Label/value lines such as `اسم العميل: ...`, `رقم الموبايل: ...`, `المحافظة: ...`, `العنوان: ...`, `المنتج: ...`, `الكمية: ...`.
- Combined item lines such as `2 × قميص` or `عدد 2 من قميص`.
- WhatsApp export lines such as `[13/12/2026, 10:00] Sender: message`.

Natural-language interpretation, fuzzy catalog matching, order persistence and provider integration are intentionally out of scope for this first deterministic milestone.

## Test

Run with Node.js 20+:

```sh
node --experimental-default-type=module --test assistant-v2/whatsapp/parser.test.js
```

## Human review gate

`review.js` validates a proposed human-reviewed draft. It requires an explicit reviewer identity and confirmation, confirmed customer identity/address, a catalog product selection for every extracted item, a positive quantity, an explicit unit price, and explicit shipping/discount amounts (zero must also be supplied explicitly).

The validator always returns `persistenceAllowed: false`. It does not create an order or write to Firebase. A server-side persistence adapter must be designed separately against the verified Store API contract, with tenant authorization, idempotency, and audit logging.


Conversation grouping safety: WhatsApp sender changes do not create new orders. Only an explicit new-order marker splits drafts. Multi-sender exports are flagged and require explicit conversation review. Export headers are counted as `exportHeaderLinesIsolated`.
