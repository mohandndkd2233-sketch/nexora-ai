# NEXORA AI
## Intelligent Business Operating System

NEXORA AI is an Arabic-first, responsive web operating system for Egyptian merchants. It combines order and inventory management, invoices, finance, customer intelligence, a public storefront, and AI-assisted business operations.

### Product identity
- Arabic RTL; responsive phone and desktop web.
- Premium dark navy and gold design.
- Firebase Authentication and Firestore.
- Cloudflare Workers / Workers AI for APIs and AI.
- Merchant data is isolated by Firebase UID.
- AI writes require explicit human approval; no paid services without approval.

### Current platform
- Dashboard, orders, products and inventory.
- Customers, finance and invoices.
- Reports and analytics.
- Customer order links and public storefront checkout.
- Separate owner control center for merchant approvals.
- AI order extraction and a read-only Business Brain foundation.
- Help & Support chat foundation; final production test and knowledge base remain.

### Final delivery focus
1. Complete the **NEXORA Smart Assistant**: Business Brain, WhatsApp Intelligence, Smart Actions, Profit Guardian, Order Guardian, Smart Inventory, Customer Intelligence/Memory, Governorate Intelligence, Smart Forecast, Daily Briefing and Automation Center.
2. Complete **Help & Support**: grounded FAQ, step-by-step Arabic support, safe diagnostics and escalation.

### Canonical project documents
- [MASTER_PLAN.md](MASTER_PLAN.md) — full product decisions, architecture, completed work and remaining roadmap.
- [PROJECT_MAP.md](PROJECT_MAP.md) — current system map.
- [TASKS.md](TASKS.md) — live completion checklist.
- [SESSION_HANDOFF.md](SESSION_HANDOFF.md) — exact next resume point.

**Recovery deployment:** The isolated `nexora-ai-engine-test` Worker uses `worker.js` via `wrangler.jsonc`, with `AI` and `STORE_API` bindings. This branch is the dedicated recovery/test target; do not deploy it over production until verified.

**Important:** Older documents describing NEXORA AI as an initial skeleton are obsolete. Always use MASTER_PLAN.md as the source of truth.
