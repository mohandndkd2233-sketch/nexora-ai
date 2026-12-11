# NEXORA AI — Session Handoff
**Last updated:** 11 December 2026

## Resume here first
Read `MASTER_PLAN.md` and `TASKS.md`. Older handoff notes saying "initial foundation only" are obsolete.

## Current confirmed state
- Main app repository: `mohandndkd2233-sketch/NEXORA-`.
- AI Worker / storefront repository: `mohandndkd2233-sketch/nexora-ai`.
- Store API repository: `mohandndkd2233-sketch/nexora-store-api`.
- Firebase project: `nexora-ai-644b`.
- Owner dashboard: `https://nexora-owner-control.pages.dev/`.
- Owner email: `riifabrizio106@gmail.com`.
- Existing merchant `am9227862@gmail.com` still has its original UID and merchant data. The user confirmed that orders, products, invoices and other data display normally after the role separation.
- Test merchant `mohandndkd2233@gmail.com` remains independent.

## Recent verified deployment / fix
- Store API commit `9e84ec69`: owner authorization now matches the designated owner email without requiring the emailVerified flag. User confirmed owner account list appeared after deployment.
- Owner dashboard and merchant role separation were tested successfully.
- Main app UI polish commits:
  - `8414f96c` — dashboard shortcuts and current AI status copy.
  - `0bba0095` — Products and Finance dashboard card navigation.
  - `8642ef4e` — keyboard focus and reduced-motion CSS.
  - `f246566e` — account page brand palette alignment.
- These main-app commits are in GitHub; deployment status must be checked before assuming the live site contains them.

## Audit findings to preserve
- Main app uses Firebase compat 10.12.2.
- `user-service.js` and `store-profile.js` use modular Firebase 13.4 imports and may be legacy/separate; verify references before changing or deleting.
- `whatsapp-engine.js` and `whatsapp-ui.js` exist but are not loaded by the active `index.html`; active order parsing currently runs through the main AI parser.
- Finance is dynamically mounted by `finance.js`; it does not need a static `#finance` section in `index.html`.
- Invoice deletion now uses a Firestore transaction to verify ownership of both invoice and linked order, mark the order as intentionally invoice-deleted, and prevent the recovery routine from recreating it. Finance and reports exist. Latest code review fixes: report range now prioritizes business date, report cost uses `order.items[].costUnit`, and unknown-cost units are visible; finance date default uses local calendar date and Arabic currency formatting. Customer refresh now pulls cloud orders and phone grouping normalizes Egyptian prefixes. JavaScript syntax checks passed; live merchant-data verification is still required.
- Support chat and AI mode exist, but a prior live test returned a merchant-authentication failure. Re-test the complete auth path; do not claim support is production-ready until it passes.
- Business Brain currently performs read-only analysis. Smart Actions and automation writes are not implemented.

## Immediate next actions
1. Publish/deploy the latest main-app commits and test Finance, Reports, Customers and Invoices in a real active merchant session.
2. Audit finance/report calculations against real data: unpaid/paid/cancelled invoices, expense dates, unknown product costs, discounts, shipping and date ranges.
3. Verify invoice print/PDF/Excel and customer history/refresh on phone and desktop.
4. Complete the support knowledge base and live authenticated support test.
5. Expand the Smart Assistant in the order defined in MASTER_PLAN.md, with read-only intelligence first and confirmed/audited actions only after preview.
6. Update MASTER_PLAN.md and TASKS.md after each real test.

## Working style / constraints
- Egyptian Arabic explanations and short phone-friendly steps.
- Avoid huge full-file copy/paste instructions; inspect and edit GitHub files directly where possible.
- Preserve working features and merchant data. No UID changes or data migration for owner/merchant role separation.
- No native apps and no paid services without explicit approval.
- Never mark an untested feature complete.
