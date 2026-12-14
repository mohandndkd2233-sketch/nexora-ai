> **Assistant-only hardening sprint — 14 Dec 2026:** Current work is limited to WhatsApp Intelligence and Smart Actions. Work branches are isolated in the AI Worker, Store API, and main app repositories. No Production deployment or merge is authorized.
>
> **Verified from source (not equivalent to live testing):**
> - [x] Assistant V2 worker source exists on `deploy/nexora-assistant-v2`; cleanup branch is not the deployed source.
> - [x] WhatsApp review route is draft-only and deterministic; it does not persist drafts or create orders.
> - [x] Smart Actions UI calls the Store API status-update route; server verifies Firebase identity, active merchant and tenant-scoped records.
> - [x] Store API writes status and audit document atomically and rereads the audit document.
> - [ ] WhatsApp: strict 12-hour segmentation, no cross-customer merging, valid Egyptian phone conflict handling, evidence validation for every field, explicit prices/shipping/discount, media/system-line counts, catalog match states, draft persistence, import hash idempotency, approval flow through Store API.
> - [ ] Smart Actions: strict 50-record maximum, reject duplicate customer names without a unique identity, complete before/after audit metadata, verify replayed records after idempotent retries, preview/count behavior, clarification for ambiguous requests, confirmation for cancellation/deletion/other edits.
> - [ ] Add actual CI tests for the requested WhatsApp, Smart Actions, persistence, failure, and two-tenant security scenarios.
> - [ ] Verify API behavior with mocked Firestore integration tests; then run live merchant tests only after explicit release approval.
> - [ ] Open reviewable Pull Requests; do not merge or deploy until the user approves.
>
# NEXORA AI — Live Delivery Checklist
**Last reviewed:** 11 December 2026  
**Canonical details:** [MASTER_PLAN.md](MASTER_PLAN.md)

Status meanings: **Done** = implemented and tested; **Built / verify** = code exists but final end-to-end test remains; **Planned** = not implemented yet.

## A. Foundation and platform
- [x] GitHub repositories and Cloudflare services established.
- [x] Responsive Arabic RTL merchant web app.
- [x] Firebase Authentication and Firestore integration.
- [x] Pending merchant registration and owner approval.
- [x] UID-scoped merchant data rules.
- [x] Separate owner dashboard and server-side owner authorization.
- [x] Owner/new merchant separation tested; old merchant UID and data preserved.

## B. Business modules
- [x] Dashboard and navigation, including invoice/report shortcut wiring and clear order-value labels.
- [x] Orders: create, edit/status flow, multi-product data and cloud sync.
- [x] Products and inventory.
- [x] Permanent product image upload service (8 MB current limit).
- [x] Invoices: create from orders, list/status/print foundation.
- [x] Customer profiles derived from orders, including Egyptian 0020/+20/local phone normalization and cloud refresh.
- [x] Customer order links and merchant store settings.
- [x] Public storefront, cart and checkout.
- [x] Transactional stock decrement after successful storefront order.
- [x] Expense recording in Firestore, scoped by merchant UID.
- [x] Reports and analytics foundation.
- [ ] Finance and reports: final live-data audit remains open; code review corrections committed (business-date filtering, frozen item-cost snapshots, explicit unknown-cost handling, and clearer paid-vs-order-value labels).

## C. AI foundations
- [x] AI Worker with authenticated merchant access.
- [x] Multi-order extraction with Granite.
- [x] Egyptian governorate/address normalization and missing-field detection.
- [x] Review extracted orders before saving.
- [x] Read-only Business Brain mode with merchant data summary.
- [x] Support AI mode and chat UI foundation.
- [ ] Verify live AI Worker authentication from an active merchant browser session.
- [ ] Verify support and Business Brain end-to-end after deployment.

## D. Final section 1 — Smart Assistant
- [x] Business Brain read-only starting point.
- [x] WhatsApp/order extraction starting point.
- [ ] WhatsApp Intelligence: code now extracts explicit variants, separates multiple orders, flags missing fields, and suggests exact catalog matches with stock/price for human review; live test and conflict handling remain.
- [ ] Profit Guardian: code calculates collected revenue, known item costs, recorded expenses and unknown-cost counts; margin completeness and live-data validation remain.
- [ ] Order Guardian: code flags incomplete, delayed and possible duplicate-looking orders; verify thresholds and false-positive behavior on live data.
- [ ] Smart Inventory: code calculates low-stock alerts and approximate stock-cover days from recent non-cancelled order lines; slow-mover/reorder recommendations need more validation.
- [ ] Customer Intelligence: code counts repeat purchasing from merchant orders; cloud Business Memory and customer preferences/service notes remain unimplemented.
- [ ] Governorate Intelligence: code summarizes recent order demand by recorded governorate; delivery/shipping performance analysis remains.
- [ ] Smart Forecast: code provides a clearly labeled simple collected-revenue baseline; confidence bands, seasonality and stock forecasts remain.
- [ ] Daily Briefing: code generates a priority summary from Guardian metrics; scheduled delivery/automatic daily generation remains.
- [ ] Smart Actions: read-only plan/preview prompt exists; actual writes remain disabled until server authorization, idempotency, explicit confirmation and audit logging are implemented.
- [ ] Business Memory: device-local merchant-scoped notes are implemented; cloud sync, inspect/edit controls and cross-device continuity remain.
- [ ] Automation Center: device-local paused rule drafts are implemented; server execution, pause/resume controls and execution history remain.
- [ ] Confirm no AI action writes directly from model output; all writes pass server-side validation.

## E. Final section 2 — Help & Support
- [x] Searchable knowledge base and FAQ UI for active merchant modules.
- [x] AI support chat integrated into the help center.
- [x] Merchant support ticket create/list API with authenticated UID scoping.
- [x] Merchant support feedback form and persistence API.
- [x] Safe connection diagnostics for sign-in state, Firebase client readiness and Store API health.
- [x] Owner-only ticket list/status/reply and feedback review API routes.
- [x] Owner inbox UI connected in both owner dashboard entry points.
- [ ] Deploy main app, owner Pages and Store API support changes.
- [ ] Verify Firebase token → AI Worker → Store API support flow with a real active merchant.
- [ ] Test ticket privacy, owner replies/status changes and feedback across two merchants.
- [ ] Test support on phone and desktop, including empty/error states.
- [ ] Expand and maintain the knowledge base as active modules change.

## F. Design and quality
- [x] Navy/gold design tokens in main merchant app.
- [x] Account page palette aligned with NEXORA brand.
- [x] Dashboard Products and Finance shortcuts enabled.
- [x] Stale dashboard "coming soon" AI copy corrected.
- [x] Keyboard focus-visible and reduced-motion polish.
- [x] Removed the obsolete Android APK workflow to keep the project web-only.
- [ ] Full visual smoke test on phone and desktop.
- [ ] Check all forms, tables, dialogs, navigation and empty/error states.
- [ ] Check contrast, long Arabic text wrapping and responsive storefront checkout.

## G. Security, data and release
- [x] Merchant UID isolation rules.
- [x] Owner authorization separated from merchant membership.
- [ ] Test two-merchant isolation across every collection and API route.
- [x] Owner account-status and support-ticket changes commit atomically with their audit records.
- [ ] Verify owner audit records and failure handling in live tests.
- [ ] Test finance calculations for unpaid invoices, cancelled orders, unknown costs, discounts and shipping against real merchant data (code corrections alone do not close this test).
- [ ] Test backup and restore, not just backup creation.
- [ ] Add/verify abuse protection and idempotency for public checkout before broad exposure.
- [ ] Add/verify per-merchant AI usage limits to protect the no-surprise-cost requirement.
- [ ] Review image-service Worker source and confirm upload/delete operations enforce merchant ownership.
- [ ] Decide and implement stock deduction/reservation for manual and WhatsApp-approved orders (currently only public checkout decrements stock transactionally).
- [ ] Define order-edit behavior for linked pending/paid invoices; current edits do not automatically reconcile existing invoices.
- [ ] Final production regression test and release checklist.

## Explicit exclusions
- [x] Standalone Shipping Management removed.
- [x] Branches & Team removed.
- [x] Standalone WhatsApp Order Import removed.
- [x] No native Android / Windows / APK build in this phase.
- [x] No paid service activation without explicit approval.

**Rule:** Do not change a checked item to Done without a real test. Update this checklist and MASTER_PLAN.md after every verified milestone.
