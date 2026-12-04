# Controlled responsive survey reveal acceptance

## Product changes

- `36922f4ff23ce224d534fc745e2326c4d0eb6ee1` connects the existing `TadazzSurveyCards` presentation to an optional authoritative reveal state, pause flag and elapsed sample. Controlled mode cancels/disables its old local RAF. Existing authored CSS entrance animations are sought to the same elapsed sample in a layout effect; a paused reconstruction therefore remains visible at its actual position. Accessible percentage labels use the displayed percentage.
- The accompanying CSS commit puts the existing favourite pill above the positioned photo and bounds its width to reserve the numbered badge. No replacement renderer or theme design was introduced.
- `86c10b4e3ac4612410867156fc381517d9574e42` is a separate type-only repair for seven compiler errors in existing editor drag announcements and the root route error callback. The installed Dnd-kit `Announcements` and router `ErrorComponentProps` types are used. It does not change UI behavior.

## Verified behavior

Focused component/timeline tests: **19 passed** (7 card tests, 12 timeline tests).

Real browser acceptance: **8/8 groups in Chromium and 8/8 in WebKit**, at a 390 × 844 mobile viewport. The harness imports the actual production survey component, stylesheet, shared reveal calculator and original Razzia Button through PlatformControlsProvider.

1. A controlled paused result reconstructed at 1500 ms displays 70%/18% of authored 80%/20% targets, both visually and in aria labels. Two existing CSS entrances seek to exactly 1500 ms and remain there during 3.2 real seconds. There is no leader indication and no component RAF.
2. An eight-second authored entrance resumes, advances, and pauses again at the exact 1900 ms sample.
3. At 2999 ms there is no favourite. At 3000 ms the first choice becomes Audience Favourite. Survey cards never receive a correct-answer signal.
4. English and Hebrew favourite pills paint in front of photos, remain unclipped, and do not overlap numbered badges on the narrow viewport.
5. Replay changes the epoch and clears the previous favourite. Reconstructing a paused result seeks its entrance instead of leaving a newly mounted card transparent.
6. Reduced Motion suppresses animations while keeping the 3000 ms information milestone.
7. Taking control of a previously uncontrolled result cancels its existing RAF.
8. Unmount leaves no component RAF or CSS animation.

Both engines reported zero JavaScript page errors. Before/after screenshots are retained, including the original favourite pill hidden behind the photo. The after WebKit Hebrew screenshot was visually reviewed and the complete pill is visible above the photo.

The complete web TypeScript check also passed after the type-only callback repair:
`node node_modules/typescript/bin/tsc -p packages/web/tsconfig.app.json --noEmit`.

## Reproduction

Use the repository's existing dependencies; no installation is required.

```sh
QA_BROWSER=chromium node extensions/qa/survey-controlled-reveal-20261204/browser-check.mjs
PLAYWRIGHT_BROWSERS_PATH=/mnt/development/projects/tadazz-rich-media-picker-20261203/extensions/qa/full-preview-acceptance-20261204/browser-cache QA_BROWSER=webkit node extensions/qa/survey-controlled-reveal-20261204/browser-check.mjs
```

The fixture listens on a random loopback port, renders the actual component, and closes its own browser/server. It does not contact production, create games or modify accounts. It uses a real browser CSS animation clock and real waits; the supplied reveal samples represent the contract owned by the live game clock.

## Evidence and provenance

`evidence/manifest.json` pins product sources and artifact hashes. Browser receipts include the compiled fixture hash, exact component/calculator/Button hashes, observations, and checkpoints. The CSS was tested before its commit, so the receipt's Git HEAD alone is not the complete source identity; the recorded source hashes are authoritative. Early receipts and screenshots under `before-badge-layer` show the already passing clock fix before the separate badge layering correction.

This package verifies the controlled component and its existing responsive styling. The real server/socket and simultaneous host/projector/player integration is owned by the engine worker and must wire all three optional props. This is not a production deployment receipt, a complete Theme Builder workflow, a complete visual review of all themes, or an audio decoding test.
