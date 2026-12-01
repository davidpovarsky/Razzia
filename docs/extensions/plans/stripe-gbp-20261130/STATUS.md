# Stripe GBP provider — verified status, 1 December 2026

Stripe is prepared as an additional provider for fixed one-time GBP licences.
Public production routing remains OFF. No real-money charge was authorized or
performed. Creem remains the existing primary provider; its orders, credentials,
webhooks and refund paths and the existing Paddle integration are preserved.
Paddle is still awaiting approval. The later owner choice of Stripe superseded
Dodo. This pricing chat remains the only writer.

## Current source and approved prices

Application candidate: `b88900b2dbcf39d34cb9c6c67be5acf3d8e7d9ac`.
Draft [PR 19](https://github.com/davidpovarsky/Razzia/pull/19) targets the exact
deployed base `27acc92ed6ad10b882f5ab89c0cd3e741e5c0c9c`; the already deployed
readability changes are preserved. No main merge or new deployment occurred.
This evidence branch records results without changing the application candidate.

Later owner comments supersede the November 30 £45/65/80/125 catalog:

| Participants | Exact one-time GBP total | Minor units |
| ------------ | ------------------------ | ----------- |
| 20           | £50                      | 5000        |
| 50           | £70                      | 7000        |
| 100          | £85                      | 8500        |
| 250          | £130                     | 13000       |

All four v2 live prices are active one-time GBP prices with fixed amounts.
Earlier v1 prices are retained but excluded from the intended production mapping.
No FX estimates, Adaptive Pricing, discounts or shipping modify these totals.

## Credential, merchant and tax readiness

The existing replacement restricted key was received and stored outside Git in
the protected credential directory. It successfully read canonical payment,
refund, dispute and webhook data and created products, prices and unpaid
Checkout sessions. No additional key was created, rotated or deleted.
The exact owner-provided GB account has payments/payouts enabled, active card
payments and no currently/past-due requirements or disabled reason.
See `live-readiness-20261201.json`.

Automatic tax collection is configurable using `STRIPE_AUTOMATIC_TAX=false`.
The approved configuration uses that value. The tax policy is frozen per intent;
legacy orders retain their original policy. No tax registrations or live tax
settings were invented. Canonical server checks still require exact product,
price, currency, amount and succeeded PaymentIntent before fulfilment.

## Actual payment evidence

All four revised sandbox hosted checkouts settled GBP 50/70/85/130 using Stripe's
published test card. Four genuine signed completion events were each delivered
twice to the adapter; each was processed once and granted exactly one licence.
See `sandbox-v2-settlement.json`. These transactions ran on `a8a0833`; `b88900b`
changes tests only, so the runtime evidence is explicitly reused with provenance.

The actual adapter also created all four live v2 sessions. Each was read back as
unpaid, exact GBP total, tax zero, automatic/adaptive pricing disabled and no
PaymentIntent. Each was explicitly expired and granted no licence.
See `live-unpaid-v2.json`. No live card was entered or payment submitted.

Earlier genuine sandbox decline, cancellation and partial/full refund evidence
remains in `sandbox-evidence.json` at its original source and earlier amounts.
It is not presented as a new v2 transaction. Current no-tax failure, cancellation,
duplicate event and refund controls are covered by the updated Stripe tests.

The signed live webhook is provisioned but DISABLED pending a qualified app
receiver/config deployment. Its signing secret is stored privately.
See `live-webhook-prepared.json`; do not enable it before readiness is proven.

## Verification and release gate

137 focused cases are supported by evidence composition: 58 current Stripe
cases, 66 unchanged billing/core cases, corrected display 3/3, and 10 unchanged
web redirect/provider regressions. This is not a fresh single 137-case invocation.
The corrected display-fixture encoding failure and successful rerun provenance
are retained. Public log copies use normalized line endings and whitespace; raw
and published SHA-256 hashes are recorded. Original raw logs remain private. Scoped typed lint reports zero
errors; `git diff --check` passed. See `verification-20261201.json`.

[Candidate CI](https://github.com/davidpovarsky/Razzia/actions/runs/46539849496)
passed billing E2E 6/6, the original 153-case identity ledger and ordinary package
compilation. General CI is not green: unchanged demo-catalog assertions,
formatting/raw-control failures and other UI/media failures remain. No waiver
or trusted operator success status was posted.

The mandatory operator contract retains eight original case identities across
14 browser instances. Isolated GCP execution on the exact candidate passed 3,
failed 11, skipped 0 and reported no flaky cases. The runtime HTML returned HTTP
200, but the managed-client game frame reached a handshake/heartbeat timeout.
Auth init scripts also access localStorage in opaque frames. That is a concrete
harness error, but it is not established as the sole cause: the sequence case
already guards top-frame auth and still fails. A separate empty-lobby-URL schema
mismatch is inherited. See `operator-qualification-20261201.json`.

A seven-initializer auth-frame correction is prepared for review in three E2E
files (`proposed-e2e-auth-frame-scope.patch`). It changes no assertions, case identities or sandbox policy. It has not
been applied: the repository's permitted upstream path list excludes
`packages/e2e`, so an explicit path-scope exception was requested in this chat.
Unapproved UX and the required operator gate remain unchanged.

## Artifact and production state

The production site, full-show widget and full native host were built on the
primary x86_64 GCP development server with rebuilt dependencies. The exact
current production renderer JS/CSS pins are preserved. The native-host entry is
included; the ordinary socket build is not substituted for that entry.
The overlay contains 33 files / 9,193,843 bytes and preserves 498 inherited files.
Archive SHA-256:
`84c3e516abc48dd7dd285586ab68f675a8686b727ae6622bc7b25cea39491c49`.
The existing encrypted Development Archive upload, readback and restoration to
a new path all verified the same hash. No active data was deleted.
See `release-package-20261201.json`.

London production is unchanged at `27acc92e`, image
`sha256:f2e15049b6b45ba6b3e7b671495c1b234c948eda7c93e6cd85007269fa7026ab`.
Creem remains primary and the public catalog remains USD-only. Stripe routing
is OFF. Last measured London free space was 88,621,056 bytes; no heavy build or
active-data cleanup ran there. The existing complete private backup is retained;
it contains credentials and is not uploaded as public build evidence.

Next: obtain the scoped test-path exception, diagnose and qualify the unchanged
operator acceptance contract, resolve remaining required release checks, stage
an incremental image with verified disk fit and rollback, install protected v2
config, enable the ready receiver, then verify public GBP routing and Creem
regression without charging a real card. The task stays open until that succeeds.

Original implementation/history is retained in Git and the earlier receipts.
Official references: [Checkout](https://docs.stripe.com/api/checkout/sessions/create),
[webhooks](https://docs.stripe.com/webhooks), [testing](https://docs.stripe.com/testing).
