# Gemini synthetic WhatsApp adapter

This is an isolated experimental adapter for the Gemini Developer API.

## Model and cost

- Default model: `gemini-2.5-flash-lite`.
- The Gemini API has a free tier with limited model availability and request limits.
- Google's published pricing states that content submitted on the free tier may be used to improve Google products. Do not send real merchant/customer conversations or personal data through this free-tier adapter.

## Strict safety gate

The function accepts only calls explicitly marked `dataClassification: "synthetic"`. All other classifications are rejected before any network request. This is deliberate, not a production privacy control.

## Output limits

The model can suggest only:
- exact product wording copied from the supplied synthetic text;
- numeric quantity only when the number is present in the evidence;
- unresolved ambiguity notes.

It cannot return catalog matches, prices, customer identity, phone numbers, addresses, shipping, or discounts. Evidence is checked locally against the exact input. Results always have `persistenceAllowed: false`.

## Configuration

Set `GEMINI_API_KEY` as a secret in a non-production test environment. Optionally set `GEMINI_MODEL`. Never commit API keys.

## Tests

Run:

```bash
node --experimental-default-type=module --test assistant-v2/providers/gemini.test.js
```

Tests mock the provider network call; no API key or live request is required.
