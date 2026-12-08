# Original account, editor and join controls — bounded component acceptance

## Result and version

Twelve distinct browser scenarios passed on the isolated original application: ten account/editor/join scenarios and two readiness scenarios. These are frontend component receipts for candidate `e6d2377c3450f21e6dd15212a8aedd828d9fed34`, not acceptance of the final combined release or production. This candidate is source repair `b771e167944783e81fe85da6c1d9f18724352fbe` plus its regenerated native preview manifest. The integrator must build a new manifest for its combined source; the isolated generated pin must not replace that manifest.

The build used the original native preview builder and production site builder with inline preview enabled. Both returned exit 0. The served index was compared byte-for-byte by SHA-256 with the built index before each run; source HEAD and native manifest were checked again afterwards. Browser: Chromium 156.0.8078.4. Account/editor viewport: 1440 × 1000; player viewport: 390 × 844. The API, account storage, game runtime, Socket.IO and UI were the original implementations. Accounts, game data and intercepted verification mail were synthetic and restricted to the owned loopback fixture on 39521/39522.

| Artifact                   | SHA-256                                                          |
| -------------------------- | ---------------------------------------------------------------- |
| Native manifest            | fdfd6d37dc8a5625c915cc728153d1b62ea29c1e4f459b2f695b54f689a82b0a |
| Built and served index     | 163a07337328bec4f8fd54d31e72b126425a7e1cfbb19feaaddccf220beb7978 |
| Native renderer JavaScript | b3d2ca18b6b3d6e9b01d243f3af1307fc99690bebe9fc8297b1c282545bc22a2 |
| Native renderer CSS        | fc6ea8fb3e46b18242a94034dbf6d510b620bff153b889bb111d8b2cf9a318d6 |

Build receipts, exact tested manifest/index, server start/stop receipts and raw browser results are in `product-canonical-browser-evidence-20261207/`. The source root remained fixed throughout the browser runs. Only QA tracing/oracle files changed between runs; their exact run bytes are preserved as text alongside hashes in the runner receipts.

## Account, editor and player controls

The final controls run started at 2026-12-07T00:05:57.077490+00:00 and finished at 00:06:17.762029+00:00. All ten named scenarios passed:

| Scenario                           | Independent expected result and observed evidence                                                                                                                                                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| account-register-mailtrap-login    | Original signup, locally intercepted six-digit verification, verification and login reached /studio. No external email delivery was tested or claimed.                                                                                                                        |
| editor-second-selection            | Clicking the second timeline card displayed the second question in both the edit field and original native canvas; the first question was absent from that canvas.                                                                                                            |
| editor-save-native-200             | Original Save issued PUT /api/extensions/quizzes/:id and returned 200. Reading the persisted quiz confirmed the first question was unchanged and the second question and answer had the edited values.                                                                        |
| editor-reload-data-and-reselection | A full navigation reload retained the saved question and answer. The second card was explicitly selected again, then the original native canvas and form were checked. This does not claim selection is remembered automatically across reload.                               |
| native-room-launch-original-ui     | An authenticated native create-room API returned 201; the original platform opening controls advanced to the real lobby and displayed the issued PIN. This case does not claim it clicked the editor's Launch/Prepare workflow.                                               |
| join-invalid-pin-validation        | The original Join game submit button was activated with keyboard Enter. An invalid PIN produced an actual 404 and Game not found; the control remained usable.                                                                                                                |
| join-valid-pin-and-username        | The issued six-digit PIN and original username Submit button entered the same native room. Actual Socket.IO events game:successJoin and extensions:state were observed. Stored room references matched the issued room.                                                       |
| reconnect-existing-room            | Revisiting /game showed the saved-room card. Keyboard activation of the original Reconnect button returned to the same room and Waiting for players.                                                                                                                          |
| reconnect-dismiss-clears-reference | Original Close cleared game_pin and game_id. Reconnect remained absent after full reload while Join game was available.                                                                                                                                                       |
| browser-console-and-http           | No page exception and no unexpected HTTP error occurred. One deliberate invalid-PIN 404 and two source-confirmed optional review-metadata 404s were retained and separately classified. This records pageerror and HTTP responses, not a comprehensive console-warning audit. |

Join and username Submit measured 308 × 48 px; Reconnect measured 316 × 44 px. Native button types, keyboard focus and activation were asserted. These receipts cover the listed controls, not every one of the 34 canonical-button migration sites.

### Preserved first failure and exact HTTP contract

The first run is preserved unchanged in `controls/results.json`: nine functional PASS and one HTTP-oracle FAIL. Both unexpected entries were manager GET /api/review-environment 404, once on editor entry and once on full reload.

Read-only source review established that the route exists only in dedicated studio-review-server and studio-review-guest-server wrappers. The original app used by the fixture does not define it. The StudioNextUi provider intentionally maps a non-OK probe to null. The source files, hashes and relevant excerpts are captured in `review-metadata-contract.json`.

The maintained harness now classifies only that exact manager GET 404 and asserts no review notice in the non-review fixture. Other errors, including every server 500, still fail. The second run retained both optional probes rather than suppressing them. This was an overbroad test oracle, not a repaired Save defect or a fabricated test endpoint. The first harness was recovered from the reviewed delta and verified against its already-recorded original SHA-256 before preserving its exact bytes.

## Readiness and intentional failure detection

The existing acceptance bounds were unchanged: five seconds for Spanish gallery availability, fifteen seconds for retry recovery.

| Scenario                                                             | First run      | Repeat with corrected trace |
| -------------------------------------------------------------------- | -------------- | --------------------------- |
| Spanish gallery at 1440 px                                           | PASS, 651 ms   | PASS, 617 ms                |
| Original native preview recovery after removing injected missing CSS | PASS, 1,646 ms | PASS, 1,751 ms              |

The Spanish case asserted the exact Spanish heading, translated filter button and labels, a document width of 1440 px with no horizontal overflow, filter expansion, Escape dismissal and focus restoration.

The negative control intercepted both actual native CSS routes with 404 in an isolated browser. The real UI displayed Preview unavailable; the normal native-ready assertion failed within its 1,200 ms negative-control bound. Restoring the real routes and clicking the original Try again recovered the original native renderer. The successful readiness screenshot is the opening phase of The Big 12, not evidence for all questions or every later phase.

The first readiness run's Playwright locator correctly traversed open ShadowRoots, but its separate document.querySelector trace did not. Thus the raw first trace showed false gallery/native absence despite correct ready assertions. The diagnostic helper was corrected to traverse every open ShadowRoot and the second run verified both galleryObserved and readyNativeObserved. The original trace/result remains unchanged.

This narrows the current risk: the earlier Spanish 5 s and CSS retry 15 s failures do not reproduce on this exact candidate. It does not identify the historical timing failure's cause, establish a performance SLA, or erase earlier failing evidence. Shared-host load at each run start is recorded in the receipts. No page exceptions were observed. Resource cancellation entries remain in the raw traces, including branding/theme.json and a platform intro WAV; they are not presented as a clean-network result.

## Independent visual observations

Four actual screenshots were opened and reviewed:

- controls/editor-second-slide-reloaded.png: the second card, edited form values and original canvas agreed; no overlap was observed in this sampled desktop state.
- controls/reconnect-card.png: the mobile join and reconnect cards fit the viewport; the focused Reconnect ring was visible.
- readiness-shadow-trace/es-1440.png: the translated catalogue heading and filter control were visible; the existing card artwork was preserved.
- readiness-shadow-trace/css-retry.png: the recovered original preview showed its native opening and controls.

These are scoped visual samples, not pixel-diff approval of all scenes or translations.

## Harness verification and evidence integrity

The two maintained executable harnesses passed the configured type-aware Oxlint check with 233 rules, zero warnings and zero errors; Prettier, Node syntax checks and scoped diff checks also passed. Initial style failures and fix logs are retained. Style cleanup happened after the browser runs, so exact run-byte snapshots are preserved separately; the current source checks do not rewrite the historical run identity. A JWT-shaped-token scan of new JSON/log evidence found no match. No storage-state, authorization token, intercepted mail file or customer data was copied into the evidence.

Owned API and site processes were stopped only after their PID, /proc start time, cwd and command matched the recorded fixture. No root, shared or production service was signalled. The synthetic config directory was preserved.

## Remaining scope

Final combined Chromium/WebKit acceptance belongs to the integration lane. These runs do not cover production, physical Safari/iOS, real email/PSTN/payment operations, every account/security lifecycle, all question types, all editor actions, all 36 registered theme references or all 15 scene slots. The earlier native gate still covers exactly its 18 valid native compositions; the other 18 remain outside that gate. Approved-original gaps for Class Files/Story Builder remain explicit elsewhere. This result does not close any of the five assigned Asana tasks.

Machine-readable scenario statuses, expected/observed results, timestamps, evidence paths and boundaries are in `product-canonical-browser-results-20261207.json`. SHA-256 integrity is provided by `product-canonical-browser-sha256-20261207.json`.
