# AIONARCH Assistant V3 — foundation

This is a clean, isolated command-understanding layer. It does not write to Firestore and does not execute actions.

## Boundaries
- Parse Egyptian Arabic conversational commands into a validated, reviewable plan.
- Never invent record IDs, prices, quantities, names, or missing values.
- Unknown or ambiguous wording returns a natural Arabic clarification.
- Destructive operations are marked as requiring confirmation.
- Clear invoice payment-status changes can be marked as eligible for direct execution only after the authenticated Store API validates the target and records an audit event.
- WhatsApp extraction remains a separate product flow and is not imported into this assistant.

## Files
- `lexicon/verbs.json`: colloquial verb variants.
- `lexicon/sections.json`: app sections and entity aliases.
- `lexicon/patterns.json`: statuses, filters, context-sensitive verbs.
- `index.js`: normalization and deterministic first-pass planner.
- `worker.js`: stateless plan endpoint; no database writes.

This branch is not production and must not be deployed until authenticated API execution, frontend integration, and regression tests are complete.
