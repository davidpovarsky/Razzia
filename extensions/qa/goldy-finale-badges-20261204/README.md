# Goldy Family winner and shared result badge — 4 December 2026

Tasks: 1221150885678999 and 1221142637559504. Product base: `0bbde3f0ed0cddb74112b71ac9d187f3c7ad315e`.

## Change

The existing perspective-rendered 3D gold cup receives saturated gold shading and moving studio-strip reflections. The Family winner adds 28 deterministic upward sparks from the bowl, a dimensional gold plinth, and a larger fitted winner name. Existing continuous confetti, local glints, spotlights, positive-score winner selection, tied-name handling, and separate Creating Worlds ending remain in their established owners.

Pause now holds the same plaque entrance animation instance instead of removing and restarting it. The canvas responds to reduced-motion and document visibility changes without a remount. Winner text is above foreground confetti. Reduced motion removes the spark layer.

The shared result badge gains a soft neon finish, with Family using lime over dark purple. Existing reserved badge geometry, answer content, scoring, and per-theme palettes remain. The four leaderboard timings and original customer data are not changed.

The TSX files also receive existing lint/style cleanup; explicit class boundaries preserve the Freunds artwork and first leaderboard row. Actual-renderer assertions cover those two seams.

## Validation

Run from the product checkout:

```sh
node extensions/qa/goldy-finale-badges-20261204/browser-check.mjs
node node_modules/typescript/bin/tsc -p packages/web/tsconfig.app.json --noEmit
node_modules/.bin/oxlint extensions/src/presentation/family-mixup/FamilyMixupScene.tsx extensions/src/presentation/tadazz-show/GoldTrophy.tsx
```

From `extensions`:

```sh
node node_modules/vitest/vitest.mjs run --config vitest.config.ts src/presentation/family-mixup/calm-interims.test.ts src/presentation/tadazz-v4/results-labels.test.ts src/presentation/tadazz-v4/text-answer-layout.test.ts src/server/game/package-leaderboard-metadata.test.ts
```

- Chromium 148 actual first-party stage adapter/renderers: **90 check groups**, **5 final captures**, no browser exceptions or missing source assets.
- The 80 geometry cases cover 10 themes, 2/3/4/5 answers, text/image/question-image/survey, long labels, 0/9/99/100%, and 1280×720 plus 390×844 viewports.
- The remaining groups cover transparent 3D rotation, 72 continuous confetti and 28 upward sparks, persistent animation pause/resume, live reduced-motion changes, long/tied supplied names, no-winner fallback, separate outro, preserved Freunds interim and clean leaderboard.
- **23 focused tests passed**, **full web application types passed**, **2 source files lint clean**, `git diff --check` clean.
- Before/after receipts bind the actual fixture bundles and product source bytes to SHA-256 hashes. Final screenshots remain in the transportable evidence archive. The portrait result is the existing letterboxed stage, not the phone answer controller.

Initial failed checks are retained in raw evidence: a missing fixture locale provider, a fixed 200 ms reduced-motion resume sample under CPU contention (replaced by observing actual restart with a 3-second bound), and two formatter-introduced class-boundary errors caught by source review before final qualification.

## Remaining acceptance

This is local isolated renderer qualification using synthetic public test values. It is not acceptance of a real scored customer room, live server winner selection, a logged-in host, editor navigation, PSTN, or the final integrated production assets. The release owner must rebuild the integrated outputs and safely deploy, then inspect the original Chani room with actual positive scoring, its host and audience displays, pause/resume, tie/no-winner handling, and the separate complete Creating Worlds curtain sequence. Keep both Asana tasks open until their complete production requirements are verified. Never fabricate a winner from roster or stored zero-point history.
