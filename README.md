# NEXORA AI

> **Retirement notice (13 Dec 2026):** The legacy AI Worker implementation, WhatsApp parser, tests, and Wrangler entry point are removed on branch `cleanup/remove-legacy-ai-engine`. Do not deploy the legacy Worker from older commits. The existing Cloudflare Worker deployment has not been deleted by this GitHub change. The storefront source remains untouched. The replacement assistant will be designed and built separately.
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
- Legacy AI assistant source is retired on the cleanup branch; replacement implementation has not started.
- Help & Support knowledge base, diagnostics, support tickets and feedback; no AI chat.

### Final delivery focus
1. Design and build a new, focused **NEXORA Smart Assistant** from a clean implementation; do not restore the retired Worker or parser.
2. Complete **Help & Support**: grounded FAQ, step-by-step Arabic support, safe diagnostics and escalation.

### Canonical project documents
- [MASTER_PLAN.md](MASTER_PLAN.md) — full product decisions, architecture, completed work and remaining roadmap.
- [PROJECT_MAP.md](PROJECT_MAP.md) — current system map.
- [TASKS.md](TASKS.md) — live completion checklist.
- [SESSION_HANDOFF.md](SESSION_HANDOFF.md) — exact next resume point.

**Recovery deployment:** The isolated `nexora-ai-engine-test` Worker uses `worker.js` via `wrangler.jsonc`, with `AI` and `STORE_API` bindings. This branch is the dedicated recovery/test target; do not deploy it over production until verified.

**Important:** Older documents describing NEXORA AI as an initial skeleton are obsolete. Always use MASTER_PLAN.md as the source of truth.
