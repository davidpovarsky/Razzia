# Native customer, editor and game instrumentation

Scope: Asana `1221154460377438`, within `1221154715625729`. The implementation uses the existing account/session tables, managed-client owner service, composite editor storage, game registry, round manager and phone controller. It does not introduce a parallel customer or game engine.

## Sources and event meaning

| Operation             | Authoritative boundary                                                             | Recorded activity                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Password registration | A new native account row returned from `registerAccount`                           | `auth.signup`, deduplicated by account. Repeated registration of the same account is not another signup. This means account creation, not verification of an email address.                                  |
| Social registration   | `completeSocialLogin` reports whether its committed transaction created an account | `auth.signup` only for that creation; linking an existing identity is not a signup.                                                                                                                          |
| Password/social login | Native authentication accepted, session minted and response cookies installed      | `auth.login`, deduplicated by the pseudonym of the native authentication session. Bounded rejected/rate-limited attempts use `auth.failure`.                                                                 |
| Logout                | Verified claims captured before native session revocation                          | `auth.logout`. Invalid unauthenticated requests do not become successful logout events.                                                                                                                      |
| Managed-client access | Existing code exchange accepts a code and issues its native session                | `client.code.redeemed`. Bad credentials/validation/rate limits use `client.code.failed`. Reading the session or game list does not become a redemption or room launch.                                       |
| Assignments           | Owner service accepts native create/assignment changes                             | `client.game.assigned` with stable owner/client/quiz IDs and assignment count. Customer display names are not analytics identities.                                                                          |
| Editor creation/save  | Native quiz or composite editor transaction succeeds                               | `editor.created` / `editor.saved`, with ID/count and bounded operation metadata only. Composite revisions are occurrence keys.                                                                               |
| Theme/import          | A committed composite save changes theme ID, or bundle import succeeds             | `editor.theme.changed` / `editor.imported`. No question, media, title or document content is retained.                                                                                                       |
| Editor preview        | Authenticated interactive preview source succeeds                                  | `editor.previewed`, mode `preview`, outcome `observed`. It proves that a source was served, not that every frame was viewed. Poster thumbnail requests are excluded.                                         |
| Native room creation  | `launchNativeGame` creates and registers a room                                    | One `room.created` per room. Request retries return the existing room and cannot create extra creation activity.                                                                                             |
| Host/client launch    | Authorized launch API succeeds                                                     | `game.launched`; managed-client launches additionally record `client.game.opened`. A loaded client link is a separate consented browser observation.                                                         |
| Game start/end        | Native round transitions                                                           | `room.started` after accepted gameplay start; `room.ended` after native finish or disposal. Product opening animation is not gameplay. Reopening a completed question starts a new run within the same room. |
| Participants          | Native successful join, disconnect and reconnect                                   | Aggregate `player.*` events with connected count, peak, room state and transport. Repeated disconnect and same-call polling do not add transitions. Participant names are excluded.                          |
| Phone participants    | The controller's accepted connection callback                                      | Updates the same native participant peak and produces `player.joined` / `player.reconnected`; domain D owns pseudonymous `phone.*` events. The wrapper does not double count.                                |

Actual registry rooms are `live`. Public demo playback and editor preview are browser/preview paths and do not create registry rooms. Optional browser tracking owns page observations, demo activation and the explicitly defined inferred editor-abandonment observation; none is represented as server-confirmed gameplay.

## Trusted context and privacy

`activityContextForClaims` accepts claims already verified by the application. A managed-client session is looked up in the native store before resolving its owner. The analytics account ID is null for a managed-client principal; its stable client ID and owner tenant ID remain available. A test owner's synthetic clients retain `automated_test`; an ordinary staff-owned client is not automatically labeled staff.

When optional tracking has been consented, a valid signed analytics cookie supplies the pseudonymous browser session so a visit can continue into an accepted registration/login. Otherwise the native authentication session is HMACed using the dedicated analytics key. Server business hooks create no analytics cookie. Deduplication uses the native authentication occurrence, not the browser session: two accepted code redemptions in the same browser are two actions within one browser session. Forged analytics cookies are ignored. No authentication token, raw session ID, code, email or submitted request body enters an event.

Each HTTP request receives a fresh server-generated correlation UUID, reused by the business hooks and HTTP observation middleware through a weak request map. An arbitrary incoming request-ID header is not adopted. This is a request correlation, not a visitor fingerprint.

Country/device/browser values are coarse facts from the trusted request boundary. Local GeoIP is consulted only through the configured trusted ingress policy; missing/untrusted evidence remains unknown. Room lifecycle context, where available, belongs to the authenticated launcher, not individual participants. Phone events deliberately omit the launcher's geography, device and browser session; those are not evidence about a caller.

The activity runtime returns collection failures without throwing into a business action. Composite editor callbacks additionally isolate collector exceptions after commit, preserving a successful save even when analytics is unavailable. Native storage and provider ledgers remain the business authorities.

## Release admission

`launchNativeGame` invokes the existing release admission guard immediately before constructing a new room. A retry for an already-created room still succeeds during a drain. The guard does not pause, disconnect or mutate existing rooms. The release coordinator owns draining, zero-active-room verification, migration, deployment and rollback.

## Verification evidence

On the shared integration snapshot based on source `416cddd4da44af57d1d1e0cf761349758541c167`:

- Socket producer + native game + social-auth regressions: **49 tests passed** across three suites. The new producer suite uses isolated real SQLite/event storage and a designated synthetic owner; it covers accepted access versus reads, repeated code redemptions versus browser sessions, forged cookies, request correlation, editor commit versus rejection, actual room start/end/replay, participant peaks/reconnect, native phone callbacks, release admission and new-account deduplication.
- Composite editor route regressions: **10 tests passed** across two suites, including creation/save/theme/import, stale-revision rejection, collector-failure isolation and poster versus interactive preview.
- `pnpm exec tsc --noEmit -p packages/socket/tsconfig.json`: **passed** after integration with the native phone callback.

These are local acceptance results, not a claim of production verification. No real customer was used as a fixture. Missing historical activity is not reconstructed by these hooks. The release owner must retain the main task open until integrated UI, load/security and production acceptance gates are satisfied.
