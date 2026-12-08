# B — Ingestion, persistence and administration API

Source base: `416cddd4da44af57d1d1e0cf761349758541c167` (isolated source snapshot).
Parent Asana task: `1221154715625729`; B task: `1221154460374054`.
Implementation owner: `b_ingest_storage`, parent conversation `conv-8202013c303143fdb365b1d47184b411`.

## Implemented behavior

- Uses the existing Node native SQLite engine with an additive, private `tadazz-activity.sqlite` store under the existing configuration root. WAL, FULL synchronous writes, a 50 ms lock bound and mode 0600 preserve durability while bounding the time a telemetry write can hold the main event loop.
- An accepted ingestion receipt means the event is in the durable outbox. Promotion into the event log and removal from the outbox happen in one transaction. Interrupted work is replayable; event UUID and tenant/name/occurrence keys prevent double counts. A full queue or unavailable store returns an explicit retryable failure instead of throwing into gameplay, billing or telephony.
- Queue size, retry delay, query/page/export size and SSE connections are bounded. Malformed or prohibited metadata and raw session credentials are rejected at the storage boundary. There is no in-memory backlog that disappears at restart.
- Event indexes support time, tenant, customer, name and room queries. Anonymous daily event counts have separate retention. Access/export audit records contain administrator identity and digests of filters/scope, without retaining erased subject identifiers.
- Overview, event/customer pages, customer timelines, ordered conversion funnels, actual latency percentiles, private operational health, minimized CSV/JSON export, authenticated resumable SSE and explicit scoped erasure are implemented.
- An ordinary game manager is never an analytics administrator. Membership comes from server configuration, and scope is intersected with every query. Full-platform health counters are available only to explicit global administrators. Managed-client sessions and disabled/expired accounts cannot use administration APIs.
- Current live-room counts require the existing registry through the router's `liveSnapshot` callback. Without that callback, `liveRooms` is `null`, with an explanatory coverage note. Missing history, visitors and empty latency samples are not invented.
- `startActivity()` catches telemetry startup failures; `stopActivity()` performs a bounded drain and retains undrained durable events for the next process.

## Focused verification

Executed in the isolated current source with Node `v24.22.3`, Vitest `v5.0.3`.

| Command                                                                             | Result                  |
| ----------------------------------------------------------------------------------- | ----------------------- |
| `vitest run --project socket packages/socket/src/services/activity-store.test.ts`   | 12 passed; 1.09 seconds |
| `vitest run --project socket packages/socket/src/api/activity/activity.test.ts`     | 10 passed; 836 ms       |
| `vitest run --project socket packages/socket/src/services/activity-runtime.test.ts` | 6 passed; 522 ms        |

The 28 checks exercise restart recovery, before/after-promotion deduplication, bounded backpressure, injected drain failure and retry, real SQLite contention between two connections, privacy rejection, tenant/class isolation, safe search and pagination, currency separation, ordered conversion windows, measured latency, isolated retention/erasure, a 1,000-event synthetic load, administrator negatives, disabled/expired identities, minimized audited exports, actual scoped SSE output, disabled telemetry and unavailable-storage startup.

The initial complete socket TypeScript check passed. A subsequent complete check, after parallel C instrumentation started, reported only C's in-progress `quizId`/`quizzId` and `Game.recordActivityCreated` integration errors; these were sent to C and the parent. Final integrated typechecking and deployment acceptance remain the parent/G responsibility.

## File identities at handoff

| File                    | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `activity-store.ts`     | `eceb1bc59fc4e66e110b9e08051da621485f554825c6a8528e0bda234b7ae72e` |
| `activity-runtime.ts`   | `d25b957c577a48a68b5a70825e2cd5e7750b2869d9ff1b061cbb43796883b1a7` |
| `api/activity/index.ts` | `8e99c65bc56282d500fe02b938fe72d1c9f21e1423c8affcdc74407029256dc4` |

## Integration contract and limits

Mount `createActivityRouter({ liveSnapshot })` under `/api/activity` using the real room registry. Mount a separately validated public browser collector before the admin router. Call `startActivity` and `stopActivity` from the actual host lifecycle. `recordActivity` accepts only trusted server producer input. Its `sessionId` is an already-created HMAC pseudonym from the authenticated boundary; it does not guess whether a raw credential has already been hashed.

The durable queue protects events **after a successful acceptance receipt**. Business transactions live in the existing account/payment stores, and are not atomically committed with this separate activity database. Producers must handle retryable rejection or reconcile authoritative ledger/lifecycle records. The module explicitly counts failures and surfaces degraded status; it does not claim that a full or unwritable disk can accept events. Provider settlement reconciliation and application hooks belong to C/D/root.

SSE uses bearer authentication through `fetch`; no credentials are accepted in query strings. It emits `activity` and `heartbeat` events, supports an `after` cursor or `Last-Event-ID`, permits two streams per administrator and closes after two minutes or token expiry so clients reconnect. Event pages provide backward pagination. Export is capped at 10,000 approved rows and discloses truncation.

No production setting, live game, customer account, financial ledger, email or deployment was changed by B. Release gates are still open until the integrated candidate is verified on the actual host.

## Integration follow-up — 4 December 2026, 05:23 UTC

Implemented `activity-reconcile.ts` and `activity-directory.ts` with their focused tests. The earlier file hashes above identify the initial B handoff; this follow-up and the parent's integration edits supersede those source identities.

The account reconciler reads only stable IDs and genuine source timestamps from the existing account store. Account `created_at` records produce `auth.signup` with the native `signup:<id>` occurrence key. Current managed-game assignments use their genuine `assigned_at` and the same occurrence key as native instrumentation. Retained managed-session rows produce the distinct **`client.session.recorded`** observation with historical provenance; they never become fabricated login, code-redemption or named-human events. Session digests are HMAC-pseudonymized before reaching activity records. Expiry is never used to invent a creation time.

The initial collection timestamp is persisted in `activity_meta`. Legacy records remain `unknown` unless explicit trusted staff/developer/fixture configuration establishes a class. Post-collection source commits can be recovered as customers. Country and device remain unknown. Timestamp/rowid cursors are durable and advance only after accepted ingestion, including terminal erased/expired replay receipts. Three bounded source scans run every 30 seconds; an unavailable HMAC key or rejected receipt keeps that source cursor unchanged. Existing expired/deleted source rows cannot be reconstructed, so historical coverage remains incomplete.

Managed-session reconciliation is restricted strictly to rows created **before** that persisted collection cutoff. New redemptions are recorded by native instrumentation using the native session pseudonym; importing their stored digests as additional sessions would double-count unique sessions. Accounts and assignments continue reconciling post-collection commits. Private health raises `account_reconciliation_failed` when the recorded last failure is newer than the last successful pass, and clears that warning after recovery.

Root lifecycle integration: call `startAccountActivityReconciliation()` after activity/account initialization; call `stopAccountActivityReconciliation()` before `stopActivity()`. A bounded manual pass is exposed as `reconcileAccountActivity(limit)`.

Authorized customer labels and searches now read the current existing directory. A managed-client label requires the exact owner/client pair; account email requires its corresponding tenant. Names never enter activity event/outbox storage or exports. Search applies directory matches within the same tenant, class and date restrictions, escapes SQL wildcards and explicitly exposes `searchTruncated: true` when its 500-match bound requires a narrower query. Labels represent the **current directory**, not an invented historical name.

Request latency percentiles now use only `health.sample` records whose component is `api`, excluding phone/provider durations and duplicate error samples.

Verification at this follow-up:

- Reconciliation tests: **6 passed**, including restart, retryable rejection, native-key deduplication, erased replay, cutoff classification, missing HMAC and no expiry inference.
- Directory tests: **3 passed**, including owner-pair scope, current labels, escaping and explicit truncation.
- Combined directory/store/API regression: **28 passed** across three files; this includes the current G-owned additional API tests.
- Complete socket TypeScript check: **passed, exit 0**.
