# Authenticated editor inheritance acceptance — 2026-12-04

This acceptance exercises the original editor, actual account login, normal quiz API, native renderers, original authoring controls, server saves and full-page reloads. It uses only disposable synthetic data under `/evidence/package-staging-bf69699b-themes`, with isolated UI/API ports 3390/3391. It does not establish production deployment or acceptance of all Theme Builder publication workflows.

## Product fixes

- `842d2d066c592a40a605dd97eef4c8d234f91801`: preserve valid inactive card theme scopes when the game changes theme. The resolver ignores their overrides until the matching theme/version returns; it retains their stored data and rejects malformed scopes or a missing selected version. Previously, a Family card switched to Royal became unavailable and fell back to generic native presentation. The same commit removes updates of the parent editor from inside local state updaters: defaults and scenes now merge through pure functional updates of the authoritative saved extras document.
- `dfb98d716f76fd7abd15bd6a034702d594681afc`: use a localized neutral loading status while the actual native module is pending. The existing incomplete-draft and genuine renderer failure paths remain unchanged. Previously, Suspense displayed the generic legacy canvas with a renderer-unavailable marker during a valid load.

## Verified behavior

| Sequence                                                                                                                 | Browser and viewport         | Result           |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ---------------- |
| Login, native quiz creation, Classic thumbnails, Family selection, save/reload                                           | Chromium, 1440 × 1000        | Passed           |
| Extended solid background and automatic contrast across question/answers/voting/results; next question remains inherited | Chromium and WebKit          | Passed           |
| Explicit independent mode removes inherited backdrop/decorations while retaining original Family controls                | Chromium and WebKit          | Passed           |
| Family → Royal → Family, saving/reloading each step and restoring the previous independent scope                         | Chromium and WebKit          | Passed           |
| Restore inherited mode and actual original Family backdrop, save/reload                                                  | Chromium and WebKit          | Passed           |
| Add a transition through the editor; edit title and 7-second duration; save/reload both values                           | Chromium and WebKit          | Passed           |
| Same complete authoring sequence through the original compact editor drawers                                             | WebKit, 1024 × 768           | Passed           |
| Original Undo/Redo controls for game theme and transition duration; title preserved; redo survives save/reload           | Chromium, 1440 × 1000        | Passed           |
| Hold the actual native module request, observe loading, release and observe original Family stage                        | Chromium, English and Hebrew | Passed after fix |

The two full editor sequences and the history check recorded zero caught/uncaught JavaScript or React errors. The initial isolated environment intentionally disabled theme installer/workspace endpoints and provided no custom branding/review endpoint, so their expected 404s are retained in the receipts. An initial development-only font realpath 403 was resolved in a QA-only Vite wrapper allowing this exact checkout plus the existing immutable weekly dependency directory; production Vite configuration was unchanged. The passing runs have no font failures.

Automatic contrast was enabled through the real editor checkbox and persisted on all four question slots. Its sampled contrast indicator passed, and the resulting screenshot was inspected. This is not a blanket claim about all text colors, arbitrary media or physical projector contrast.

## Regression evidence and boundaries

- `baseline-update-warning.json` records the real React warning before the updater fix. That early harness also incorrectly expected independent mode to remove Family renderer identity; independence is a backdrop/decorative boundary, and the corrected test verifies that contract.
- `baseline-theme-switch.json` records the actual Royal switch failure before the shared resolver fix.
- `loading-baseline-en.json` records a controlled real-browser load: generic legacy nodes = 1 and renderer-unavailable while the native module was held, then original Family after release. The same assertions pass after the fix in `loading-en.json` and `loading-he.json`.
- The first WebKit attempt waited on lazy thumbnails in a closed compact drawer. The main native canvas was already rendered, with no JavaScript errors. The final harness opens the original drawer controls and completes the same sequence; this was a test setup correction.
- 36 focused resolver, inheritance and rendered-inheritance tests passed, including new dormant-scope and malformed/missing-version regressions. Another 26 existing history/draft and thumbnail tests passed. Logs are retained.
- Earlier cold development loads were retained in raw worker evidence. No broad claim about production cold-start latency is made here.

Independent mode deliberately retains semantic native controls and game logic. The test checks removed inherited backdrop, veil and decorative parts, not an alternate generic renderer.

## Provenance

The Chromium full sequence ran with the four-file `842d2d06` change present before commit, atop `6692d1fe`; the source manifest records exact file hashes. WebKit/history ran after the commit. Loading receipts similarly record the exact changed file hash before the small commit was created. These are explicit worktree-to-commit correspondences, not claims that a dirty HEAD already contained the later commit.

The editor UI is compiled from this worktree. Preview build metadata and server runtime artifacts were pinned separately to root integration `7d34a8e3`:

- renderer JavaScript SHA-256: `8c0e7c6c12ceebc0a24e7b1fe13eeddcf2fbc9117d55fe7400b5c1ba4ccf141e`
- renderer CSS SHA-256: `2472a52c59888d1a1fcb9cb2328586de56d559a8a55866879aef3cafcf584480`

The temporary copied generated pin was used only for QA and is not part of either product commit. A verified private copy of the artifact set later allowed the root integration directory to be rebuilt without changing the QA runtime. No duplicate assets/dependency installation was required.

## Reproduction

Use the existing seeded QA launcher `scripts/qa/start-package-server.ts` with its normal account verification/bootstrap and startup snapshot guard. Account email configuration uses the existing synthetic sender, not a real mail service. Do not point these scripts at production or a customer data store.

The browser scripts read the synthetic password from that existing launcher without printing it. They use a real login token only in process/browser memory. Configure the isolated site Vite server and API ports above, and a matching verified preview runtime/pin.

```sh
node --import ./extensions/node_modules/tsx/dist/loader.mjs extensions/qa/editor-inheritance-20261204/browser-check.mts
QA_BROWSER=webkit PLAYWRIGHT_BROWSERS_PATH=/path/to/existing/playwright-cache node --import ./extensions/node_modules/tsx/dist/loader.mjs extensions/qa/editor-inheritance-20261204/browser-check.mts
node --import ./extensions/node_modules/tsx/dist/loader.mjs extensions/qa/editor-inheritance-20261204/history-check.mts
QA_LOCALE=en node --import ./extensions/node_modules/tsx/dist/loader.mjs extensions/qa/editor-inheritance-20261204/loading-check.mts
QA_LOCALE=he node --import ./extensions/node_modules/tsx/dist/loader.mjs extensions/qa/editor-inheritance-20261204/loading-check.mts
```

The history/loading scripts reuse the passed disposable Chromium fixture, not customer content. Browser jobs were serialized. The full sequence writes a separate synthetic fixture for each browser.

Worker: `/root/themes_animation`; conversation `conv-bf69699ba549495aab6760a772ec4a66`; run `chat-2f03e03fe63b45ceb1f134fe90c54d34`. Integration and production release remain with the root owner.
