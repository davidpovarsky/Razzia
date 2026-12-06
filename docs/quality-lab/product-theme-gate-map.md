# Product theme gate map and remaining browser diagnostics

This is a read-only reconciliation of existing QA mechanisms, followed by preparation of two focused diagnostics. It does not certify the current candidate or production. New browser outcomes must retain their exact source revision, artifact hashes, engine, timestamps and raw evidence.

## The historical 196 checks

The preserved claim in `extensions/deployment/branch-reconciliation-20261206-lobby.json` is 196/196 checks across 29 registered themes, explicitly marked synthetic. The corresponding runner is `extensions/qa/unified-lobby-20261206/browser-check.mjs`; its fixture uses the original presentation adapters with synthetic PIN and telephone data.

The partition is 29 latest theme definitions × 6 configurations = 174; three selected renderer families × two viewports × three join modes = 18; two roster roles, one locked PIN and one settings assertion = 4. These are lobby geometry, telephone/PIN formatting, QR visibility, web join link, roster separation and settings checks. They do not establish a real room, make a PSTN call, or cover the complete scene set. The runner has a hard-coded Chrome executable and evidence directory. It must be parameterized before reuse in this environment so the earlier evidence remains unchanged.

## Current native renderer gate

The reusable all-version gate is `extensions/qa/phase3-full-show/browser-verify.mjs` with `version-admission.mjs`. It reads the 18-entry native composition library through `getNativeShowLibrary()`, admits each exact version in that subset through the real isolated issuer and official MCP client, then renders the original production stage through AppBridge and a sandboxed native iframe. Authored draft data is synthetic; the renderer, media, protocol and browser are real. Exact hashes of physical sources and public assets are verified before and after the run.

Build from the final repository root, after the native preview and site builds finish:

```sh
node extensions/src/mcp-app/widget/build-full-show.mjs
```

The optional `TADAZZ_WIDGET_PUBLIC_ORIGIN` must be an exact HTTPS origin and defaults to `https://tadazz.com`. The gate intercepts matching asset requests using the hash-verified local original assets; it does not depend on public production connectivity. The build produces `extensions/src/mcp-app/widget/dist/full-show.html` and `full-show-artifact.json`.

Run from the final candidate's `extensions` directory, using a fresh evidence directory:

```sh
PLAYWRIGHT_BROWSERS_PATH=/mnt/development/tooling/tadazz/ms-playwright \
TADAZZ_FULL_SHOW_DIAGNOSTIC=version-admission \
TADAZZ_FULL_SHOW_THEMES=all \
TADAZZ_FULL_SHOW_BROWSERS=chromium \
TADAZZ_FULL_SHOW_SOURCE_SHA=<exact-final-40-character-revision> \
TADAZZ_FULL_SHOW_EVIDENCE=<new-absolute-evidence-directory> \
node --import tsx qa/phase3-full-show/browser-verify.mjs
```

Run WebKit separately with `TADAZZ_FULL_SHOW_BROWSERS=webkit` and a separate evidence directory. Leave `TADAZZ_FULL_SHOW_SKIP_VERSION_SDK` unset: the SDK admits all 18 versions in the native composition library and all five question phases. The global theme registry contains 36 versions; the other 18 are not routed through this gate. The machine-readable map lists the global, native-gate and unrouted references separately. Runtime discovery remains authoritative and any difference must be reviewed.

For each browser/version the gate checks the third question's five chapter kinds in Hebrew and English, exact theme/version/definition/renderer/frame digests, visible native content and direction, no leaked private notes, real native media decoding and advancing time, gesture gating, mute/unmute, disposal and unchanged draft content. It records screenshots for voting and results. This is not acceptance of all 15 theme slots, all authored questions, human listening, physical Safari/iOS, authenticated host/display equivalence or original customer artwork.

## Older gates requiring migration

| Gate                                                                         | Useful original mechanism                                                                                            | Why not run unchanged                                                                                                                                                                           |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extensions/qa/original-themes`                                              | Original renderer and account/browser journeys for the original eight themes                                         | Public catalogue assumptions still require 18 games and old source/operator locations; current published catalogue has 11 games.                                                                |
| `extensions/qa/approved-themes/themes-acceptance.mjs`                        | Six approved 1.1.0 themes, native slots and full game flows, image choices, tie/zero-vote geometry, pause and motion | Requires missing historical `.approved-qa` account/build/expectation receipts and older catalogue fixtures. Native component fixture data is synthetic and does not validate Socket.IO scoring. |
| `extensions/qa/presentation-engine-20261204/browser-final/run-partitions.py` | Original renderer/provider phase export                                                                              | Fixed historical inventory of eight public games and associated question/chapter counts includes retired public entries. Do not fabricate old receipts or run old cleanup/operator controllers. |

The preserved approved asset manifest `docs/extensions/plans/approved-themes-20261129/asset-provenance.json` identifies 12 backdrop/poster files for six themes. `product-approved-asset-integrity.json` compares the current committed bytes with those exact preserved hashes. A hash match proves preservation of those files; it does not establish current scene layout or approve unavailable School Files/Creating Worlds originals.

## Readiness failures and exact retest

Earlier raw evidence remains unchanged in `product-evidence-20261207`. The Spanish 1440-pixel gallery failed its 5-second visibility assertion; native CSS fault detection passed, while retry recovery failed its 15-second readiness assertion. A later screenshot showing content cannot retroactively pass an earlier bound.

The new `extensions/qa/product-readiness-diagnostic.mjs` retains those same 5-second and 15-second bounds. It records 100 ms read-only DOM state transitions, font readiness, long tasks, request timing, page errors and screenshots with separate start/end timestamps. It first verifies the candidate revision and exact served site-index hash, captures the native renderer manifest hash, and checks the revision again at completion. It uses only the loopback candidate application.

Run with `TQL_PRODUCT_ORIGIN`, `TQL_CANDIDATE_ROOT`, `TQL_EXPECTED_REVISION`, `TQL_PRODUCT_EVIDENCE_DIR` and the shared `PLAYWRIGHT_BROWSERS_PATH`. The output directory must not already exist. The first case also verifies the actual Spanish heading and expanded filter labels fixed in 49c073b559788b2053166f554d90d712d0e56f1c. The second intercepts only the native CSS paths with a known 404, requires both fallback requests and an unavailable state, proves that the ordinary readiness assertion fails, removes the interception and retries through the actual button.

At preparation time these new browser runs are **NOT_RUN**, awaiting the final integrated artifacts. No timeout has been raised and no screenshot has been used to turn a failure into a pass.

## Dedicated managed-client preview routing

The two managed-client preview specifications belong to `packages/e2e/playwright.package-runtime.config.ts`, which explicitly matches them and provides real seeded account services, the built site, and an HTTPS runtime. Standard Playwright discovery should preserve the original 153 identities while these two cases run in a mandatory dedicated lane on Chromium and WebKit. Four dedicated executions must be identified and required; exclusion alone is insufficient.

The fixture requires Linux, `TADAZZ_REMOTE_QA=1`, writable `/evidence/package-staging-[a-z0-9-]+`, OpenSSL, prebuilt native/site artifacts and free ports 3190, 3191, 3192 and 3194. It directly seeds and verifies three synthetic `example.invalid` accounts, so no email delivery is needed. The generated self-signed localhost TLS certificate uses unprivileged ports. Provider credentials and egress are not required.

The installed-package case additionally requires the real isolated package builder. The dedicated Playwright configuration does not start it. The tracked `scripts/qa/package-build-worker.py` is an operator-side broker requiring a pinned toolchain image and host Docker access; it runs each build without network, with a read-only root/source, an output-only mount, UID 65534, dropped capabilities and resource limits. The game server must never receive the Docker socket. The legacy `run-package-browser.py` references a historical container and external worker copy and must not be invoked blindly. Routing ownership was transferred to the infrastructure agent; no workflow was edited by the product agent.

## Scope correction recorded during source review

The first prepared map in d4bd379a conflated the 36-entry global theme registry with the 18-entry native composition library used by the MCP gate. This was caught before any browser acceptance claim. The original map and checksum remain recoverable in that commit; product-native-gate-scope-correction.json records the exact boundary and remaining 18 references. The active run on 4eaad2d5 is limited to the 18 native references. No result for the other 18 may be inferred from it.
