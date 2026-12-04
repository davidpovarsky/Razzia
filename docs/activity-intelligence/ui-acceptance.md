# Activity Intelligence UI acceptance

## Delivered interface

The original Tadazz Studio now includes `/studio/activity`. Navigation appears only after `/api/activity/capabilities` confirms an enabled activity administrator. An ordinary authenticated manager receives the native access-denied state and no activity navigation.

The interface uses the existing ReferenceCanvas, Tadazz platform controls, Rubik typography, purple surfaces and lime action tokens. English and Hebrew labels include native RTL direction. The five views are Overview, Live Activity, Customers, Conversion Funnel and Errors & Health. Filters include calendar dates converted through an IANA time zone, actor classification (customer by default), source, environment, live/preview/demo mode, event, owner/client/game/room identifiers and debounced search. Environment defaults and reset use the server's actual runtime environment; selecting all environments sends an explicit `all` value. All views expose loading, empty and failure states. Exports use the same authenticated filters and report truncation.

Live activity uses authenticated fetch streaming with a durable sequence cursor, reconnect, pause/resume, deduplication and a 200-event memory bound. Historical pagination starts after the oldest currently visible record so incoming events cannot cause a gap. Customer directory labels are read through the authorized backend; timelines use stable identifiers, and directory search is not carried into the customer's event query. Directory search truncation is displayed explicitly.

The UI distinguishes browser observations, confirmed application facts, verified provider facts and historical source records. Unknown counts, countries and unavailable infrastructure measurements remain explicit. Currency amounts retain their currency and minor-unit precision. Country labels remain approximate and carry DB-IP attribution.

## Optional browser measurement

The bootstrap mounts the first-party privacy control. Studio exposes the preference through the existing sidebar; live show surfaces do not display an overlay. No optional event UUID, event queue, cookie creation request or telemetry POST occurs before explicit permission. Preference persistence contains only granted/denied, and observations remain bounded in memory. Revocation discards and aborts queued work, deletes the server's HttpOnly optional session cookie and honours another tab's denial.

Only coarse page labels, referrer origins, configured campaign tokens and catalogued enum metadata are sent. Errors do not send message text, stacks or content. A managed client uses the existing isolated cookie transport, never a residual owner bearer. Queues are discarded on account/client identity changes.

Preview observations occur once after a controller is active and ready, with the allowlisted `previewKind` distinguishing owned rehearsal from public demo. Checkout observations occur after a validated provider redirect or opened Paddle overlay and never claim payment success. Editor inactivity is an explicitly labelled observation after 15 minutes without interaction and without an observed successful save or launch; navigation alone is not abandonment.

## Verification on 2026-12-04

`scripts/activity/ui-acceptance.mjs` starts the real isolated API fixture, original Vite site and Chromium in one process tree. It uses synthetic accounts classified as `automated_test`, not mocked HTTP data. Screenshots carry a synthetic acceptance label.

Eight end-to-end groups passed with zero browser page errors:

1. Real account login, capability-gated admin navigation and no optional telemetry before consent.
2. Customer default boundary, explicit automated-test filtering and truthful empty payment totals.
3. Stored browser observations, event-detail evidence, live pause/resume and historical pagination.
4. Customer timeline, session conversion window and health/error views.
5. Authorized real CSV export.
6. 390px mobile layout without content overflow, native mobile navigation open/close and Hebrew RTL at 834px iPad width.
7. Revocation clears the HttpOnly analytics cookie and prevents observations after navigation.
8. Ordinary authenticated manager denied, with no activity navigation or data.

Focused unit tests pass **18/18** across time-zone/DST boundaries, currency precision, SSE chunking/deduplication, auth headers, minimized consent envelopes, no pre-consent identifiers or replay, revocation, cross-tab denial, bounded retries, identity changes, managed-client isolation, referrer/UTM minimization and owned/demo preview validation.

Full frontend TypeScript checking (`pnpm exec tsc -p extensions/tsconfig.json --pretty false`) passes with zero errors. The complete design and token registry gate (`pnpm --dir extensions run ui:check`) passes after the original QA files, public assets and token baseline were restored from the repository. The release owner controls the full application build, backend integration and production verification.

Final browser evidence is stored at `activity-acceptance/ui-final/` beside the checkout: `result.json`, seven labelled screenshots and the downloaded synthetic CSV. This is local acceptance evidence; it does not represent production traffic or a completed production release.

## Complete native customer and game journey

`scripts/activity/journey-acceptance.mjs` also passed **8/8** groups with zero browser page errors on the integrated application. It creates no activity records directly and does not mock HTTP. Each event is produced by the actual application operation or consented browser collector:

1. Authenticate an administrator, verify runtime-environment and customer defaults, then create, edit, save and read back a real quiz through native APIs.
2. Assign a real managed client, open the client entry in a separate browser context and prove that opening alone records neither accepted-code nor room-creation success.
3. Redeem the code through the real client form, open the assigned library and verify the consented optional session continues across redemption.
4. Load the original owned-game preview until the renderer is ready. Verify separate source-retrieval and browser-view observations, and no live room creation.
5. Launch through the actual client button, retry with the same idempotency key and prove that exactly one room was created. Admit a real participant using the native join ticket and Socket.IO connection.
6. Use the native host connection to start and advance the game, accept the participant's answer, finish the room and verify its final result, duration and participant peak.
7. Verify once-only business events, trusted `automated_test` classification, exclusion from customer totals, and absence of access codes, private content, names, tokens and cookie values from the event ledger.
8. Search the authorized current client name in the administration interface, verify one customer card and open the timeline containing the actual completed room.

This journey found and resolved a customer aggregation issue: an assignment includes the owner account ID while later client-session events do not. Customer aggregation now uses the tenant/client identity for both. Account-only rows retain their account identity, tenant boundaries and pagination remain intact, and a mixed-class aggregate shows `unknown` rather than duplicating the customer or relabelling its underlying events. Explicit classification filters still select the original event classes. The store and directory suites pass **20/20**, including the two new aggregation regressions.

The final successful result and screenshots are in `activity-acceptance/journey-verified/` beside the checkout: `result.json`, `synthetic-owned-preview.png` and `synthetic-client-timeline.png`. This fixture uses isolated test storage and never launches a production room.

## Running the browser acceptance

Run `node scripts/activity/ui-acceptance.mjs` from the repository with an installed Playwright browser. `ACTIVITY_BROWSER_EXECUTABLE` can select an existing Chromium executable, and `ACTIVITY_BROWSER_MODULE` can select a QA-only Chromium provider. The runner removes a provider's `--disable-web-security` default so normal Origin and cookie checks remain active. `ACTIVITY_UI_OUTPUT` chooses the evidence directory. The server fixture refuses to start without `NODE_ENV=test` and an isolated `activity-acceptance` data path.

Run `node scripts/activity/journey-acceptance.mjs` for the full native journey after building the original application preview. It accepts the same browser options; `ACTIVITY_JOURNEY_OUTPUT` chooses its evidence directory. Both runners start their API, Vite and browser processes together and close them on completion.
