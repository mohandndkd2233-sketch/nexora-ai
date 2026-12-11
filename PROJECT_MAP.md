# NEXORA AI — Current Project Map
**Source of truth:** [MASTER_PLAN.md](MASTER_PLAN.md)  
**Last reviewed:** 11 December 2026

## Product
- NEXORA AI | Intelligent Business Operating System
- Responsive web only; Arabic RTL; Egyptian merchants.
- Dark navy/gold palette: `#070d1b`, `#0c1528`, `#101b30`, `#e9ae36`.

## Repositories and services
- Main merchant app: `mohandndkd2233-sketch/NEXORA-`
- AI engine + storefront assets + docs: `mohandndkd2233-sketch/nexora-ai`
- Store API: `mohandndkd2233-sketch/nexora-store-api`
- Owner Pages: `nexora-owner-control.pages.dev`
- Workers: `nexora-ai-engine`, `nexora-store-api`, `nexora-storefront`
- Firebase: `nexora-ai-644b`

## Active merchant modules
1. Dashboard
2. Orders
3. Products & Inventory
4. Customers
5. Customer Links + public storefront
6. Finance / Expenses
7. Invoices
8. Reports & Analytics
9. Store Profile / Settings
10. NEXORA Smart Assistant (foundation implemented; completion pending)
11. Help & Support (chat foundation implemented; completion pending)

## Account roles
- Owner: `riifabrizio106@gmail.com` — separate server-side owner authorization.
- Existing merchant: `am9227862@gmail.com` — preserve original UID and existing data.
- Test merchant: `mohandndkd2233@gmail.com` — independent tenant.
- Merchant registrations begin as `pending`; owner activates them.

## Completed / tested foundations
- Firebase authentication and account approval flow.
- Owner dashboard and server-protected account list/status actions.
- Orders, products, invoices and customer-link/storefront integration.
- Storefront order writes and transactional inventory decrement.
- Customers derived from the merchant's orders.
- Expense recording and reports foundations.
- AI order extraction and read-only Business Brain mode.
- Support chat UI and support AI mode.

## Removed from standalone scope
- Shipping Management.
- Branches & Team.
- Standalone WhatsApp Order Import.
Shipping-rate settings remain part of public storefront checkout. WhatsApp message understanding remains an AI capability.

## Final work
- Complete and test Smart Assistant capabilities and approval-controlled Smart Actions.
- Complete Help & Support knowledge base, safe diagnostics and live merchant-authenticated flow.
- Audit finance/report calculations, mobile UI and tenant isolation.
- Follow [TASKS.md](TASKS.md) and [SESSION_HANDOFF.md](SESSION_HANDOFF.md).
