# Authoritative result clock reconciliation

## Why this change was required

A real installed-package room check found that a projector could retain correctness while the server and all three role snapshots were paused before the 3000 ms milestone. A focused browser reproduction then showed the same stale-clock boundary in the original Family V4 stage.

The baseline deliberately lets the local display pass the milestone, then delivers the captured server pause sample of **1135 ms**. The existing native clock stayed at approximately **3166 ms** and the package clock at **3070 ms**. The native correct class, visible badge, accessible answer label and package correct stage all remained present.

## Product commits

- `3fa7ead0c936dbcb0e7b2295cc2b1bb57f44fc7c`: reconcile finite authoritative elapsed time on pause/resume boundaries, every paused snapshot, a changed optional transport connection key, and package reactivation after inactivity. Ordinary running presence updates retain the current running clock. Native V4 seeks its existing result WAAPI effects and repaints percentages/badges/aria; it does not recreate the scene. Imported themes retain the trusted host clock. Connection identity remains separate from semantic result/replay identity.
- `2d26ff3cc03717279fbaea0903d08a18e279f550`: clear only implicit CSS transitions under a card when restoring the information embargo. Visual inspection after the first correction found that a paused CSS border-color transition could preserve the old winner color even after all correctness classes had been removed. The original card keyframes remain unchanged.

The transport caller must pass the current socket connection ID as `transportKey` to `usePackageRevealClock`, `usePackageRevealAudio` and `TadazzV4LivePlayback`. The live engine worker owns that integration.

Package cue state keeps the highest observed milestone for the same semantic result identity. Rewinding an authoritative clock or reconnecting therefore does not replay a previously observed cue. An actual Replay still uses a new semantic identity.

## Verified results

- **37/37 focused tests**: shared reveal timeline, package clock/audio transitions and native transport reconciliation decisions.
- **Full web TypeScript check passed** on the core clock repair.
- **Chromium 7/7 and WebKit 7/7** behavioral groups on the final clock and CSS-transition sources, with zero page errors or missing fixture assets.

The browser check imports the actual Family V4 stage, registry, motion implementation and package clock/audio hooks. The package diagnostic output exposes the real hook state; it is not an iframe renderer. Actual installed-package iframe and simultaneous host/projector/player acceptance remains with the engine worker.

The final browser sequence verifies:

1. A delayed pause at 1135 ms rewinds percentage bars, card accent, correctness classes, badge visibility and aria before paint, then holds both clocks for **3.2 real seconds**.
2. Resume follows the remaining authoritative interval to the 3000 ms milestone.
3. A new transport connection silently reconstructs the same semantic result at 600 ms.
4. Subsequent paused samples obey 2999/3000 ms precisely.
5. Package inactive/active transitions discard the old stopwatch.
6. A later paused correction restores the embargo with ordinary motion.
7. The same correction works with Reduced Motion.

Every hidden state in the final Family checks also asserts equal computed card border colors. The earlier color reproduction captured a correct card at `rgb(38, 73, 199)` versus the other cards at `rgb(245, 202, 119)`, with four paused border-color longhand transitions at 0 ms. The final WebKit screenshot was visually reviewed: all four frames are neutral and the correct badge is hidden.

Unmount also removes the stage. Real rendered CSS/WAAPI animation state is inspected; the clock is not replaced by test fake timers.

## Reproduce the current acceptance

```sh
QA_BROWSER=chromium node extensions/qa/result-clock-reconciliation-20261204/browser-check.mjs
PLAYWRIGHT_BROWSERS_PATH=/mnt/development/projects/tadazz-rich-media-picker-20261203/extensions/qa/full-preview-acceptance-20261204/browser-cache QA_BROWSER=webkit node extensions/qa/result-clock-reconciliation-20261204/browser-check.mjs
```

The fixture binds a random loopback port and closes only its own browser/server. Use the repository's existing dependencies.

Historical modes are `QA_BASELINE=1` against the pre-fix source and `QA_COLOR_BASELINE=1` against core repair `3fa7ead0` before `2d26ff3c`. They intentionally assert the historical defects and are not expected to pass on the final source.

## Evidence integrity and scope

`evidence/manifest.json` records product commits, source hashes and artifact hashes. Receipts retain the baseline and final observations; screenshots preserve both forms of failure and the repaired frame. The final CSS-transition repair was tested before commit, so its receipt's Git HEAD alone is not the complete source identity; the checked source hashes match the committed file.

Three test-harness assertion corrections are retained separately: WAAPI's floating representation of 1135 ms, an absent DOM attribute returning undefined rather than null, and CSSOM exposing border-color as four longhand property names. These failed receipts are not counted as acceptance passes.

No production deployment, customer room, client content, authentication policy, theme design, score calculation or background music implementation was changed by this worker. The final integrated build, actual live transport sequence and production acceptance are separate required gates. The broader 26-version reveal matrix from the earlier presentation-reveal package is not re-counted as a new matrix for these transport-edge repairs.
