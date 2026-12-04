# MCP version admission and native audio acceptance — 4 December 2026

## Accepted scope

Product source: `e7074437a8f29fb30d02e154189b445a6530d4bf`. QA harness: `fc450170eab9d93cea9300988d0c3ec90c5ad30b`. The original `build-full-show.mjs` produced the widget; the harness uses the original issuer, repository, official MCP client, AppBridge, sandboxed iframe and native stage. It does not replace media playback or the renderer.

All 18 registered references passed all five question phases through MCP: **90 frame admissions**. Each assertion checks the exact theme ID/version, definition digest, renderer ID, selected chapter and frame digest. Actual browser acceptance covers Family Mix-Up 1.1.0 and Royal Quiz 1.0.0 in Chromium and WebKit, each in Hebrew and English: **108 recorded checks**, **40 phase views**, **8 decoded audio sequences**, and **16 screenshots**. The four browser cases each contain 27 checks. The SDK frame total is separate from the browser check total.

The audio probes call the real HTMLMediaElement.play and preserve its promise. They verify silence before an explicit toolbar action, decoded duration/readiness, advancing currentTime at nonzero gain, exact agreement with the admitted current-phase music URL, one looped background owner, mute, unmute and media release after host tool-context replacement. Royal plays its admitted `originals/royal-quiz/voting-bed.wav`; Family plays the admitted platform `tzila-determined-pursuit-20261105.mp3`. Both were observed at gain approximately 0.38. No page errors, CSP violations, unadmitted assets or outbound requests remained. Source hashes stayed unchanged during the run.

## Evidence

`initial-e7074437-deps/receipt.json` is the complete combined receipt; the per-browser/per-theme JSON files retain every check, phase, decoded media sample and play promise observation. `acceptance.json` indexes hashes and counts. The exact widget manifest and physical dependency-input receipt are preserved next to this README. The live generated widget directory can therefore be rebuilt for later sources without relabeling this earlier acceptance.

Two screenshots were visually inspected in addition to the programmatic visible-stage checks: Chromium Family Hebrew voting (`5882010773ce8971928d3daea5fb7e398426587421059506bb573347c9500e6c`) and Chromium Royal English results (`1ffd1ccda622f957583b5264d53da285f3e9ebb88dd3eec0dd1fc0c0f95ff29d`). They retain their distinct original appearance, readable question/answers and bounded stage layout. This is not a claim that every animation frame was visually inspected.

## Preserved setup failures

The first original widget build failed because the inherited common dependency link pointed to an absent directory, so zod could not resolve. The first reconstruction attempt stopped before mutation when reading that absent target. A subsequent local zod link let the original widget build pass. The first issuer launch then stopped before opening a browser because the socket package also lacked its dependency links. The initial generic reconstruction helper stopped at an ambiguous esbuild installation. The scoped helper now chooses the exact declared version or an existing immutable consumer link; it reconstructed 107 declared dependency links only inside this checkout. It made no installs, shared-directory writes, package changes or lockfile changes. Failed logs and exit receipts remain alongside the successful run.

## Reproduction

Use the original widget builder from the checked-out product source, then launch `extensions/qa/phase3-full-show/browser-verify.mjs` with the installed tsx CLI. Set `TADAZZ_FULL_SHOW_DIAGNOSTIC=version-admission`, `TADAZZ_FULL_SHOW_THEMES=family-mixup@1.1.0,royal-quiz@1.0.0`, `TADAZZ_FULL_SHOW_BROWSERS=chromium,webkit`, an isolated `TADAZZ_FULL_SHOW_EVIDENCE` directory and the exact product `TADAZZ_FULL_SHOW_SOURCE_SHA`. On this host Chromium uses `/opt/credit-monitor/browser/chrome` through `TADAZZ_FULL_SHOW_CHROMIUM_EXECUTABLE`; WebKit uses the existing Playwright cache recorded by the command receipt. The optional theme value `all` expands to the exact native registry references. The standard existing harness modes keep their former default Classic/Razzia scope.

## Limits and next source

This is isolated fixture acceptance, not production deployment, ChatGPT/Claude installation or consent, private customer validation, human listening, or physical Safari/iPad qualification. All 18 references were admitted through MCP; native browser rendering was scoped to the two concrete version/asset seams. The run took 467 seconds. Full browser expansion to all 18 was deferred by the coordinator while final live-clock and theme fixes are being integrated. A later source must be built and verified under its own pin; this receipt remains tied to e7074437.
