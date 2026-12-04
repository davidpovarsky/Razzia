# Native result information clocks — 4 December 2026

Product commit: `3f7e213617f61443e25f0b66f7c8e273e23ca94c`.

## Reproduced defects and repair

The production-base native stage and package clock revealed correctness immediately with Reduced Motion. A newly mounted paused live result also called `finishAll`, exposing a future result. The original result choreography was already implemented; this patch retains it and repairs the information clock.

Reduced Motion now suppresses movement while retaining the three-second correctness embargo and the full five-second quiz result duration. The native clock accepts `resultElapsedMs` from the authoritative live snapshot, and the package clock accepts `elapsedMs` for a newly reconstructed identity. Both freeze while paused. A late reconstruction paints the current state without replaying the verdict cue. Survey results retain percentages/favourite semantics without a correct answer.

Server clock production and live-view wiring are supplied by the separate engine commit `5b3e9632`; this branch does not change server timing, scores or authentication.

## Executed acceptance

| Evidence                        | Observed result                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `evidence/baseline.json`        | Chromium reproduced immediate correctness class, badge and accessible label; scene completion about 38 ms after scene start. |
| `evidence/chromium.json`        | 61 checks passed; zero JavaScript or missing asset errors.                                                                   |
| `evidence/webkit.json`          | 61 checks passed; zero JavaScript or missing asset errors.                                                                   |
| `evidence/focused-tests.log`    | 32 tests passed in four existing regression files.                                                                           |
| `evidence/catalog.json`         | 27 registered theme versions, 20 distinct IDs, 15 declared visual slots each.                                                |
| `evidence/source-manifest.json` | Exact production file hashes and compiled fixture identity.                                                                  |

The browser harness mounts the actual `TadazzV4Stage` and actual package clock hook. It does not introduce a renderer or engine. All answers and votes are synthetic. For each of the 26 registry versions using the V4 original or Classic stage, it checks normal and reduced motion at 1500, 2999, 3000 and 5000 ms. It checks correct CSS classes, visible badges, accessible labels, percentage values and cue emission. Real-time sequences additionally check the complete reduced-motion duration, survey results, frozen reconnect at 1500 ms, resume, late reconnect at 4200 ms, the Family 1.14 scale/z-index accent and return, skip, replay and cancellation after unmount.

`family-reveal-chromium.png` and `family-reveal-webkit.png` capture the active Family correct-answer accent. The Chromium image was visually reviewed: answer text, percentages and the badge remain readable, and the correct card is layered above neighbouring cards.

## Reproduction

From repository root, with existing dependencies:

```sh
node extensions/qa/presentation-reveal-20261204/browser-check.mjs
PLAYWRIGHT_BROWSERS_PATH=/path/to/existing/playwright-cache QA_BROWSER=webkit node extensions/qa/presentation-reveal-20261204/browser-check.mjs
```

`QA_CHROMIUM` overrides the Chromium executable; the authorized development machine used `/opt/credit-monitor/browser/chrome`. `QA_THEME` limits the matrix to one exact theme ID. `QA_LABEL` preserves separate attempt receipts. `QA_BASELINE=1` is only for reproducing the pre-fix implementation and is expected to fail on repaired source. WebKit uses a frozen initial server sample so initial render latency cannot be confused with an early disclosure; the test then explicitly resumes the clock. Each harness operation has a 20-second deadline and an incremental checkpoint. The successful full WebKit run had a 900-second outer ceiling and completed in about five minutes.

## Boundaries

The 26-version browser matrix covers result scenes and their lifecycle, not every screen/viewport/media combination. The Razzia native renderer is a distinct registered engine path and is not mounted by this V4 harness. Third-party package choreography, saved customer games, full Theme Builder publication/save flow, physical Safari/iPad/projectors and production deployment are not established by this fixture. Prior failed harness attempts are retained in the worktree evidence directory: one lacked the production i18n provider, one sampled an unpaused WebKit first frame after five seconds, and one exceeded an insufficient 240-second outer ceiling. They are not reported as product passes.
