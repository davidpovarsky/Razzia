# Live event licence upgrades — release handoff

Asana: 1221318613531843. This is a source qualification packet, not a production release approval.

## Runtime contract

Upgrade an existing event licence by its stable grant ID. The same UI is mounted on Account and the live host toolbar, only when the server returns an eligible offer. It opens hosted payment separately and verifies both payment status and refreshed capacity. Practice rooms are excluded. There is no new room, reset, licence expiry extension or duplicate base grant. The six allowed tier increases are 20→50/100/250, 50→100/250 and 100→250.

The server uses the frozen original provider purchase(s) and recorded paid amounts to validate the difference in the original currency. Missing, incompatible or refunded history does not produce an automatically payable offer. A partial refund, changed historical price or provider mismatch needs reconciliation before an automatic offer can be made. Provider and session/intent binding, payment verification and durable pending-lock checks remain authoritative. No price is supplied by the customer.

## Provider and catalog release prerequisites

The accompanying price-plan JSON is a provisioning specification from the verified existing GBP/USD single-price catalogs, **not** live configuration. It contains no fabricated product/price IDs. Provision and read back one-time fixed prices for all six transitions in the correct Stripe and Creem merchant accounts, first qualify against test/sandbox, and preserve current provider tax policy. Stripe amounts are fixed inclusive where the original contract is inclusive; Creem applicable tax is displayed at checkout. Preserve the existing four single plans and their identifiers exactly. Append validated upgrade records with the matching plan ID, version, kind, destination participants, games, phoneMinutes, and provider price identifiers; Stripe also requires its exact product map. Do not activate until provider readback and checkout validation agree. Verify version compatibility with the combined catalog. Recalculate and reapprove the matrix if the base catalog changed.

Qualify real sandbox creation, cancellation/expiry, payment, repeated webhook/reconciliation, and retry on both providers; validate each new offer and the no-offer fallback. No real customer charge is required. Live payment-provider acceptance is not implied by local synthetic tests.

## Release integrity

The database changes are additive: billing_grants.target_grant_id, billing_licence_upgrade_intents and the partial unique pending index billing_licence_one_pending_upgrade. Qualify migration on an isolated copy of the current database; preserve every original row, licence ID, expiry, payment fact, provider intent, and room state. Rebuild the application-preview manifest from the integrated source. Coordinate with TQL-02/03 and the single release owner; integrate into the current release parent, qualify the combined build and only deploy through the approved active-room-safe release transaction. Do not restart a live room for this feature. Verify rollback, health, exact production revision, provider catalog, and a controlled account/host acceptance flow before closing the Asana task.

## Reproduction

Run the extensions billing suite (from extensions: vitest run src/server/billing/), the web billing suite and socket tql-live-licence-upgrade.test.ts. For the isolated browser fixture, use installed locked dependencies and Playwright Chromium: node packages/web/qa/live-licence-upgrade/browser.mjs (set PLAYWRIGHT_BROWSERS_PATH to the installed browser cache if required). The fixture intercepts the hosted payment request and uses synthetic account and payment state, not production. No real payment is sent.
