# Studio question actions: native component evidence

Product source: `9dc663096a38adde6a0874a956ad61be2fb665c9`, based on exact deployed recovery reference `2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7`.

Only product file owned by this Design lane: `packages/web/src/features/quizz/components/studio/studio-question-shuffle.css`. Engineering owns the question-library TSX export work independently.

## Actual defect and scope

The retained full Editor screenshot `/var/lib/sentinelx/uploads/tadazz-qa333-xlsx-phase4b-screenshots/05-reload-preserved-opening.png` shows import labels cut inside approximately 61px-wide buttons in a 235px sidebar. Its SHA-256 is `cb26aac51a2067386367104a3d4756854dec947d7c5636ef919d1552b8664565`. It was personally opened.

The old CSS laid two import controls and the icon-only shuffle group on one row. The web Button renders an inner div, so the old direct-span ellipsis selector did not constrain its text. The product change makes the import columns fit their available width, uses full 14px labels and 44px targets, and gives the labelled Shuffle control a full row with a separate 44px More control.

## Fixture boundary

The fixture imports the actual production StudioQuestionImportControls and StudioQuestionShuffleControls, actual web Button, platform Button/Menu/Tooltip/Dialog, Rubik Variable fonts, production i18n resources, web Tailwind CSS, Studio CSS and native direction/theme providers. It uses the existing createDefaultQuizExtrasV2 and computeCanonicalBaseDigest contracts for two explicitly synthetic questions.

Only the two editor/account context hooks are supplied by a QA memory fixture. Import writes are denied. No credentials, account reads, customer updates, database writes or production route are used. This is actual component acceptance within controlled panel dimensions, not full authenticated Editor acceptance. Wrapper text is explicitly labelled QA.

The baseline is reconstructed without a new checkout: the driver first proves that the only tracked product difference from exact 2fa is the one CSS file. Before compilation reads that file's exact git bytes; all other actual source inputs are identical. All 3,222 before/after compiler input keys are resolved and retained. Their effective source hashes must match except for the one declared CSS file. The compiler emitted different minified local names in the two same-length JavaScript outputs; both raw hashes are retained, and no byte-identity or normalized semantic-identity claim is made. Native web Tailwind and eager locale glob compilation use the retained compatible dependency cache; no dependency install or cache mutation occurs.

## Actual acceptance

[Open the before/after gallery](gallery.html), [personal visual review](VISUAL_REVIEW.json), [immutable screenshot hashes](SCREENSHOT_MANIFEST.json), and [complete capture report](receipts/CAPTURE_REPORT.json).

The sealed browser pass completed 16 states and 20 PNGs in 24.864 seconds, with 727,179,264-byte peak owned RSS. Every PNG was personally opened. It had zero runtime errors, blocked requests or candidate layout failures. All 3,254 physical source/dependency/locale/Tailwind hashes were rechecked before and after capture; source stayed at 9dc. Port 45430 was confirmed closed, with no owned or global browser process remaining.

| Context | Viewport | Panel / actual inner action width | Candidate |
|---|---|---|---|
| Narrow sidebar, EN/HE |1365×768|235 /195px|Full labels, no clipping; 44px import targets; English Shuffle wraps naturally to 57px height; separate 44×44 More|
| iPad drawer, EN/HE |1024×768 with touch|320 /280px|Full 14px labels and 44px targets|
| Wider drawer, EN/HE |1365×768|480 /440px|Two import columns, full-row labelled Shuffle, separate More|
| Phone, EN/HE |390×844 with touch|390 /350px|Stacked full labels, 44px targets, correct direction|

The baseline reproduces the clipped labels in the narrow panel and its icon-only Shuffle state. The candidate's native controls remain readable in every captured size. Ordinary More-menu opening, Escape closing and focus return worked in both languages; ordinary Excel-button clicks opened the native single-file chooser with `.xlsx` acceptance. No file was chosen or imported.

No further product edit was needed. Chromium viewport/touch emulation does not establish physical iPad/Safari acceptance.

## Integration boundary

The captured product is exactly 9dc on base 2fa. Engineering's newer selected-library/export TSX changes were not present in this capture. Preserve those changes when composing this CSS-only commit; do not replace their component with the old branch's TSX. Newly composed selected-state UI requires its own relevant acceptance. This wave has no authenticated account, customer import/save/reload, production or independent Quality claim.

Complete retained runtime: `/mnt/development/projects/tadazz-editor-toolbar-native-evidence-a98c060f/pass-05-sealed`. Complete sealed outputs: sibling `pass-04`. Raw JavaScript hashes are different and preserved, while all 3,222 effective input keys match except the intended CSS file. This source comparison is the evidence boundary; no normalized-output equality is asserted.

## Reproduction contract

Run the checked-in run-bounded.py with mode capture, an exact product-source worktree, the full product SHA, a fresh output directory, sealed-capture.mjs, and the exact retained pass-04 build directory. No recompilation is needed for that pinned input. The full native-check.mjs is retained for a deliberately new source build when needed. Port 45430 must first be explicitly assigned to this lane. The controller enforces 150 seconds, 1GiB aggregate owned RSS, 80MiB output, at least 3GiB available starting RAM and disk floors. Existing unrelated Big12 formatting/test logs in this reused worktree are preserved.

## Setup attempts retained

Four finite setup attempts occurred before any browser launch. The first lacked a context export required by the production editor barrel. The second encountered a JSON import-attribute metafile key, and the third encountered native inline CSS. The final compiler pass resolved all 3,222 keys for both variants and produced the exact two bundles, then stopped at an overly strict fixture-only JavaScript byte-equality assertion.

The executed public-preview privacy bridge supplies native inline CSS handling. The new JSON attribute normalizer is explicitly recorded as newly added; no prior executed coverage is implied. All raw keys, physical source hashes and transformed CSS hashes are retained. Unknown virtual namespaces/queries/import attributes reject collectively before browser startup.

The evidence-only sealed-capture.mjs reuses the complete pass-04 bundles. It validates every sealed metadata receipt and raw output hash, compares the entire effective source graph, and rehashes all physical source/dependency/locale/Tailwind inputs before and after the browser pass. It never compiles or modifies product source.
