

## 13. Assistant V2 unified integration — 2026-12-13

**Consolidation review:** PR #19 — https://github.com/mohandndkd2233-sketch/nexora-ai/pull/19
**Branch:** feat/assistant-v2-unified-integration

- WhatsApp V2 deterministic parser and mandatory review validator are included in the consolidated review target. Export sender/timestamp metadata is isolated; unknown product catalog matches, prices, shipping and discounts are not guessed.
- `assistant-v2/integration/index.js` provides one facade for WhatsApp draft/review and Smart Actions command execution.
- WhatsApp review remains strictly draft-only. Even a complete human review returns `persistenceAllowed: false`; no order creation or inventory mutation is connected.
- Smart Actions flow resolves an explicit command, requests a server-issued signed proposal token, verifies Firebase identity through trusted adapters, checks active merchant account, resolves records within the authenticated tenant, atomically commits status plus audit through an adapter, and verifies persisted state.
- `assistant-v2/integration/index.test.js` covers the combined flow using synthetic fixtures and fake adapters. The workflow is `.github/workflows/assistant-v2-unified-integration.yml`.
- Gemini remains a separate synthetic-only experiment. Do not send real customer WhatsApp data through its free tier.

**Not production-ready:** no Firebase Admin adapter, live HTTP route, Firestore transaction adapter, WhatsApp order persistence, UI connection, API secret, Worker deployment or production data write has been added. The Store API public customer checkout route is not a substitute for authenticated merchant assistant endpoints. Do not merge or deploy until the real server adapters are implemented and reviewed.

**Release gate:** verify PR #19 checks; implement and independently review the authenticated Store API/Worker adapters for WhatsApp approved-order persistence and Smart Actions; then perform test-tenant end-to-end verification before considering production rollout.
