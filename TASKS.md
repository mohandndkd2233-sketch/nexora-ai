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
- [x] Dashboard and navigation.
- [x] Orders: create, edit/status flow, multi-product data and cloud sync.
- [x] Products and inventory.
- [x] Permanent product image upload service (8 MB current limit).
- [x] Invoices: create from orders, list/status/print foundation.
- [x] Customer profiles derived from orders, including cross-format Egyptian phone normalization and cloud refresh.
- [x] Customer order links and merchant store settings.
- [x] Public storefront, cart and checkout.
- [x] Transactional stock decrement after successful storefront order.
- [x] Expense recording in Firestore, scoped by merchant UID.
- [x] Reports and analytics foundation.
- [ ] Finance and reports: final live-data audit remains open; code review corrections committed (business-date filtering, frozen item-cost snapshots, and missing-cost visibility).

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
- [ ] WhatsApp Intelligence: multiple customer/order separation, variants, product matching, conflicts and clarification.
- [ ] Profit Guardian with transparent costs, expenses and margin warnings.
- [ ] Order Guardian for incomplete, duplicate-looking and delayed orders.
- [ ] Smart Inventory for low stock, slow movers and reorder suggestions.
- [ ] Customer Intelligence and tenant-scoped Business Memory.
- [ ] Governorate Intelligence based on sufficient delivery/sales data.
- [ ] Smart Forecast with assumptions and confidence limits.
- [ ] Daily Briefing.
- [ ] Smart Actions with structured preview, explicit confirmation, server authorization, idempotency and audit log.
- [ ] Automation Center with merchant-defined rules, pause/resume and execution history.
- [ ] Confirm no AI action writes directly from model output; all writes pass server-side validation.

## E. Final section 2 — Help & Support
- [x] Support chat UI foundation.
- [x] Support AI mode with anti-fabrication and no-secrets rules.
- [ ] Build grounded FAQ / searchable help articles for every active module.
- [ ] Add safe, simple diagnostic steps for common login, order, stock, invoice, storefront and AI errors.
- [ ] Add clear escalation when the system cannot verify a fix.
- [ ] Verify Firebase token → AI Worker → Store API merchant check in production.
- [ ] Test support on phone and desktop with active merchant accounts.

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
- [ ] Audit owner actions and audit-log failure behavior.
- [ ] Test finance calculations for unpaid invoices, cancelled orders, unknown costs, discounts and shipping against real merchant data (code corrections alone do not close this test).
- [ ] Test backup and restore, not just backup creation.
- [ ] Final production regression test and release checklist.

## Explicit exclusions
- [x] Standalone Shipping Management removed.
- [x] Branches & Team removed.
- [x] Standalone WhatsApp Order Import removed.
- [x] No native Android / Windows / APK build in this phase.
- [x] No paid service activation without explicit approval.

**Rule:** Do not change a checked item to Done without a real test. Update this checklist and MASTER_PLAN.md after every verified milestone.
