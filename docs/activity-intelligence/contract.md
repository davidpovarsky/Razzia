# Tadazz Activity Intelligence — contract v1

Task: Asana 1221154715625729. This contract covers domain A, the shared event and query boundary. It does not establish that production collection or release acceptance has completed.

## Source evidence and reuse

The source review was pinned to `3644391df236bfce8a3902df423e9c4508a79756` in the existing Tadazz integration repository. The implementation snapshot was subsequently supplied at `416cddd4da44af57d1d1e0cf761349758541c167`; the relevant account, billing and native game architecture is preserved. The release owner must compare later integration changes before deployment.

| Domain          | Existing authority                                                                                                                     | Integration rule                                                                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Accounts        | `packages/socket/src/services/account-db.ts`, `account-auth.ts`, `account-directory.ts`; `/api/accounts/register`, `/login`, `/verify` | Account ID is the tenant boundary. Instrument successful transitions and separately record bounded failure codes. Never capture credentials, email or submitted body in events.                        |
| Managed clients | `managed-clients.ts`, `managed-client-owner.ts`, `managed-client-session.ts`; `api/routes/managed-clients.ts`                          | `managed_clients.id` and `owner_id` identify the client and tenant. Reuse native assignments and authentication. A matching display name is not identity.                                              |
| Client sessions | Existing `managed_client_sessions` stores credential digests; principals expose a live `sid`                                           | Derive a separate domain-separated keyed analytics hash. Never persist the raw principal session ID/JWT or the authentication digest as an analytics identity.                                         |
| Trusted ingress | `managed-client-rate-limit.ts` validates the peer, canonical host and explicit local ingress                                           | Reuse the validation pattern. Unverified `X-Forwarded-For` or a browser-supplied country is not evidence. Unknown remains unknown.                                                                     |
| Editor          | Existing quiz routes/config service and extension creation/import/publish ports                                                        | Emit ID, operation, count and outcome only after the native operation is accepted. No question content, media, keystrokes or titles.                                                                   |
| Live games      | `services/game-launch.ts`, `services/registry.ts`, `services/game/index.ts`, `handlers/game.ts`, `player-manager.ts`                   | Persist lifecycle transitions from native game operations. Quiz IDs identify saved games; room IDs identify a particular live instance. Preview/demo/live must remain separate.                        |
| Active rooms    | Registry `getAllGames()`, `getGameCount()` and per-game state                                                                          | The registry is authoritative for currently running rooms. It is in memory, and empty rooms are disposed after five minutes; it cannot provide missing historical sessions.                            |
| Telephony       | `extensions/src/server/game/phone-controller.ts`, phone lifecycle store, billing phone meter and connected ingress                     | Record accepted provider/line/room transitions and pseudonymous calls. Playback requested is different from provider-confirmed playback and never proves a caller heard audio.                         |
| Payments        | Existing billing database, intents/purchases/grants, provider inboxes and Stripe settlement validation                                 | Keep the existing ledger as the financial authority. Record success only after verified settlement and an accepted purchase. Duplicate webhook delivery must not create duplicate revenue.             |
| Stripe          | `billing_stripe_sessions`, `billing_stripe_events`, `StripeBilling.receive/drain/status/reconcile`                                     | Inbox IDs and transactional state make reliable deduplication/backfill possible. Hash external identifiers before analytics storage; never retain provider payload, checkout URL or card/address data. |
| Authorization   | Existing `requireManager` and `SessionClaims`                                                                                          | A manager is an ordinary host, not a platform administrator. Analytics additionally requires a server-owned explicit admin allowlist/membership and enforced tenant scope. Absence must deny access.   |

No existing unified activity store, analytics service or platform-admin role was found in the reviewed paths. The implementation should reuse Node/SQLite/Hono/React and the existing design system without introducing a second account, room or billing engine.

## Canonical event envelope

The executable contract is `packages/common/src/types/activity.ts`; its strict boundary is `packages/common/src/validators/activity.ts`. Every persisted event has schema version 1, a UUID, a monotonic durable sequence, UTC timestamps with milliseconds, source and evidence category, outcome, server-resolved identifiers, actor class, environment, release version, mode, coarse device/browser, country with provenance and a specific metadata whitelist.

The server supplies received time and sequence. An internal producer may omit other derived fields in `ActivityEventInput`; the runtime fills or marks them unknown and validates the final envelope. Public callers use a separate strict `BrowserActivityBatch`, with at most 25 consented observations and none of the trusted identity, classification, country or environment fields. A client-reported checkout success, verified login, room start or payment entitlement must be rejected.

`eventId` is the event occurrence identity. `dedupKey` is a bounded server-owned occurrence key for durable provider/backfill replays; it must include the semantic transition or provider event identity. A shared request/correlation ID alone is not a dedup key, because one request can legitimately produce several different events. Store retry must preserve the original occurrence identity. A uniqueness conflict with different normalized content must not silently replace the prior event.

`sessionId`, provider transaction/event identifiers and call identifiers in analytics are domain-separated keyed hashes. These hashes remain pseudonymous data subject to access and deletion policy. Do not correlate a public visitor with an account by IP, country, fingerprint or guessing. No anonymous visitor identity should be created before optional tracking is permitted.

## Evidence and classification

| Evidence            | Meaning                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `server_confirmed`  | A trusted native application operation succeeded or failed as recorded. It does not prove who physically performed it. |
| `provider_verified` | A provider authentication/settlement boundary supplied verified evidence.                                              |
| `browser_observed`  | A consented client observation. It cannot establish a payment, entitlement or verified human identity.                 |
| `historical_source` | A real existing record was imported with a named source. Missing historical fields stay unknown.                       |
| `inferred`          | A stated derived condition, such as inactivity-based editor abandonment. It must not appear as a confirmed action.     |

Actor classes are `customer`, `staff`, `developer`, `automated_test`, `bot`, and `unknown`. Classifications come from server-owned identity/environment/test configuration. Country and self-declared browser labels cannot establish classification. Default dashboard filtering selects customers; tests and unknown history remain available separately. A code redemption means a credential was accepted, not that a named individual was personally present.

## Event catalog

Consented browser `editor.previewed` observations carry `previewKind: "owned" | "demo"` only after the preview controller is active and ready. Public demos are `mode: "demo"`; owned rehearsal is `mode: "preview"`. An application source-fetch observation is separately identified by `source: "server"`; it does not prove browser playback. No question content or preview identifier is added to browser metadata.

The `ACTIVITY_EVENT_NAMES` constant and `activityMetadataSchemas` are the complete catalog. Additions must update both and tests; an absent catalog entry is rejected.

| Group              | Names                                                                                                                                                                                 | Authority                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Visit              | `page.viewed`, `client.link.opened`, `client.interaction.observed`                                                                                                                    | Consented observations or explicitly minimized operational requests; no proof of human identity.                   |
| Authentication     | `auth.signup`, `auth.login`, `auth.logout`, `auth.failure`, `client.code.redeemed`, `client.code.failed`                                                                              | Native server acceptance/failure; no submitted credentials.                                                        |
| Client assignments | `client.game.assigned`, `client.game.opened`                                                                                                                                          | Authorized native records/actions, using stable client/game IDs.                                                   |
| Editor             | `editor.created`, `editor.imported`, `editor.saved`, `editor.theme.changed`, `editor.previewed`, `editor.abandoned`, `editor.error`                                                   | Native save/import/creation results or explicitly labeled consented preview/inactivity observations.               |
| Game               | `game.launched`, `room.created`, `room.started`, `room.ended`, `room.snapshot`, `player.joined`, `player.disconnected`, `player.reconnected`                                          | Native game state transitions. Count participants without names/phone numbers.                                     |
| Phone              | `phone.inbound`, `phone.room.verified`, `phone.joined`, `phone.disconnected`, `phone.failed`, `phone.playback`                                                                        | Authenticated ingress/engine/provider states; bounded reason codes and line IDs.                                   |
| Billing            | `checkout.opened`, `checkout.attempted`, `checkout.succeeded`, `checkout.failed`, `checkout.cancelled`, `billing.webhook.verified`, `billing.entitlement.granted`, `billing.refunded` | Opened is an observation; confirmed financial outcomes use existing provider/ledger reconciliation.                |
| Operations         | `error.server`, `error.client`, `health.sample`                                                                                                                                       | Sanitized error categories, measured latency and availability; no raw exception or stack.                          |
| Governance         | `admin.accessed`, `admin.exported`, `privacy.consent.changed`, `privacy.subject.deleted`                                                                                              | Server authorization and policy boundaries; audit export/access without recursively generating dashboard activity. |

Metadata stores only defined scalar/enumerated fields. Unknown keys, nested objects, raw URLs, question/media data, email/phone/IP, tokens, cookies, arbitrary stack traces and log-injection control characters are prohibited. Amounts are integer minor units with explicit currency; revenue is grouped by currency. Referrers are origins only, and campaigns must pass a server-configured allowlist before the syntactic validator. Page values are coarse keys, never token-bearing paths.

## Admin API and UI contract

Base path: `/api/activity`. Every read/export/stream endpoint enforces platform admin authorization and explicitly permitted tenant scope. Public ingest, if enabled, is separate and cannot invoke these queries.

| Endpoint                      | Contract                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /overview`               | `ActivityOverview`; measured summary, money by currency and coverage metadata.                                     |
| `GET /events`                 | `ActivityPage<ActivityEvent>`; stable sequence cursor and bounded results.                                         |
| `GET /customers`              | `ActivityPage<ActivityCustomer>`; directory identity may enrich display only after authorization.                  |
| `GET /customers/:id/timeline` | `ActivityPage<ActivityEvent>`; scope verified against native client ownership.                                     |
| `GET /funnel`                 | `ActivityFunnel`; explicit account/session unit, ordered stage definition, conversion window and unique counts.    |
| `GET /health`                 | `ActivityHealth`; actual lag, queue, failures, disk and measured latency quantiles. No fabricated uptime.          |
| `GET /stream`                 | Bounded `ActivityStreamMessage` SSE/resume cursor; authenticated tenant scope, reconnect gap/reset and UI pause.   |
| `GET /export`                 | Minimized CSV/JSON using the same filters and authorization, bounded rows, formula-injection protection and audit. |

Filters use UTC `from`/`to`, an IANA display timezone, actor class (default customer), mode/source, optional tenant/client/quiz/room/name, bounded search, cursor and page size 1–200. The server must authorize a requested tenant and use parameterized queries. Timezone changes display/bucket boundaries deliberately and do not mutate stored UTC timestamps. Ranges are bounded to 366 days; raw retention can be shorter.

Missing/unknown visitor counts are `null` with a coverage explanation. A lack of events before instrumentation is not evidence of zero historical activity. Backfill does not invent IP, country, device, human identity, game launches or times absent from source records. A historical client session row supports a recorded session exchange only; it is not proof that a game ran.

## Domain-A acceptance

`packages/common/src/validators/activity.test.ts` covers catalog/whitelist parity, normalized facts, prohibited metadata, session credential rejection, client trust spoofing, provider/backfill provenance, country consistency, monetary units, playback evidence, consent/batch limits and bounded queries. Runtime/store/restart/security, actual instrumentation, UI E2E and production release remain separate owned acceptance gates.
