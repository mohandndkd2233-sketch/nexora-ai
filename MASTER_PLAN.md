> **Assistant hardening phase — 14 Dec 2026 (current source-of-truth update):** Work is restricted to WhatsApp Intelligence and Smart Actions. Development is isolated on `feat/assistant-hardening-2026-12-14`; no merge or production deployment is authorized by this phase. Earlier assistant checkpoints below are historical and are superseded by this current status:
> - The deployed Assistant V2 Worker source is under `assistant-v2/` on `deploy/nexora-assistant-v2`, not the cleanup branch. It verifies Firebase identity and active merchant status through the Store API service binding.
> - `POST /api/whatsapp/review` currently runs a deterministic, label-based parser and human-review validator. It is draft-only: no AI model call, no `wa_drafts`/`wa_imports` persistence, no approval endpoint, and no Store API order creation flow are wired in this V2 path.
> - `POST /api/smart-actions/resolve` returns a deterministic proposal. The merchant UI then calls the existing Store API route `POST /merchant/assistant/status-update`; this is not the signed-proposal executor contract in `assistant-v2/smart-actions/executor.js`, which remains an unwired orchestration module.
> - The Store API route already derives the merchant UID from Firebase identity, filters records by `userId`, writes status and an `assistantActionLogs` entry atomically, and rereads the audit document. The hardening branch is tightening the limit to 50, duplicate-name handling, before/after audit fields, and idempotent replay verification. These branch changes are not production-tested.
> - Invoice status changes requested clearly may execute directly, capped at 50 matching records. Cancellation, deletion, price/data edits, ambiguous customer identity, and ambiguous commands must not execute without the required clarification/confirmation.
> - Existing automated Assistant V2 tests cover parser/resolver unit cases only. Firestore integration, two-tenant isolation, rate-limit, persistence/replay, and live browser tests remain open.
> - Do not add paid Claude fallback or new secrets without explicit approval. No secrets belong in browser code.
>
# NEXORA AI — MASTER PLAN
## Intelligent Business Operating System
**Last reviewed:** 11 December 2026  
**Status:** Existing platform operational; final delivery focus is Smart Assistant and Help & Support.

This is the canonical project memory. When resuming work, read this file first, then `TASKS.md` and `SESSION_HANDOFF.md`. Do not rely on older status notes that describe the project as an initial foundation.

---

## 1. Product identity and fixed decisions

- Product: **NEXORA AI | Intelligent Business Operating System**.
- Platform: responsive web application for phone and desktop browsers. No native Android, Windows, or APK work in this phase.
- Market and language: Egyptian merchants; Arabic-first, RTL, with only necessary English technical terms.
- Visual identity: premium dark navy / black with gold accents.
  - Main background: `#070d1b`
  - Secondary background: `#0c1528`
  - Cards: `#101b30` and `#14223a`
  - Gold: `#e9ae36`; highlight gold: `#f5c75e`
  - Main text: `#f4f6fb`; muted text: `#929db2`
- Preserve working modules. Prefer targeted edits over full rewrites.
- Start with free/low-cost services. Do not enable paid services without explicit approval.
- Backups: local and cloud. Sensitive operations require explicit human review and confirmation.
- Each merchant's data must remain isolated by Firebase UID. Never move or merge merchant data to change roles.

## 2. Current architecture and repositories

| Area | Repository / service | Responsibility |
|---|---|---|
| Main merchant web app | `mohandndkd2233-sketch/NEXORA-` | RTL dashboard, auth, orders, products, customers, finance, invoices, reports, customer links, AI and support UI |
| AI engine | `mohandndkd2233-sketch/nexora-ai` | Cloudflare Worker, authenticated AI modes, public storefront assets and project documentation |
| Store API | `mohandndkd2233-sketch/nexora-store-api` | Merchant/store APIs, public checkout, inventory transaction and owner account endpoints |
| Owner dashboard | Cloudflare Pages: `nexora-owner-control.pages.dev` | Separate system-owner access and merchant approval/suspension |
| AI Worker | `nexora-ai-engine` | Order extraction, read-only business analysis and support assistant |
| Store API Worker | `nexora-store-api` | Merchant identity, store data, checkout and owner authorization |
| Storefront Worker | `nexora-storefront` | Public customer-facing store and cart |
| Firebase | Project `nexora-ai-644b` | Authentication and Firestore |
| Product images | Cloudinary image service Worker | Permanent product image upload (current app limit: 8 MB) |

The active merchant app uses Firebase compat SDK 10.12.2. Some modular SDK 13.4 files exist in the repository; treat them as legacy/separate until their use is confirmed. Do not mix SDK styles or remove those files casually.

## 3. Account model and security rules

- System owner email: `riifabrizio106@gmail.com`. The owner is authorized separately by the Store API; the owner does not need a merchant `users/{uid}` document.
- Existing merchant email: `am9227862@gmail.com`. Preserve its original UID, `users/{uid}` record, orders, invoices, products, expenses and all other merchant data.
- Test merchant: `mohandndkd2233@gmail.com`; remains an independent tenant.
- New merchant registration creates `users/{uid}` with `status: pending`; owner approval activates it.
- Merchant app access requires an existing active account.
- Firestore rules scope merchant-owned data by authenticated UID and deny unlisted access.
- Owner actions are server-authorized and audited. Owner account changes must never rewrite merchant UIDs or migrate merchant data.
- AI Worker requires a Firebase bearer token and an active merchant for merchant AI modes.
- AI may analyze and recommend. It must not claim to have changed data unless a real, authorized action has completed.

## 4. Implemented modules and verified flows

### Core application
- Responsive Arabic RTL dashboard and navigation.
- Firebase email/password sign-in, registration, password reset and pending/active account gating.
- Per-user data isolation and Firestore security rules.
- Owner control center: separate owner sign-in, merchant list, pending/active/suspended account states, server-side owner authorization and audit log.
- Owner/merchant separation was tested on 11 Dec 2026: new owner login works; old merchant account still opens and its existing data appears normally.

### Orders
- Manual order creation and order management.
- Statuses: new, processing, completed, cancelled.
- Multiple products per order, customer area/address fields.
- User-scoped local cache and cloud sync; pending delete queue.
- AI-extracted orders can be reviewed and edited before approval.
- Orders and related invoices have been tested together.

### Products and inventory
- Product catalog, price, stock, category, active/featured flags and images.
- Product images are uploaded through the image service and stored permanently; current upload limit 8 MB.
- Public storefront checkout decrements stock through a Firestore transaction. A product is made inactive when stock reaches zero.
- Stock deduction was tested successfully.

### Invoices and finance
- Invoices are created from saved orders / AI-approved orders and displayed in the invoice section. Deleting an invoice now transactionally marks its linked order as intentionally invoice-deleted, preventing the automatic recovery routine from recreating it; deletion is blocked if the linked order cannot be verified.
- Invoice status and printing/export flows exist.
- Finance section records expenses in Firestore under the authenticated merchant UID, with a user-scoped local cache.
- Finance revenue uses paid invoices. Reports distinguish collected revenue from order totals and label profit as estimated when cost data is incomplete.
- Code review improvements committed: reports now filter by the business date before record-creation timestamps, read frozen `costUnit` values from canonical order `items`, and expose the count of sold units with unknown purchase cost. Customer refresh now reloads cloud orders; Egyptian phone formats with `0`, `20`, or `0020` prefixes are normalized for grouping; last-order date no longer changes merely because an old order was edited. Finance defaults to the device's local calendar date and formats currency using Arabic locale. These changes passed JavaScript syntax checks. Finance/report calculations still require a live-data audit for unpaid invoices, cancellations, discounts, shipping and unknown costs before the modules can be marked fully verified.

### Customers and storefront
- Customer profiles are derived from the merchant's saved orders.
- Customer order links and merchant store settings are connected to the Store API.
- Public storefront displays the merchant's products and supports cart, Egyptian governorate, address and checkout fields.
- Successful public orders appear in merchant Orders and Invoices and decrement inventory transactionally.
- Store settings include shipping rates. This does not mean a standalone Shipping Management module remains in scope.

### AI foundations already present
- AI order extraction mode using Granite; supports multiple orders, Egyptian governorate/address normalization, missing-field detection and a review-before-save workflow.
- Business Brain mode using Llama 3.3 70B Fast; read-only analysis of merchant-provided summaries for orders, invoices, products, inventory and expenses.
- Support mode and a chat UI exist; the support end-to-end production flow still needs a clean live test because a previous test reported a merchant-authentication failure.
- The main AI order parser is wired in the active merchant app. Separate `whatsapp-engine.js` / `whatsapp-ui.js` files exist but are not currently included by `index.html`; treat them as legacy/unwired until deliberately reviewed.

## 5. Scope exclusions and retained capabilities

Removed as standalone modules:
- Shipping Management.
- Branches & Team.
- Standalone WhatsApp Order Import section.

Retained:
- Shipping rates needed by the public storefront checkout.
- WhatsApp Intelligence as a capability inside the AI assistant/order-understanding experience. Do not reintroduce the removed standalone import section.

## 6. Final section A — NEXORA Smart Assistant

**Implementation checkpoint — 11 December 2026 (code review only; not production-verified):**
- The active assistant UI now includes a Guardian dashboard, collected-revenue/cost/expense indicators, delayed/incomplete/possible-duplicate order checks, low-stock/stock-cover indicators, repeat-customer counts, governorate demand, a simple labeled revenue baseline, and a Daily Briefing.
- WhatsApp order extraction now preserves explicitly stated color/size/variant text and displays exact catalog matches with stock and catalog price for manual review. No catalog price is silently substituted into the order.
- Business Memory notes and Automation Center rule drafts are currently device-local and scoped by merchant UID. They are not cloud-synced; automation drafts remain paused and never execute.
- Smart Actions currently generates a read-only plan request only. No AI-driven writes are enabled.
- All changes require live testing after deployment. Do not mark these features complete until authentication, data correctness, mobile UI, and real merchant workflows pass.

The assistant is the merchant's operational business brain, not just a generic chat window. It should combine the following capabilities:

1. **Business Brain** — understand questions in natural Egyptian Arabic and analyze current tenant data.
2. **Smart Actions** — convert a request into a structured proposed action; show a preview of affected records and before/after values; execute only after explicit merchant confirmation; write an audit record; report the actual result.
3. **WhatsApp Intelligence** — understand messy WhatsApp messages, separate multiple customers/orders, extract products, quantities, prices, phone numbers, governorate and address, identify missing or conflicting fields, match products/variants where possible, and prepare drafts for review.
4. **Profit Guardian** — analyze paid revenue, known product costs, expenses, discounts and shipping; clearly mark unknown costs and estimated figures; warn about low/negative margins without inventing cost data.
5. **Order Guardian** — identify incomplete, duplicate-looking, delayed or unusual orders and explain why they need attention; do not alter orders automatically.
6. **Smart Inventory** — low-stock warnings, fast/slow movers, stock-out risk and suggested reorder quantities based only on available sales/stock history.
7. **Customer Intelligence / Customer Memory** — customer purchase history, frequency, last order, preferences and service notes, scoped to the current merchant only.
8. **Governorate Intelligence** — summarize demand, sales, shipping and delivery patterns by Egyptian governorate when enough data exists.
9. **Smart Forecast** — cautious demand/revenue/stock forecasts with date range, assumptions and confidence limitations.
10. **Daily Briefing** — concise start-of-day summary: orders needing attention, collected revenue, expenses, stock alerts, customer follow-ups and suggested priorities.
11. **Business Memory** — remember merchant-approved business preferences and decisions, with a way to inspect and correct them; never mix tenants.
12. **Automation Center** — merchant-configured rules, triggers, conditions, preview, approval policy, execution history, pause/resume and error reporting.

### Assistant safety and execution contract
- Start with read-only analysis. Separate model interpretation from deterministic business calculations.
- Never let model-generated text directly write to Firestore.
- Every write action must pass server-side schema validation, tenant/role authorization, explicit preview and confirmation, idempotency protection, and audit logging.
- High-impact actions (bulk edits, price changes, order cancellation, stock changes, invoice/financial changes) always require confirmation.
- Never expose another merchant's data. Never request passwords, verification codes, access tokens, API keys or payment credentials.
- If data is missing, ask one focused clarification or state the limitation. Do not fabricate figures or claim an action succeeded without server confirmation.

## 7. Final section B — Help & Support

**Implementation checkpoint — 11 December 2026 (GitHub code only; not deployed or live-verified):**
- Merchant help center: searchable knowledge base, FAQs, AI support chat, technical ticket form/history, safe connection diagnostics, product notes and feedback form.
- support.js keeps chat history in page memory, resets it on account changes, uses Firebase ID tokens for ticket/feedback APIs, and renders ticket content with textContent.
- Store API v2.5.2 (NX-STORE-API-011) supports merchant ticket creation/listing and feedback submission. Customer-link order creation now stores a server-read `costUnit` snapshot on each order item for profitability reporting. The API derives userId from the verified token and only permits active merchants.
- Owner-only API routes list tickets and feedback and let the owner set ticket status (new, in_progress, resolved) and send a reply. Owner actions are added to ownerAuditLogs.
- Both owner entry points (owner/index.html and owner.html) now include the support inbox and feedback review UI, wired through owner/app.js and owner/style.css.
- Diagnostics check only current sign-in, Firebase client initialization and Store API health. They do not inspect merchant business records.
- Knowledge articles and product notes are grounded in current implementation but are static content; remote article publishing is not implemented.
- **Remaining:** deploy main app, owner Pages and Store API changes; test merchant ticket create/list, owner reply/status update, feedback, AI support authentication, two-merchant privacy, phone/desktop layout and error states. Do not mark production-ready until these tests pass.

## 8. Final quality and release checklist

- Review the complete main app, owner dashboard, Store API, AI Worker and storefront against this plan.
- Verify every navigation card and sidebar link works on phone and desktop.
- Verify Arabic RTL, spacing, responsive tables, modals, forms, readable contrast, keyboard focus and reduced-motion behavior.
- Test new registration → pending → owner approval → active merchant.
- Test owner access separately from merchant access.
- Test two merchants cannot read or change each other's users, orders, invoices, products, expenses or store settings.
- Test order creation, AI order review, invoice creation, invoice status, public checkout, stock decrement and zero-stock behavior.
- Audit finance/report formulas, cancelled orders, unpaid invoices, unknown costs, expenses and date ranges.
- Test support chat and business assistant against the deployed AI Worker with a real active merchant session.
- Test all Smart Actions in preview/dry-run first; only then enable explicitly approved writes.
- Confirm backup and recovery procedures; do not claim backups work until restoration is tested.
- Do not mark a feature complete until implementation and real test both pass.

## 9. Known cleanup / review notes

- Older `README.md`, `PROJECT_MAP.md`, `TASKS.md` and `SESSION_HANDOFF.md` previously described the project as a fresh skeleton; this master plan supersedes those old statuses.
- Main dashboard had two inert module cards (Products and Finance) and a stale "coming soon" AI message. Navigation/copy were corrected in the latest main-app commits.
- Account page colors were aligned to the approved brand palette; keyboard focus and reduced-motion styles were added.
- Finance is created dynamically by its module, so it may not appear as a static section in `index.html`; this is intentional.
- The owner root page and `owner/index.html` are duplicate entry points. Keep owner email/configuration consistent if either path is deployed.
- The obsolete `.github/workflows/android.yml` APK build workflow was removed to enforce the web-only product decision.
- Legacy files present but not loaded by the active `index.html` include `inventory-add.js`, `store-profile.js`, `invoices-print.js`, `user-service.js`, `whatsapp-engine.js` and `whatsapp-ui.js`. Do not load or delete them without a separate review. In particular, `inventory-add.js` uses a different Firebase modular SDK and a `uid` product field, while the active products module uses the `userId` schema; mixing them could break tenant queries.
- `README-ORDERS-SECURITY.txt` is a historical implementation note, not the current live status.
- Static JavaScript syntax checks passed for the active main-app modules and both Worker modules; browser/Firebase runtime tests still require the live deployment.
- Do not delete apparently unused files until script references and deployment roots are checked.

## 10. Next execution order

1. Complete the final static review and record any remaining release blockers.
2. Add abuse protection for public checkout and per-merchant AI usage before broad production exposure.
3. Review the image-service Worker source and verify upload/delete ownership enforcement.
4. Define stock deduction/reservation behavior for manual and WhatsApp-approved orders, then implement it with server-side transactional validation.
5. Define how edits to existing orders reconcile pending versus paid invoices; prevent silent financial-history mismatches.
6. Deploy the reviewed app, Store API, AI Worker, storefront and owner Pages only after the release gates are addressed.
7. Run real merchant, owner, customer checkout, support, finance, invoice PDF, mobile/desktop and two-merchant isolation tests.
8. Test backup restoration and update this file and `TASKS.md` only after each verified milestone.
