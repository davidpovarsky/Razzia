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
