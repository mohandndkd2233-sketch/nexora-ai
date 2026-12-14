# WhatsApp Intelligence V2 — evidence-backed draft pipeline

## Current architecture

1. Deterministic code reads the WhatsApp export and isolates timestamps, sender labels, media/system placeholders and message bodies.
2. Explicit order markers and a timestamp gap greater than 12 hours create a new draft segment.
3. Mixed-sender segments are marked for human review and are not sent to the AI model.
4. When the Cloudflare Workers AI binding is configured, the first 10 eligible segments are sent to the configured `AI_MODEL` (default `@cf/meta/llama-3.1-8b-instruct`). The model proposes fields only.
5. Code accepts a proposed field only when its evidence is a literal substring of the message body and the value is present in that evidence. Egyptian phone numbers and numeric tokens receive additional validation.
6. Disagreements, multiple phone numbers, invalid timestamps, unsupported fields and uncertain boundaries remain unresolved for the merchant.

## Safety guarantees

- Sender names/numbers and export timestamps are metadata; they are never copied into customer identity fields.
- Media/system placeholders are excluded and counted.
- A gap greater than 12 hours starts a new draft segment.
- Mixed-sender groups are flagged; the model is skipped for them until sender-role configuration can safely distinguish merchant from customer.
- Multiple explicit customer names, phone numbers, shipping values, discounts or product prices are not silently resolved.
- The model receives message bodies only, not sender/date/time headers.
- Customer message content is untrusted data, never model instructions.
- The model cannot create or update orders. Output remains `draft_only`.
- No paid Claude fallback is enabled. If Workers AI is unavailable or returns malformed output, deterministic extraction remains available and the segment stays reviewable.
- Product catalog matching is not yet connected in this V2 path; every item requires merchant catalog selection.
- The review validator requires a confirmed merchant review, a valid Egyptian mobile number, confirmed customer/address fields, catalog product selection, positive quantity and explicit price/shipping/discount values.
- `persistenceAllowed` is always false. Draft persistence, import-hash idempotency, and approval-to-Store-API order creation remain unimplemented.

## Supported deterministic syntax

- Label/value lines such as `اسم العميل: ...`, `رقم الموبايل: ...`, `المحافظة: ...`, `العنوان: ...`, `المنتج: ...`, `الكمية: ...`, `سعر الوحدة: ...`.
- Combined item lines such as `2 × قميص` or `عدد 2 من قميص`.
- WhatsApp export lines such as `[13/12/2026, 10:00] Sender: message`.
- Arabic and Persian digits are normalized for phone and numeric validation.

## Test

Run with Node.js 20+:

```sh
node --experimental-default-type=module --test tests/assistant-v2.test.mjs
```

The CI suite covers deterministic parsing, 12-hour boundaries, media/system exclusion, Egyptian phone validation and conflicts, explicit price evidence, AI evidence gating, malformed/optional model fallback, and Smart Actions command parsing. Firestore persistence, catalog integration, two-tenant isolation and live Workers AI behavior still require separate tests.
