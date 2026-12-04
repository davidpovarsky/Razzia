# Native control wrapper verdict layout — 2026-12-04

## Proven failure and repair

The actual managed-client Family projector at 1280×720 showed five answers with the second correct. Its correctness label overlapped the 100% badge and bottom result bar, and the answer text shrank. The original native Button inserts a content wrapper. Direct-child CSS selectors therefore did not match the authored verdict pill or the reserved answer/results geometry.

Product commit: `cb5e2baa599e1355ef11af0214768dbcea609dca`, based on integrated product source `74be508e60e8c9c978e1b3b37bc577cab60bf0f2`. The intervening `5e735546` is the existing QA-only startup bootstrap correction, equivalent to engine commit `9c8edcb0`.

Only six selector relationships changed in `tadazz-v4.css` and `family-mixup.css`. The existing native components, neon pill styles, answer/results lanes, Family design, original two-second enlargement and return, result clock, and sound events remain the product implementation.

## Acceptance

| Evidence | Chromium | WebKit |
| --- | --- | --- |
| Real platform Button provider and five-answer Family fixture | 8/8 groups passed | 8/8 groups passed |
| Correctness embargo | Hidden at 2999 ms | Hidden at 2999 ms |
| Start, middle and end of correctness emphasis | 3200 / 4200 / 5000 ms | 3200 / 4200 / 5000 ms |
| English, Hebrew RTL, Reduced Motion | Passed | Passed |
| Natural two-second native movement and return | Passed | Passed |
| Survey Favourite without a correct answer | Passed | Passed |
| Unmount cleanup, page errors, missing assets | Passed / zero / zero | Passed / zero / zero |

Geometry assertions verify the original control provider is active; the verdict badge is absolutely positioned; its rectangle does not intersect the answer, percentage, result bar or answer number; its label fits inside the pill; and the winning answer's fitted text does not become smaller than the first answer. Natural playback uses the existing native result clock; the harness observes it and does not create a renderer or substitute game clock.

The first complete fixed Chromium screenshot was visually reviewed: the neon pill sits above the correct card, all answer text remains legible, and the 100% and blue result bar are separated. The initial real-room screenshot is retained for comparison.

## Files and provenance

- `fixture.tsx` imports the production `TadazzV4Stage`, theme resolver, `PlatformControlsProvider` and original web `Button`.
- `browser-check.mjs` bundles that fixture against repository source and serves the original local public assets.
- `before-chromium/` records the original wrapper failure.
- `after-chromium/`, `after-webkit/` contain receipts and screenshots; each receipt hashes the actual source and built fixture.
- `harness-title-frame-font/` retains the initial harness failure caused by measuring the outer text frame instead of its fitted inner span.
- `harness-css-blockification/` retains the harness failure caused by expecting computed `inline-flex`; absolute positioning computes it as `flex`.
- `before-family-wrapper-selector-fix/` preserves the incomplete first candidate. Fixing the generic badge selector alone exposed the still-unmatched Family-specific pill and padding rules. The final product commit repairs both.
- `source-manifest.json` records retained file hashes.

This is a focused native-provider browser acceptance. It does not claim production deployment, complete gallery acceptance, or the final simultaneous host/projector/player live-room run. Root owns integration/deployment; the engine worker repeats the actual live-room flow with this exact CSS candidate.
