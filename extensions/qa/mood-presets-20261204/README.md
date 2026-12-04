# Optional mood presets

Task 1219846911648446. Base 6aea3009f019180069131b42bc3530f964d6dec8.

Classic Game Show, Elegant, Fun and Playful, and Dramatic use the eight approved platform recordings in their established roles, with gain/fade variations and optional static gradients. This does not classify the seven new catalogue tracks by subjective listening. Results uses recap. Voting stays the existing answersMusic cue; no additional voting bed. Calibrated timer-end and effects remain unchanged.

Portable cloned packs use the existing AudioExtras schema. Applying/resetting inherited defaults preserves explicit individual music, silence, cue, effect, card and scene overrides. No saved games or private records are migrated. Audition delegates to the existing SoundPackSettings audioRef player; mount, hover and selection are silent. Change, apply, reset and unmount dispose playback.

## Parent integration

SoundPackSettings accepts onMoodBackgroundChange?: (fill: MoodBackgroundFill | null) => void. The type matches BackgroundFill: solid color, or linear-gradient from/to/angle. The checkbox exists only with a callback and starts unchecked. Parent wiring at studio-settings-page.tsx must apply only the global fill and clear its competing global media selection, or reset global fill to inheritance for null, preserving per-card overrides. This checkpoint proves the callback contract, not combined theme renderer integration.

## Verification

30 focused tests (14 new plus 16 existing), full web TypeScript, scoped lint with zero warnings/errors, and 16 actual Chromium groups pass. Browser cases cover real approved audio decode, single playback owner, cleanup, preserved overrides, explicit background updates, all nine locales at 390px, nonzero gradient swatch and text contrast. Hebrew mobile and English desktop screenshots were inspected visually.

The first fixture omitted actual Studio light wrappers/Tailwind sources. Its 15 functional groups passed, but visual review rejected white labels and a zero-height swatch. That result and correction note remain. The corrected fixture imports actual Studio CSS/Rubik/Tailwind sources and adds contrast/geometry checks.

Read-only peer review found no new ownership/inheritance blocker; it did not independently rerun tests. Full types initially required linking the existing MCP dependency installation into this sparse worktree; no installation or lockfile edit.

## Reproduction

    node node_modules/vitest/vitest.mjs run --project web packages/web/src/features/quizz/components/studio/mood-preset-model.test.ts packages/web/src/features/quizz/components/studio/sound-pack-editor-model.test.ts
    node node_modules/typescript/bin/tsc -p packages/web/tsconfig.app.json --noEmit
    node extensions/qa/mood-presets-20261204/browser-check.mjs

The browser harness uses existing /opt/credit-monitor/browser/chrome, loopback Vite, synthetic authoring/session adapters and hash-verified local recordings. Non-loopback requests are blocked. It closes its browser/server. The closed media picker adapter is outside scope.

Parent renderer integration, release build/live deployment, physical listening/projector/Safari/iPad and offline/LAN packaging remain separate gates.
