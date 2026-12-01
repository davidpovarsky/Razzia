# Stripe GBP addition â€” single owner 30 November 2026

Owner explicitly selected creation of Goldy's UK Stripe account and completion
of the additional provider. Creem and Paddle remain preserved. Base product
revision da7774cf85f49ff80c034182a94f4f9f7c6dd084; preceding documentation-only
selection receipt 68af47416d00440a0410c1e3aaf7d17dfb12f214. Single owner chat
01a22d09-af12-7b43-b55f-79dc072ae9ff. No duplicate agent. Unapproved Studio UX
is excluded. No real charge is authorized.

Before upstream edits, scoped touch ledger:

- packages/socket/src/api/extensions/billing-routes.ts: add signed Stripe
  webhook and provider-specific owned checkout status; preserve Creem/Paddle.
- packages/web/src/features/manager/billing/open-checkout.ts and index.tsx:
  accept only validated Stripe-hosted checkout redirects and owned return IDs.
  Validation: focused new adapter/routing/security tests, all package tests,
  existing Creem regressions, API and browser acceptance, then genuine sandbox
  transactions. No live activation until merchant/account readiness is proven.
- packages/web/src/features/manager/billing/open-checkout.test.ts: focused
  provider redirect acceptance, session binding and Creem/Paddle regressions.
- Release packaging follow-up: extensions/package.json must expose the existing
  media/answer-image-treatment module already imported by the ordinary frontend.
  No implementation/UX change. Refresh
  docs/extensions/plans/tds-tokens.json using the existing generator and unchanged
  production tokens to satisfy its deterministic registry check. These two
  packaging/generated-data corrections are required by the fresh CI build.

Account: the owner completed registration/sign-in. The dashboard's sandbox
switch links the tested sandbox acct_1UgqJ1JmwltIFN1u to the exact live account
provided by the owner, acct_1UhX2jR1HBLZM2JL. Sandbox country GB was verified
through the official API. The sandbox's business email is billing@tadazz.com.
No live approval, real charge, live key, or live price creation is claimed.

Implemented: four fixed one-time GBP prices, separate provider/product routing,
frozen intent/product bindings, canonical Checkout and settled PaymentIntent
amount/currency verification, signed durable event inbox, one-time fulfilment,
refund/dispute processing, tenant ownership and sandbox/live isolation. Both
merchant approval and readiness flags are required for new live Stripe sales.
Existing Stripe orders remain recoverable when new routing is disabled;
Creem and Paddle retain their routes. Providers reconcile independently.

Actual provider acceptance on 30 November 2026:

| Participants | Exact sandbox charge | Licence after signed webhook |
| ------------ | -------------------- | ---------------------------- |
| 20           | GBP 45.00            | One                          |
| 50           | GBP 65.00            | One                          |
| 100          | GBP 80.00            | One                          |
| 250          | GBP 125.00           | One                          |

All four hosted checkouts were submitted through the browser with Stripe's
published test card. PaymentIntents were read back from the official API:
livemode=false, GBP, exact amount_received, succeeded. The application adapter
received eight genuine CLI-forwarded signed events (four completions, one
decline, one expiration, two refunds). The harness submitted each received
signed payload twice; each event persisted/processed once. A declined card
and browser cancellation granted nothing; retry after decline succeeded.
GBP 10 partial refund retained the 20-participant licence; refund of the
remaining GBP 35 revoked it. Unsigned webhook returned HTTP 400.

The real provider exposed two compatibility issues that are now covered:
Stripe can return /g/pay as well as /c/pay hosted URLs; both require the exact
Stripe host and bound session ID. Adaptive Pricing offered ILS initially;
it is explicitly disabled per session and validated in canonical responses.
The displayed and settled amounts were GBP after this correction.

Evidence: sandbox-evidence.json, exact harness sources (*.source.txt), and
the test logs in this directory. No signing/API secrets or customer/card data
are included. Sandbox tax settings are fixtures (GB, inclusive, general
electronically supplied services); they are not live merchant tax approval.

Final scoped verification: 114 billing/core/display tests passed on portable
Node 24.22.0, plus 10 web redirect/provider regressions (124 total). Existing
Creem and Paddle regressions are included. Scoped typed lint reports zero
diagnostics for 11 files / 233 rules. The final follow-up preserves primary
provider error identity when Stripe is absent and restores resolved disputes
without undoing full-refund revocation. The positive-inclusive-tax fixture is
backed by an actual sandbox API quote: GBP 45 subtotal/total with GBP 7.50 tax,
Adaptive Pricing disabled. That unpaid session was explicitly expired; this
tax quote is not claimed as an additional settled transaction.

GitHub CI on 6a1c832770622d4aa6d507b5bf3fb63cffc5e184 built the ordinary
server and frontend successfully. All six dedicated billing E2E cases passed,
and the unchanged 153-case discovery ledger passed. Full CI is not green:
two demo-catalog unit assertions fail (589/591 passed), 44 formatting warnings
are in files identical to deployed da7774cf (see baseline-format-proof.json),
and the platform raw-control guard reports two unchanged interface files.
Other UI/media suites fail and the required trusted operator result is absent.
These are release blockers, not waived checks. See ci-verification.json for
the exact run/jobs and observed failures; final-head CI remains separately
required. No unapproved UX or CI guard was modified to conceal these results.

A broader Oracle run was started on an earlier source revision, but no
terminal result is claimed: both pinned Tailscale SSH and host-key-verified
public SSH became unavailable; SentinelX reported agent_disconnected. Reuse
its logs if the host returns. Windows free space was freshly measured at
26,010,378,240 bytes; no cleanup of active data was performed by this task.

Production was freshly inspected: da7774cf85f49ff80c034182a94f4f9f7c6dd084,
image sha256:ac7d6223bf28f2246791f69ad48f067042676a67b3da44090e0008924e2ebaff,
primary Creem, no TADAZZ_STRIPE_ENABLED. No new deployment. Last measured root
free space 57,872,384 bytes; no heavy build or destructive cleanup was started
there. The existing encrypted Development Archive receipt for the preceding
pricing release remains retained; it is not a Stripe build receipt.

Owner steps: finish merchant onboarding/identity, bank and final financial
account confirmation at the live account onboarding page; then approve the
real tax setup, verify live account eligibility and create separate live GBP
products/credentials through the secure channel. Live routing stays OFF until
that and release readiness are proven. A manual owner request is pending in
the pricing chat. No real-money transaction is authorized.

Original sandbox implementation: d67ade522dfca86bcbba62767b05cb4b4d0721a7.
The original settlement receipt retains its actual source provenance. Final
follow-up source fingerprints and scoped test log hashes are recorded in
final-verification.json. Draft PR: https://github.com/davidpovarsky/Razzia/pull/19
against the deployed-source base; no merge or new deployment has occurred.
