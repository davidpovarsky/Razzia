# Payment and phone evidence

This implementation extends the existing billing ledger and native phone controller. It does not introduce another checkout, billing, game, phone admission or scoring engine.

## Financial authority and recovery

`BillingService.createCheckout` retains its existing provider selection. The authenticated checkout endpoint records a request attempt with a private HMAC occurrence key and records a bounded reason and elapsed time if creation fails. Opening the provider page remains a separate consented browser observation. Return URLs do not create success or entitlement events.

Existing Stripe canonical settlement verification, Creem authenticated status/signed inbox processing, and Paddle signed completed transactions write a minimized `billing_financial_facts` row in the same SQLite transaction as the accepted purchase. It contains only native tenant/transaction/grant references, provider, integer amount, currency and acceptance time. These internal financial references are already present in the financial ledger. Analytics stores HMACs of external transaction, grant and provider event identifiers instead.

The charged total is the monetary authority: Stripe's verified exact `amount_total`, Creem's actual `order.amount_paid` including any charged tax, and Paddle's signed `details.totals.grand_total`. Prices are not substituted for Creem totals. Gross amounts are grouped by currency; no exchange-rate conversion or provider fee deduction is implied.

New financial facts persist the verified provider environment in an additive `provider_environment` column. Authoritative sandbox settlements, related entitlement facts and refunds have activity `environment=test`, even when processed by a production application. Historical rows default to unknown. A current provider configuration is never used to guess an older transaction's environment; trusted fixture account classification remains an additional control.

Refunds use an append-only delta table. Stripe and Creem cumulative refunded totals produce only their positive difference from the previous accepted cumulative total. Out-of-order, duplicate and over-total values produce no extra refund. Paddle's individual approved adjustment totals are deduplicated by adjustment identity; two different notifications for one adjustment do not count twice. A dispute or access revocation is not represented as money refunded. Full Paddle refunds without the optional total can use the previously verified full paid amount; partial refunds require the actual provider amount and currency.

Verified failed/expired Stripe transitions and signed Paddle payment failure/cancellation events are stored as minimized timestamped outcome facts. They never grant entitlement. A cancelled Paddle invoice and an expired Stripe checkout are provider-confirmed terminal observations, rather than guesses from a browser leaving the page. The currently supported Creem checkout protocol provides completed/refund/dispute evidence; it does not expose a reliable abandoned-checkout or card-decline signal in the existing integration. A request failure remains explicitly a server observation.

`startBillingActivity` attaches a nonthrowing post-commit observer to the existing database and runs a read-only reconciliation loop. Each stream processes at most 50 records per turn (hard maximum 100). Commit notifications are coalesced for 250 ms, and a 10-second interval retries unavailable analytics storage. It performs no provider requests. The observer advances its in-memory cursor only after durable activity acceptance or a terminal erasure receipt. Process restart replays from the ledger with deterministic HMAC event UUIDs and occurrence keys, covering a crash between financial commit and activity enqueue. An accepted telemetry event is already durable in the separate activity outbox. No old ledger is rescanned for every phone-meter update after it has been accepted.

## Historical coverage

Older records have `source=backfill`, `evidence=historical_source` and native table provenance. Historical actors remain unknown unless explicitly configured as staff, developer or automated test. A native paid entitlement can be shown even when its exact paid amount is unavailable. The historical entitlement effective start is available from the grant; it does not imply a recovered checkout session history.

Pre-existing Stripe purchases can be reconciled against their immutable intent price because the native settlement verifier required actual received amount to equal that exact amount. Pre-existing Creem/Paddle records whose stripped payloads did not retain their paid totals do not generate invented money. Historical failure/cancellation states without a transition timestamp are not assigned a fabricated date. No page views, checkout openings, attempts or user cancellations are synthesized from purchases. Erasure cutoffs and retention suppression are enforced by the shared activity store before accepting replay.

## Native phone evidence

`GamePhoneController` exposes an optional internal activity port. It emits a joined event only after native billing/admission succeeds and the connection changes, and emits a disconnect only for the currently bound call's first disconnect. Same-call polling and stale hangups cannot add joins or disconnect a replacement call. The same controller is used by the native lifecycle v2 facade; its callback also supplies the existing Game integration with player activity without duplicate wrapper hooks.

The host immediately applies the dedicated `TADAZZ_ACTIVITY_HMAC_KEY` to call identifiers, including identifiers already hashed by a gateway. Raw caller numbers, display names, roster contents and call IDs are never copied to analytics. Provider/line/language data comes from private server configuration, not caller identity. A bounded 10,000-entry, four-hour in-memory map carries trusted line metadata across accepted join/disconnect callbacks. Missing data is represented as unknown.

Optional configuration:

```text
TADAZZ_ACTIVITY_PHONE_LINES={"<configured dialed digits>":{"lineId":"israel-shared","provider":"yemot","language":"he"}}
```

Aliases must start with a letter and contain only letters, digits, underscores, colons and hyphens. Supported configured providers are Yemot, BMS, Twilio and SIP. A public dialed number is used only to select a configured alias, and does not enter the activity store. Caller country is not inferred from that line. Host device, country and session are not attributed to the caller.

The existing protected `/api/games/pilot-phone` route records inbound, successful room verification and bounded failure/latency facts. Controller callbacks remain the sole source of accepted phone joins/disconnects. Inbound events have a deterministic keyed UUID so an unknown call before room resolution cannot be counted a second time after it is associated with a tenant.

## Gateway reporting and safe live alignment

The versioned Yemot gateway has an opt-in reporter in `tada-activity.cjs`. With `TADAZZ_ACTIVITY_ENABLED=true`, it posts minimized observations to the existing backend URL plus `/activity` using the existing internal credential. The additional endpoint authenticates before body validation, accepts no caller number or raw payload, and rejects a claim of provider-confirmed playback. The reporter is fire-and-forget, caps concurrent requests at eight, aborts each after one second and contains network failures. Audio/keypad handling never awaits analytics.

Greeting/join cues are marked `verification=requested` after the corresponding audio instruction is returned. This provider protocol does not supply an acknowledgement that a caller heard the cue. No event in this adapter claims `provider_confirmed`. The native engine remains authoritative for participation and answers; gateway observations are best effort and do not have a durable provider replay feed.

Read-only live inspection subsequently established the production gateway paths, immutable image identities and source digests. The live Yemot a6e source exactly matched its GitHub revision; the checked-in gateway now preserves its shared-line language and six-digit room-code behavior. The original `/health` marker has no active-call counter. The optional new protected status endpoint reports only native runtime state and never guesses provider call totals.

The core rollout uses `tada-activity-proxy.cjs` on a separate loopback port, forwarding all callbacks to the unchanged running Yemot process. A single graceful Caddy route change enables bounded inbound/playback observations and measured 30-second health probes without restarting the gateway or moving existing calls. Pre-room welcomes remain unassigned until an explicit trusted game or room code is available. The proxy explicitly reports historical active-call state as unknown. Exact artifacts, private environment reuse, readiness fields, source evidence and rollback are in [gateway-live-alignment.md](gateway-live-alignment.md). The separately prepared SIP overlay is excluded from the core cutover; existing native SIP callbacks remain active coverage.

## Verification

Focused integration tests exercise durable replay after an enqueue failure, restart deduplication, money/currency accuracy, refund deltas and repeated adjustment notifications, transactional rollback, observer failure after commit, historical unknowns, rejection of forged provider signatures, failure/cancellation without a licence, HMAC privacy for pre-hashed call IDs, configured line aliases, inbound before/after room resolution, and authentication/strict playback evidence at the protected endpoint. Existing Stripe, Creem, Paddle, pilot auth, call ordering, answer and audio regression suites are retained.

Provider contracts consulted:

- [Paddle transaction completed](https://developer.paddle.com/webhooks/transactions/transaction-completed/)
- [Paddle adjustment updated](https://developer.paddle.com/webhooks/adjustments/adjustment-updated/)
- [Paddle payment failed](https://developer.paddle.com/webhooks/transactions/transaction-payment-failed/)
- [Paddle transaction canceled](https://developer.paddle.com/webhooks/transactions/transaction-canceled/)
- [Creem webhook reference](https://docs.creem.io/skills/creem-api/WEBHOOKS)

No live customer charge, provider webhook configuration, gateway restart or production deployment is performed by these tests.
