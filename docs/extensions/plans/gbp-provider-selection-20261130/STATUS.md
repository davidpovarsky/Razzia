# Additional GBP provider selection — 30 November 2026

Single owner: Codex chat 01a22d09-af12-7b43-b55f-79dc072ae9ff.
Task: https://app.asana.com/1/1219597879016953/project/1219846276680200/task/1221024190438728

Latest owner steering supersedes the original Dodo instruction: stop Dodo and
find a provider supporting ordinary games. Israeli merchant eligibility is NOT
a selection requirement when using the genuine UK business. Creem must remain;
Paddle remains integrated but cannot be treated as approved or ready for live.

No Dodo adapter, account, product, key, webhook or deployment was created.
No product code changed during this selection. The previously deployed price
display release remains da7774cf85f49ff80c034182a94f4f9f7c6dd084. Existing
Creem checkout charges remain USD; genuine GBP checkout is still unavailable.
Unapproved Studio UX branches were not integrated. No build or test was needed
or claimed for this research/documentation-only update.

## Verified official findings

- Dodo's merchant policy explicitly includes gaming environments and telecom
  services in its prohibited list. Stop implementation at the owner's request.
  https://docs.dodopayments.com/miscellaneous/merchant-acceptance
- Paddle explicitly supports ordinary games and fixed GBP prices. However, a
  fresh authenticated read of the connected live account returned onboarding
  pending and domain action_required. It is not an available live solution.
  https://www.paddle.com/try-paddle-for-games
  https://developer.paddle.com/api-reference/prices/create-price/
- Stripe explicitly markets payments for games, supports UK merchant accounts,
  and supports fixed one-time prices using a stored amount and currency=gbp.
  This is the recommended next candidate for the UK business. Eligibility is
  not a claim that Tadazz's particular Stripe account has been approved.
  https://stripe.com/industries/gaming
  https://stripe.com/global
  https://docs.stripe.com/currencies
  https://docs.stripe.com/api/prices/create
- Stripe's UK restrictions cover gambling and skill/chance contests with
  monetary/material prizes and entry fees promising a prize. Ordinary software
  licences are a different product; the actual Tadazz business model must be
  described accurately during onboarding, without a promise of acceptance.
  https://stripe.com/gb/legal/restricted-businesses
- FastSpring also explicitly supports game licences and offers a Merchant of
  Record service. It remains a secondary candidate; full fixed-GBP configuration
  and particular merchant onboarding readiness were not established here.
  https://fastspring.com/blog/merchant-of-record-for-mobile-games-what-it-is-and-why-you-need-one/

The existing browser reached Stripe's sign-in page, not an authenticated
dashboard. No credentials were entered, account created or agreement accepted.
Next owner input is the UK Stripe account to connect (or approval of a different
provider choice). The integration acceptance requirements remain: a second
provider alongside Creem/Paddle, exact GBP 45/65/80/125, sandbox first, signed
idempotent webhooks, canonical server-side payment checks, one-time fulfilment,
refund/failure/cancellation coverage, Creem regression, gated live routing and
safe coordinated deployment. No real payment is authorized.
