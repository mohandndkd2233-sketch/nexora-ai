# WhatsApp V2 — Store API Integration Contract Review

## Verified existing order contract

Reviewed from `mohandndkd2233-sketch/nexora-store-api/worker.js` on `main`.

The existing route is the public storefront endpoint:

- `POST /store/{slug}/orders`
- It resolves the merchant from the public store slug, not from an authenticated merchant Firebase ID token.
- Required customer fields: `name` or `customerName`, `phone`, `governorate`, and `address`.
- Optional customer fields: `area`, `note`.
- Each item requires `productId` and positive integer `quantity`; optional `color` and `size`.
- Product IDs, current prices, stock, variants, shipping rates, totals and inventory changes are validated/calculated server-side.
- The endpoint creates an `orders/{orderId}` record with `source: "customer-link"`, initial status `new`, and atomically decrements stock.
- Shipping is taken from the merchant store's configured rate for the submitted governorate. This route does not accept a caller-supplied shipping amount or discount.

## Integration gap

This route is not an acceptable persistence target for WhatsApp Intelligence:

1. It is intended for public customer-link submissions, not a merchant-authenticated assistant workflow.
2. It cannot express a human-reviewed draft state or preserve a review/audit actor.
3. It derives shipping from configured rates and does not support an explicitly reviewed discount.
4. Calling it from the assistant would mislabel WhatsApp orders as `customer-link` and bypass the intended merchant review workflow.

## Required separate API design — not implemented

Before any persistence is enabled, design a dedicated merchant-authenticated route, for example:

- `POST /merchant/assistant/orders/drafts/commit`

Minimum requirements:

- Verify Firebase ID token server-side and derive tenant UID only from the verified identity.
- Require an explicit human confirmation, reviewer identity from the verified session, and a reviewed draft payload.
- Re-read every product by ID and enforce merchant ownership, active state, stock, variant validity, and current server price.
- Require explicit handling for shipping and discount; do not infer zero. Define whether shipping must match merchant rates or whether an authorized override is allowed.
- Use Firestore transaction semantics for stock checks, inventory decrement, order creation, and audit record creation.
- Set a distinct source such as `whatsapp-assistant`; preserve source message evidence selectively without retaining the entire transcript by default.
- Reject stale drafts, duplicate submissions, invalid quantities, missing fields, and cross-merchant product IDs.
- Return a saved order identifier and verified persisted status.
- Add tenant-isolation, authorization, idempotency, transaction-conflict, and audit tests.

## Current safety state

- Parser output is `draft_only`.
- Review validator always returns `persistenceAllowed: false`.
- No Firebase writes, Store API calls, Worker deployment, or production changes are made by the WhatsApp V2 parser.
