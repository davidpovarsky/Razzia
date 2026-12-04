# Original theme answer geometry — 4 December 2026

The single product file is `extensions/src/presentation/original-themes/approved-theme.css`.

## Confirmed defects and correction

The full public-preview sweep of frozen `6aea3009` exposed clipped answer text in Royal Quiz, Neon Arcade and Retro TV. Classic aliases supplied a103px caption height and padding, and an implicit auto grid row could exceed the visible answer card. The correction bounds the row to `minmax(0,1fr)` and gives the original-theme caption its actual slot height/padding. The existing28px result-marker reservation remains intact.

The focused preservation checks then found a second defect: some narrow image cards reserved so much horizontal space for the answer number that the result label overflowed even at its16px minimum. A scoped image-card rule puts the same40px pill above the number row and restores the available width. Icon, colors, minimum font size, authored text, numbering, images, game state and audio are unchanged.

## Evidence and acceptance

`acceptance.json` binds the final CSS, both actual renderer binaries, source comparisons, browser receipts, full web typecheck and formatting logs. Each browser contributes146 distinct accepted states across desktop1280x820 and narrow390x844. The initial focused matrix had134 passes and six badge failures per browser; the final18-case image-result retest in each browser covers all six failures plus every public image-answer question in the six affected original themes. No browser errors or external/mutating requests occurred.

The exact0bb runtime reproduced all three desktop caption defects and Royal/Neon mobile defects. Retro mobile did not exceed the original3-screen-pixel geometric tolerance; its raw negative observation remains. A separate native0bb Retro image-result probe confirms the inherited badge overflow. The governing caption source files are byte-identical between0bb and6aea.

The tests use the actual integrity-pinned public provider/renderer and unmodified source-controlled public games. The after proof appends only the three final CSS rules extracted verbatim into `scoped-layout-patch.css`. This is a focused source-patch qualification, not a claim of a rebuilt release binary. Parent integration must build the exact commit and complete the881-phase sweep.

## Reproduction inputs

The existing full-provider server is at `http://127.0.0.1:42087`, with inputs under `/mnt/development/projects/tadazz-rich-media-picker-20261203/extensions/qa/full-preview-acceptance-20261204`. Its `server.mjs` generates the provider bundle and public projections itself from a frozen source root and loads verified renderer bytes; no ignored translation/CSS fixture is needed. The baseline server recipe and source fixture are included in `baseline/`. It accepts `SOURCE_ROOT`, `SOURCE_REVISION`, `SITE_ROOT`, `RUNTIME_ROOT` and `QA_PORT`, with the extracted0bb renderer path recorded in its manifest.

Run `node geometry-check.mjs` for Chromium or set `QA_BROWSER=webkit` and `PLAYWRIGHT_BROWSERS_PATH` to the owned full-preview QA browser cache. `QA_ATTEMPT=badge-final` selects the bounded final image-result rerun; otherwise it runs the broader initial main-label matrix. `run-types.py` uses the actual `packages/web/tsconfig.app.json`. The named source/runtime servers must still match their recorded revisions; do not silently reuse a rebuilt directory under an old pin.

## Preserved unsuccessful observations

Initial broad sweeps: Chromium1225 pass/104 fail/433 unvisited, WebKit1226 pass/103 fail/433 unvisited. Each had44 genuine caption-geometry failures; other failures came from an incorrect test expectation that authored transition/media/answerRecap phases retain those native names (they map to interlude), explicit textless cinema cards, and one late Chromium logo decode sample. Bounded stops and original receipts are retained in the full-preview QA directory. Neither sweep was labeled complete.

Exploratory CSS probes, initial badge failures and rejected compact badge variants remain identifiable in filenames. `screenshot-manifest.json` hashes110 captures; three representative final captures were visually reviewed. Physical iPad/Safari, owner music audition and live room/phone/score operations are outside this receipt.
