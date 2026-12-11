# Original packages: actual native scene evidence

## Delivered source

Original restoration remains frozen separately at `41fd7c88dfb0a18e67bea2947a2defacf3225181` (PR38). This footer wave is `afcacc73de143f04f189e5549a06bf134d3d870d` on `design/tadazz-original-package-footers-20261211-a98c060f`.

The change reduces the question/results footer top margin in Number Quest 1.2.0 and Time Travellers 1.0.0 from `clamp(20px, 4.2vh, 34px)` to `clamp(16px, 2vh, 24px)` and updates each package manifest's CSS hash/byte count. These are the only four product files changed. Original package art, fonts, JavaScript, snapshot semantics and customer data are preserved.

[Open the gallery](gallery.html), [exact PNG manifest](GALLERY_MANIFEST.json), and [visual review](VISUAL_REVIEW.json).

## What was actually rendered

The fixture imports the actual production `ThemeSandboxHost` and uses native SDK v3 snapshots and the real `sandboxDocument` output with the unchanged sandbox/CSP contract. Canonical package JS/CSS/assets are loaded from native compiler bundles. There is no substitute theme renderer, CSS injection, regenerated art or forced iframe enlargement.

Data are deliberately synthetic and labelled QA/בדיקה. All remote and non-GET requests are denied. This verifies local native scene rendering; it is not authenticated account, private install, catalogue admission or production acceptance.

| Pass | Source | Actual cases / PNGs | Main coverage |
|---|---|---:|---|
| Baseline |41fd7c88|42 /51|All eight native scenes for each original package at 1365×768 EN; Hebrew iPad 1024×768 and phone 390×844 long-text, edited-opening, long-name, large-score states; sampled motion, pause and reduced motion|
| Focused scrolling |41fd7c88|12 /26|Actual pointer wheel in document and bounded roster/leaderboard lists; verifies access to final rows and footers|
| Exact revised native bundles |afcacc73|8 /15|NQ+Time question/results EN desktop; stress results HE iPad and HE phone, including actual scroll to final answer/footer|

Every baseline PNG, all 14 new scrolled-view PNGs, and all 15 final PNGs were personally opened: 80 explicitly enumerated images in `VISUAL_REVIEW.json`. The 12 repeated initial-viewport images in the scroll pass are retained but are not double-counted as separately opened. The committed 41-PNG gallery is a curated subset. Complete immutable captures remain at `/mnt/development/projects/tadazz-original-packages-native-evidence-a98c060f`.

## Visual conclusion and limits

The old Time iPad footer ended at 771.67px in a 768px viewport; NQ ended at 768.11px. The corrected native outputs end at 755.42px and 751.86px respectively, leaving 12.58px and 16.14px of visible lower inset. All six tested desktop/iPad candidate footer bounds meet the focused 8px inset check. EN desktop NQ question footer now ends at 750.20px.

Reviewed long Hebrew answer text, answer numbers, percentage labels and correct-answer labels remain distinct. Existing long phone results intentionally scroll vertically; actual wheel-to-bottom captures show the final answer and footer completely. Existing bounded rosters/leaderboards were similarly exercised; this does not assert that every long list fits in one viewport.

No new overlap/contrast defect was observed in the candidate cases. The entire NQ and Time compiled JavaScript and embedded-assets maps are byte-identical to their baselines. Each entire compiled CSS differs only by its intended footer declaration; see `receipts/OUTPUT_DELTA.json`.

Remaining work is explicit:

- Hebrew lobby connected counts still say singular `מחובר` for multiple participants in all three packages; this copy issue was identified but is outside this two-package spacing change.
- Independent Quality acceptance and native private install/select/save/reopen have not been performed here.
- Staff public content/mapping remains gated: its original 34-question draft has 18 school-specific unfilled questions Q7–24 and four missing photos. Nothing was written to customer games or published.
- Native running/paused/reduced-motion samples were inspected; no FPS, animation smoothness or live-backend clock certification is made.
- Child-frame full-content CDP capture is unsupported in this browser process layout. The evidence is actual top/scroll viewport captures, not a stitched image or resized iframe.

## Canonical build and integrity

Baseline reuse was allowed only after all 42 current SDK/compiler source pins and all 31 non-manifest archive payloads matched. Manifest JSON objects also matched; formatting-only byte differences were not treated as source changes. The shared native host bridge has 245 hashed inputs; every input and output was rechecked before the candidate capture, so no unnecessary host rebuild occurred.

Only NQ and Time were repacked and compiled after the source change. The unchanged guarded native `package-build-worker-systemd.py` ran in its existing admitted `tadazz-external-parity-compile-494bee86-20261210` source/store with unique synthetic jobs, no pending-job conflict, no guard relaxation and no deletion/reclassification of prior jobs. Verified read-only links reused the identical dependency cache; no installs or cache writes occurred. Engineering was notified before compilation.

The two native worker jobs completed in 15.6 seconds with 331,788,288-byte combined peak owned memory. Source/dependency pins remained unchanged, children closed, and compiled JS/assets matched baseline. See `COMPILE_RECEIPT.json`, `DEPENDENCY_PREFLIGHT.json`, `PACK_RECEIPT.json` and the archive/bundle/proof hashes in `AFTER_RUNTIME_LOCATOR.json`.

| Capture | Elapsed | Peak owned RSS | Runtime errors / denied outgoing requests |
|---|---:|---:|---:|
| Baseline |42.922s|715,276,288bytes|0 /0|
| Scroll proof |22.828s|851,173,376bytes|0 /0|
| Candidate |12.314s|849,141,760bytes|0 /0|

The candidate source remained clean at afcacc73. Main port 45430 and child port 35665 were confirmed closed; no owned processes remained. The resource controller enforces 150 seconds, 1 GiB aggregate owned RSS, 80 MiB output, ≥3 GiB starting available memory and disk floors.

## Reproduce the focused candidate on the retained GCP environment

Coordinate sole ownership of port 45430 first. Use a new output path. The harness checks exact source/locator/bundle hashes and all retained host bridge inputs before opening the browser. The paths below are intentionally explicit and do not install dependencies.

```sh
python3 /mnt/development/projects/tadazz-original-packages-native-evidence-a98c060f/harness-v4-after/run-bounded.py   capture   /mnt/development/projects/tadazz-design-staff-recovery-20261211-a98c060f   afcacc73de143f04f189e5549a06bf134d3d870d   /mnt/development/projects/tadazz-original-packages-native-evidence-a98c060f/unique-review-output   /mnt/development/projects/tadazz-original-packages-native-evidence-a98c060f/harness-v4-after/native-check.mjs   /mnt/development/projects/tadazz-original-packages-native-evidence-a98c060f/build-02   /mnt/development/projects/tadazz-original-packages-native-evidence-a98c060f/canonical-afcacc73/AFTER_RUNTIME_LOCATOR.json
```

This command requires a worktree whose HEAD is the tested product commit; this QA-only commit is intentionally separate. If Engineering composes a new source tree, provide a separately pinned locator and compare the current host/SDK inputs first. Do not merely change the expected SHA to bypass a changed input.

The checked-in harness copies preserve the exact executed fixture, controller and drivers for baseline, scroll and after modes. The reports' `newPackageCompilation:false` means no package compilation occurred inside that capture command; the two exact new bundles were canonically compiled immediately beforehand and are identified by the locator/compile receipt.

The locator receipt was frozen before the final capture, so its planning-only pending fields preserve that point in time. The final status is in VISUAL_REVIEW.json and AFTER_REPORT.json.
