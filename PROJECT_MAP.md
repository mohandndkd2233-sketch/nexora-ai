> **Assistant V2 integration — 14 Dec 2026:** The reviewed WhatsApp + Smart Actions merchant UI is now merged into the main NEXORA merchant app (main repo commit `b553cbae61154fc80f91b18f22129113f5513ac4`) and Cloudflare Pages production build checks passed. The existing Business Brain and legacy assistant modules were preserved; the new V2 panel is embedded inside the existing assistant page. The main app also now includes the restored Settings page and repaired account-page deep links (main repo commit `7d31386172c86599bbe207ecdec82973a784ef3c`); settings remain browser-local per user. The Store API Assistant V2 backend is merged at `1dd1ef7e49d29a3c18244fee5361e288db6dc2a8`, and its Cloudflare Workers production build check passed.
>
> **WhatsApp release behavior:** deterministic extraction isolates WhatsApp sender/export metadata; product mapping and final confirmation are manual. The authenticated Store API independently checks active merchant identity, catalog ownership, current price, stock, variants and configured shipping; it creates the order, decrements inventory and writes the idempotency ledger + audit event atomically. Stable request IDs protect retries. Positive discounts are intentionally blocked because this route does not support discount application.
>
> **Smart Actions release behavior:** the V2 panel loads only the current merchant's records and sends explicit record IDs + requested status to the authenticated Store API. The API enforces tenant ownership, allowed status transitions, atomic status/audit writes and read-back verification. The V2 panel currently operates on one selected record per action; broad filter-based bulk commands and full authenticated merchant end-to-end acceptance remain release gates. Cancellation, deletion and refunds remain unsupported.
>
> **Important verification boundary:** syntax, parser/review/UI regression workflows and Cloudflare production build checks passed. These do not prove a real merchant session, Firestore transaction behavior against live data, invoice status vocabulary, or a complete order-to-invoice workflow. Do not claim full product completion until those controlled end-to-end checks pass. No live merchant records were changed during this integration.
>
> **Separate Assistant V2 Worker:** `nexora-assistant-v2` remains a separately deployed authenticated draft/review + command-resolution facade. The merchant V2 UI's order/status writes use the Store API routes; do not treat the facade's successful Worker build as proof of order persistence.
>
> **Cost and data safety:** keep the current free/low-cost architecture; do not send real customer conversations to synthetic-only/free-tier AI experiments. Never place secrets, service-account credentials or tokens in this document.
>
> **Main application audit — 14 Dec 2026:** Audited the production entry page and section wiring for Dashboard, Orders, Products, Customers, Customer Links, Finance, Invoices, Reports, Support, Settings, and Assistant. Fixed two live integration defects in main repo commit `a530ec60f261898cdd6db397433b9b9dbc7f6246`: Settings previously looked for the wrong Firebase Auth global (`firebaseAuth` instead of `nexoraAuth`), and Assistant V2 was loaded twice while its Store API base URL was initialized after the script. Settings now uses the current Firebase session and refreshes on auth changes; Assistant V2 loads once, after its production API URL is set. Cache-busting versions were refreshed.
>
> **Validation:** Main frontend JavaScript syntax, Assistant V2 UI/review tests, Assistant V2 client syntax, page/navigation regression tests, and Cloudflare Pages preview checks for both `nexora` and `nexora-owner-control` all passed before merge. Production Pages deployment checks are being verified after merge.
>
> **Known limitation:** Settings are still stored per merchant in the current browser's localStorage; they are not yet synchronized across devices through Firestore. Static/CI checks do not replace authenticated merchant end-to-end testing of live order creation, stock decrement, invoice status transitions, printing/export, and support ticket lifecycle.
>
# NEXORA AI — Complete Project Map

> **Legacy assistant retirement (13 Dec 2026):** The legacy assistant UI and source were removed from the main app and AI repository. The user confirmed that both legacy Cloudflare Workers (`nexora-ai-engine` and `nexora-ai-engine-test`) were deleted. The replacement assistant is being designed on `feat/assistant-v2-foundation`; no replacement Worker is deployed. Storefront files are preserved.
**Last reviewed:** 11 December 2026  
**Canonical product decisions:** [MASTER_PLAN.md](MASTER_PLAN.md)  
**Release checklist:** [TASKS.md](TASKS.md)  
**Resume instructions:** [SESSION_HANDOFF.md](SESSION_HANDOFF.md)

## 1. Product identity
- **Product:** NEXORA AI | Intelligent Business Operating System.
- **Platform:** responsive web app for phone and desktop browsers; no native APK/Windows app in this phase.
- **Audience:** Egyptian merchants; Arabic-first, RTL.
- **Visual system:** dark navy #070d1b, deep panels #0c1528 / #101b30, gold #e9ae36, cyan/blue actions, teal success and red destructive actions.
- **Cost rule:** use existing free/low-cost infrastructure; no paid service or paid AI API without explicit approval.
- **Tenant rule:** every merchant-owned record is scoped to Firebase UID. Never migrate/merge UIDs to change roles.

## 2. Repositories and deployed services

| Layer | Repository / deployment | Main responsibility |
|---|---|---|
| Merchant web app | mohandndkd2233-sketch/NEXORA- | Main RTL dashboard, login, orders, products, customers, invoices, finance, reports, customer links and help center |
| Assistant foundation + storefront | mohandndkd2233-sketch/nexora-ai | V2 architecture plan on `feat/assistant-v2-foundation`; public storefront source under /storefront is preserved |
| Store API | mohandndkd2233-sketch/nexora-store-api | Authenticated merchant APIs, store profile, public checkout, stock transactions, owner APIs and support ticket APIs |
| Owner dashboard | https://nexora-owner-control.pages.dev/ | Separate owner access, merchant activation/suspension and support inbox; owner UI is in the main repo under owner/index.html, owner.html, owner/app.js and owner/style.css |
| Main Pages app | https://nexora-7pe.pages.dev/ | Merchant web app deployment |
| AI Worker | Deleted by user from Cloudflare (legacy production and test Workers) | No replacement assistant Worker is deployed yet |
| Store API Worker | https://nexora-store-api.am9227862.workers.dev/ | Merchant/store APIs and protected owner operations; source version 2.5.2 / NX-STORE-API-011 in GitHub, deployment not yet confirmed |
| Storefront Worker | https://nexora-storefront.am9227862.workers.dev/ | Public customer storefront and cart |
| Image service | https://nexora-image-service.am9227862.workers.dev/ | Permanent product image upload; current limit 8 MB. Its worker source is not present in the three reviewed repositories, so server-side authorization and deletion ownership still need a source-level review. |
| Firebase | Project nexora-ai-644b | Firebase Authentication and Cloud Firestore |

## 3. High-level architecture

```mermaid
flowchart TD
  M[Merchant phone / desktop browser] --> APP[Main NEXORA web app]
  APP --> AUTH[Firebase Authentication]
  APP --> DB[Cloud Firestore]
  APP --> API[Store API Worker]
  APP --> IMG[Image Service Worker]
  C[Customer browser] --> SF[Public Storefront Worker]
  SF --> API
  API --> AUTH
  API --> DB
  OWNER[Owner dashboard] --> API
  API --> DB
```

## 4. Main app loading
- index.html is the active merchant app entry point.
- Firebase compat SDK 10.12.2 loads before the app modules.
- Active modules are loaded from the bottom of index.html: script.js, customers.js, auth.js, support.js, header-actions.js, invoices.js, customer-links.js, products.js, finance.js and reports.js.
- Stylesheets: style.css, invoices.css, customer-links.css, products.css, customers.css, ui-system.css.
- account.html is a separate merchant store/account settings page.
- Some modules mount their sections dynamically; a missing static section in index.html does not by itself mean a module is absent.

## 5. Main app module map

| Module | Primary files | Main data / responsibility |
|---|---|---|
| Authentication and dashboard | index.html, auth.js, script.js, firebase-config.js | Login, registration, password reset, active-account gate, navigation and overview |
| Orders | script.js | Order creation, edits/statuses, customer/address fields, local cache, cloud sync and delete queue |
| Products & inventory | products.html, products.js, products.css | Catalog, prices, optional purchase cost, stock, categories, images, active/featured |
| Customers | customers.js, customers.css | Customer profiles derived from the current merchant's orders |
| Customer links | customer-links.js, customer-links.css | Merchant store settings and public order link |
| Store/account settings | account.html | Merchant profile and store settings |
| Invoices | invoices.js, invoices.css | Invoice creation from orders, listing, status, print/PDF/Excel flows |
| Finance | finance.js | Merchant-scoped expense records and financial summaries |
| Reports | reports.js | Sales, expenses, cost and estimated-profit reporting |
| Help & Support | support.js, support markup in index.html, support styles in style.css | Knowledge search, FAQs, support tickets, diagnostics, updates and feedback |
| Unified UI | ui-system.css plus module styles | Shared buttons, fields, focus and responsive design |

## 6. Assistant V2 foundation
- Legacy assistant UI/source and both legacy Cloudflare Workers were removed.
- V2 scope is exactly four modules: Business Brain, WhatsApp Intelligence, Smart Actions, and Forecast & Alerts.
- WhatsApp Intelligence and Smart Actions are the first two build priorities; WhatsApp creates reviewable drafts only, while Smart Actions initially supports authorized status changes with verification and audit.
- The architecture contract is documented in [ASSISTANT_V2_PLAN.md](ASSISTANT_V2_PLAN.md).
- No AI provider is connected and no replacement Worker is deployed.
- Storefront source lives under `storefront/` and remains untouched; it calls the Store API for public store data and checkout.

## 7. Store API route map

| Route | Access | Purpose |
|---|---|---|
| GET /health | Public health check | Confirms API and Firestore availability |
| GET /merchant/me | Active merchant bearer token | Validates merchant and returns store profile |
| POST /merchant/store | Authenticated merchant | Save merchant store settings |
| GET /store/{slug} | Public | Read active public store and available products |
| POST /store/{slug}/orders | Public checkout | Validate products/stock and create order |
| GET /owner/accounts | Server-authorized owner | List merchant accounts |
| POST /owner/account-status | Server-authorized owner | Activate/suspend merchant account |
| GET /merchant/support/tickets | Active merchant | List only tickets belonging to authenticated UID |
| POST /merchant/support/tickets | Active merchant | Create a support ticket |
| POST /merchant/support/feedback | Active merchant | Save support rating/feedback |
| GET /owner/support/tickets | Server-authorized owner | List support tickets for owner review |
| POST /owner/support/ticket-update | Server-authorized owner | Change ticket status and add owner reply |
| GET /owner/support/feedback | Server-authorized owner | Review submitted feedback |

Owner verification is server-side and separate from merchant membership. Owner UI is connected to the new support routes.

## 8. Firestore data map

| Collection / document | Ownership / use |
|---|---|
| users/{uid} | Merchant account identity and activation status |
| orders | Orders; merchant records include userId |
| products | Catalog and stock; merchant records include userId |
| invoices | Invoices linked to orders and scoped by userId |
| expenses | Expense records scoped by userId |
| merchantStores/{uid} | One store profile per merchant UID |
| storeSlugs/{slug} | Public slug-to-merchant mapping |
| supportTickets | Support cases; userId is assigned from verified token, never trusted from request body |
| supportFeedback | Merchant feedback; userId assigned server-side |
| ownerAuditLogs | Owner actions and support ticket status updates |

Never place API secrets, service-account credentials, tokens or passwords in this document. Never trust a client-supplied userId for ownership.

## 9. Core data flows

### Merchant login
1. Merchant signs in through Firebase Authentication.
2. Main app loads the authenticated user and checks active-account status.
3. Store API verifies Firebase ID tokens server-side. The future assistant service must also verify tokens server-side before accessing merchant-scoped data.
4. Merchant queries and writes are scoped by that authenticated UID.

### Public customer order
1. Customer opens /store/{slug} on the storefront.
2. Storefront requests public store information from Store API.
3. Customer submits checkout to POST /store/{slug}/orders.
4. Store API resolves the slug to an active merchant, validates each product belongs to that UID, checks stock, and uses a Firestore transaction to create the order and decrement stock.
5. Merchant app loads the resulting order; invoice integration creates/loads the linked invoice.

### Support ticket
1. Active merchant submits a ticket from Help & Support.
2. Main app sends Firebase ID token to Store API.
3. API derives UID from the verified token, checks active account, and stores ticket under supportTickets.
4. Merchant list endpoint filters by that UID only.
5. Owner-only endpoints allow the authorized owner to review tickets, change status and send a reply. The owner dashboard UI is implemented in owner/index.html and owner.html and is wired through owner/app.js; live verification remains pending.

## 10. Security boundaries
- Merchant data separation is by Firebase UID, not email or display name.
- Public store routes expose only active store information and available product fields; they do not expose purchase costs or merchant-only records.
- Public order input cannot choose the merchant UID; slug lookup determines the owner.
- Store API owner endpoints use a separate server-side owner verifier.
- AI-generated text is untrusted data and is never a database write command.
- Support ticket content is rendered with DOM textContent, not injected as HTML.
- Do not request or store passwords, OTPs, API keys, payment credentials or full card data in support tickets.
- Never claim a static syntax check is equivalent to a live integration test.

## 11. Legacy / caution files
- whatsapp-engine.js and whatsapp-ui.js are not loaded by active index.html; WhatsApp order parsing currently uses the active main AI parser.
- store-profile.js, invoices-print.js, user-service.js, inventory-add.js and other legacy files must not be loaded/deleted without checking references and Firebase SDK/schema differences.
- Shipping-rate settings remain for storefront checkout; standalone Shipping Management is out of scope.
- Branches & Team and standalone WhatsApp Order Import are removed from scope.
- Do not delete files merely because they are not referenced by the active HTML; verify worker/deployment roots and other entry points first.

## 12. Deployment map and release gates
- Main app: GitHub main repo → Cloudflare Pages project nexora.
- Legacy AI engine: source retired and both legacy Cloudflare Workers confirmed deleted by the user; V2 replacement is not deployed.
- Store API: nexora-store-api repo → Cloudflare Worker nexora-store-api using Wrangler.
- Storefront: nexora-ai/storefront/ → Cloudflare Worker nexora-storefront.
- Owner console: separate Cloudflare Pages deployment; its source files are in the main app repository at owner/index.html, owner.html, owner/app.js and owner/style.css.
- A GitHub commit is not a production deployment. Confirm the active Cloudflare deployment/version after each publish.

### Open production checks
1. Deploy and test the latest Help & Support UI and Store API support routes.
2. Verify owner dashboard support ticket and feedback workflows after deployment.
4. Test ticket creation, merchant-only ticket listing, owner reply and status update with two separate merchants.
5. Test Help & Support layout on phone and desktop.
6. Visually test invoice PDF export (three equal invoices per page) and all print/export flows.
7. Audit finance/report calculations with real merchant data.
8. Review Firebase security rules and test tenant isolation across every collection/API route.
9. Test backup restoration and final regression before release.
10. Add and verify abuse protection for public checkout (rate limiting or equivalent) before exposing the public order endpoint broadly.
11. Add per-merchant AI usage limits/rate controls to protect the no-surprise-cost requirement.
12. Review the deployed image-service worker source and verify that upload/delete operations are bound to the authenticated merchant.
13. Decide and implement the stock deduction/reservation rule for manual and WhatsApp-approved orders; only public storefront checkout currently decrements stock.
14. Define order-edit behavior for linked invoices, especially paid invoices; current order editing does not automatically reconcile an existing invoice.

**Current status:** support center and Store API support endpoints are committed to GitHub, but they are not yet deployed or production-verified. Store API source is now 2.5.2 / NX-STORE-API-011; customer-link orders now freeze the product purchase cost (`costUnit`) inside each order for profitability reporting. Public checkout decrements stock transactionally at order creation, but cancellation/deletion/editing does not yet reconcile stock; manual and AI-approved orders do not yet adjust stock. Editing an order does not automatically update its linked invoice. These inventory and invoice-consistency gaps remain release checks and must not be described as completed.

## Assistant Center rebuild — isolated work (2026-12-14)
- Rebuild branch: `rebuild/assistant-v3-2026-12-13`; no production deployment or merge.
- Confirmed the previous `error code: 1042` was caused by a public fetch from Assistant V2 to another Worker in the same Cloudflare account/zone. Replaced that call with `env.STORE_API.fetch(...)` and declared the `STORE_API` service binding to `nexora-store-api` in the root `wrangler.toml`.
- This service-binding change is committed but still requires a Cloudflare preview/deployment smoke test. Do not claim production auth is fixed until the binding appears in `/health` and an authenticated merchant request succeeds.
- WhatsApp integration contract is now rendered from `orders[].draft` and `orders[].review`; sender/timestamp metadata is shown separately and never mapped to customer identity.
- Parser now preserves sender metadata even when the first timestamped message contains only the order-start marker.
- Smart Actions resolver now separates an explicit source status from the destination after `إلى`, and strips the destination status from a trailing customer filter.
- Automated isolated Node tests: 6 passed, 0 failed (WhatsApp metadata separation, unknown values remain unknown, multi-sender review, exact customer extraction, source/destination status separation, forbidden/ambiguous command rejection).
- Smart Actions execution remains intentionally NOT wired to a server route. Current UI still invokes browser Firestore adapters; the next milestone is trusted tenant-scoped server resolution, atomic status+audit commit, idempotency and persisted-state verification. Do not advertise server-authoritative execution yet.
