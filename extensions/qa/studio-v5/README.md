# Studio V5 acceptance

Owner: QA/release child of conversation `conv-83b2fce99aed42848b06bb3ae3266bbd`.
Implementation is tested only after the integration owner pins the built source and index SHA.
The current V4 review is not V5 acceptance evidence.

## Browser matrix

`browser.mjs` uses real native persisted guest games and the compiled application.
It requires `--candidate-index` and `--build-receipt`, verifies served index/assets,
creates its own copies, and deletes only those copies. It never reads a production account.
The default groups cover creation from the blank UI, all eleven kinds, a 20+ question sequence,
two-mode content preservation, stable IDs, undo/redo, reorder/delete/duplicate, themes,
the authenticated MCP authoring bridge, 100-card resource checks, actual field geometry,
scroll reachability and keyboard focus. Playwright Chromium and WebKit each run EN and HE.
Installed themes are read from the real picker. Every mode/kind/theme additionally opens and checks the real native preview; Simple previews must be static and explicitly expanded. HE Chromium retains a renderer screenshot for each combination.

The geometry product has 2 modes × 11 kinds × all installed picker themes × 15 required
widths × 2 orientations, independently for each browser and language.
Representative screenshots include every mode/kind at 320, 768, 1180 and 1440 CSS pixels.
Failures retain exact offending measured elements and screenshot hashes.
A restricted `--widths`, `--themes`, `--kinds` or `--orientations primary` run is a focused
probe, not the full matrix. Inspect `report.json` for the actual executed cells.

```sh
NODE_EXTRA_CA_CERTS=ABSOLUTE_LOOPBACK_CERT PLAYWRIGHT_BROWSERS_PATH=/home/d_povarsky/.cache/ms-playwright node extensions/qa/studio-v5/browser.mjs --repo ABSOLUTE_REPO --origin https://127.0.0.1:4391 --local-ca-file ABSOLUTE_LOOPBACK_CERT --candidate-index ABSOLUTE_DIST/index.html --build-receipt ABSOLUTE_RECEIPT --browser chromium --locale he --out ABSOLUTE_OUTPUT
```

Native Safari on a Mac, real iPad Safari/WKWebView, mobile toolbars and an on-screen keyboard
are separate gates. Linux Playwright WebKit is recorded as WebKit emulation.
CSS zoom 125/200% is labeled CSS zoom; it is not represented as physical-device pinch zoom.

## Native API and playback

`api-smoke.mjs ORIGIN OUTPUT INDEX_SHA256` checks guest/account separation, anonymous denial,
actual composite save/readback/stale-revision atomicity, exact uploaded bytes/range,
media account isolation, WSS, and preservation of original seed games. Tokens stay in
process memory and are redacted from errors. Public HTTPS verifies normal TLS trust.

`sequence.test.ts` adds twenty-question mixed quiz/poll playback and all-kind timeline
progression without duplicate questions. It uses the actual native game and coordinator.
Run with the dedicated `vitest.config.ts` on the integrated source.
Also run the existing focused coordinator, presentation-scene, real local telephony
transport and pilot-phone tests. Mock carrier/DTMF is a simulation, not a real phone call.

## Evidence and deployment

Report true passes/failures only, with exact source/index/lockfile hashes and browser version.
Private session state, credentials and tokens must not be committed, attached or archived
with visual evidence. Publish only nonsecret reports, screenshots and checksums.
Guest runtime state and existing browser work must survive deployment; activation and
rollback affect the assigned review service only. Do not deploy Studio V5 to tadazz.com.

## Final candidate evidence additions

The browser harness discovers only actual theme choices, excluding the settings container. It includes an independent case key for browser, language, theme, editor, kind, width, height, and orientation. Twenty installed themes produce 13,200 cases per browser/language and 52,800 across Chromium/WebKit and HE/EN. Theme counts remain dynamic.

Geometry waits for the requested viewport, the committed workspace ResizeObserver state, and three matching samples of the essential header/panel/canvas rectangles. A 15-second deadline fails unstable layouts. It does not wait for expensive paint frames between every geometry read; renderer verification and screenshots retain paint waits. Viewports are monotonic by width to avoid redundant dock/drawer transitions. Compact drawers can be opened with the normal keyboard control during geometry; functional suites retain mouse clicks. The --resume-report option accepts only exactly matching source/index/browser/language evidence and keeps hashes, screenshots, original harness provenance and distinct case keys. It never counts duplicate cases or imports failed cases as passes. Each new run retains its actual harness and geometry source.

Additional groups are media (native upload, picker, Text/Image/Both, add/remove answers, quiz/survey correctness), files (real library download and import for enhanced bundle, authored JSON and Excel), advanced (native element hit testing, inline editing, history, scoped inspector styling and reset), embedded (actual same-origin native app iframe in a wider host), and forms (visible active form screenshots at meaningful widths). The profile group is a timing diagnostic and retains normal geometry/error gates.

Enhanced bundle imports are checked for exact native questions. Authored JSON and Excel legitimately materialize defaults; all three formats must preserve the canonical authored show after remapping card keys, and are reopened in both editors. A real MCP JSON-RPC UI roundtrip is owned by the MCP lane; the browser mcp group is labeled as the native HTTP bridge and is not a connected-plugin rollout claim.

Initial viewport images may show the top of a scrolled card list. Only the separately named form-top, form-answers and form-media images prove active form readability. Original images remain available. CSS zoom and Linux WebKit are explicitly not physical iPad or native Safari evidence.

## Additional release gates

The pointer group uses actual browser mouse clicks after recording target bounds, the element at the click point, and scroll ancestors. The keyboard group verifies the Advanced native question selection buttons with Enter and Space. The focus group records focus events and animation frame timestamps while exercising Cancel, Escape, confirmation and keyboard continuation after a larger edited timeline. The short group checks every visible field and primary control at 320x240, 375x240 and 600x372; the short-modes and widths options permit a bounded diagnostic.

Every geometry case now also scrolls its first and last actual input into view, checks its clipped visible area and pointer hit, and restores all original scroll positions. A probe cannot pass by programmatically scrolling an overflow:hidden ancestor. Header bounds include both axes. These operations run in the same browser evaluation as the horizontal measurements.

Use --account-ready true for release jobs: it observes the ordinary account HTTP200 and populated native game library before the next navigation. The side effect guard intercepts external origins only and blocks their non-GET requests. --intercept-local true exists solely for a labeled interception comparison. Reports retain account transport metadata, navigation failures, runtime errors, source/index hashes and an exact executing harness copy. No account token is written to these reports.

### Save and navigation lifecycle evidence

The focus group checks Cancel, keyboard Escape, and Confirm on a larger authored
fixture, then requires the correct surviving control to retain focus through the
real native PUT acknowledgement. A first restored frame alone does not pass.

Short-height keyboard checks observe the focused field until native browser
scrolling commits; they do not synthesize a scroll for that assertion. Field and
header reachability still reject movement of hidden or clipped ancestors.

The --lifecycle true option records same-origin preview requests and main-frame
navigation without credentials or request bodies. The --library-settle true
option is an explicitly labelled diagnostic comparison only. It does not
suppress page errors and does not establish acceptance of quick library
navigation. Normal acceptance omits this option.

Import checks retain the real HTTP 201 response and derive the new native game ID
from the actual editor navigation, followed by full authoritative authored-show
comparison. They do not depend on an outgoing browser document retaining the
import response body after navigation.
