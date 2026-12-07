# Paused result percentage label parity

## Current result and scope

The display-only source correction is qualified by the actual Motion paint regression, its deliberate fault and restoration, and the scoped TypeScript checks. The final five-file format check passes. The unchanged 233-rule lint check still **fails** on eight historical diagnostics, with **zero introduced diagnostics**. Fresh original Chromium and WebKit execution of the added exact integer parity assertion is **NOT_RUN**.

The native animation clock, result bars, reveal milestones, correctness cues, scoring and original browser deadlines retain their existing behavior. This is not whole-scenario acceptance or a release approval. Detailed source pins, original receipt hashes and gate commands are in [result.json](result.json); the private original files are bound by [private-evidence-manifest.json](private-evidence-manifest.json).

## Historical observation and its limit

The original de42 full-show report recorded six passing cases under the existing assertions. Its Chromium authored-result receipt recorded server elapsed time 1060 ms, native host time 1059.9999999999986 ms, reloaded spectator time 1060 ms, and displayed values 26% and 27%. The existing assertion allowed up to five percentage points.

The target card had 75% of votes. The original paint path rounds the target percentage multiplied by clamped elapsed progress. The two native times straddle a half-integer boundary. The historical clock and text samples were separate, non-atomic calls; this arithmetic and the controlled reproducer do not establish which exact historical DOM paint produced the two recorded labels.

The corresponding WebKit receipt recorded 2094 ms and 52% for both displays. Neither original engine receipt established a visibly painted partial reveal before the pointer action. The original six passes remain historical evidence; they do not admit the new exact-equality assertion.

Original evidence hashes:

- Chromium receipt: 4fa9546dd1a9a596226e47abdf1848c41fb0cbbbdc9c12f3658952aee3c4d47a.
- WebKit receipt: 89983acecf71e19a5dcc58fe496719bd88eaac00f473c568a87d0c77ad9f0fd8.
- Original full-show report: b169088dcd7d5d6a7944b140d8f214043eb9e7d54c5677090bd3b66e62c9f944.

## Exact source change

Motion's existing pause method accepts an optional authoritative result elapsed time after its existing countdown argument. It retains this value only in the survey-results scene and only when it is finite and nonnegative. The existing repaint is invoked after a valid paused authority is captured.

Only the numeric percentage label uses that paused authority. The native bar and native clock continue to use their original progress. Resume, stop and a subsequent scene clear the held value. Explicit finish and reduced-motion behavior retain their prior semantics.

The two existing live-paused Stage call sites pass the same server-derived elapsed value already used by live playback. The pause effect passes liveResultElapsedMs; the newly committed paused scene reads livePlaybackRef.current?.resultElapsedMs. The imperative preview pause path remains unanchored.

The existing full-show case gains an independent exact integer percentage equality assertion immediately after the original five-point comparison. Its 150 ms clock alignment, 400 ms freeze, partial-phase bounds, 180 s case limit, 20 s expect limit, votes, ledger and finale assertions remain present.

## Meaningful controlled verification

The regression imports actual TadazzV4Motion and drives its original result paint path with controlled Element, Animation and RAF adapters. The synthetic animation deliberately returns the observed approximate host time when assigned 1060 ms; an independently reconstructed display returns exact 1060 ms. This proves the original paint calculation and the proposed label behavior under a controlled native hold. It is not a browser or native compositor acceptance test.

| Invocation                                               | Observed result                                                                        | End time, UTC   |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------- |
| First preimage preparation                               | Zero tests; missing existing motion dependency link                                    | 13:54:02.952001 |
| Original Motion, same boundary after the link correction | One selected assertion FAIL, 26 received versus 27 expected; 15 intentionally filtered | 13:58:28.706995 |
| Fixed source                                             | 16 PASS, no failures or skipped cases                                                  | 14:00:13.436054 |
| Actual label-anchor bypass                               | Same selected assertion FAIL, 26 versus 27; 15 intentionally filtered                  | 14:00:42.378539 |
| Exact source restoration                                 | 16 PASS, no failures or skipped cases                                                  | 14:01:06.291985 |
| Later test-helper extraction and formatting source       | The same 16 controls PASS                                                              | 14:31:30 batch  |

The actual fault changes only the label expression from labelProgress back to native progress. The assertion and test body remain unchanged during the fault. Byte-exact source restoration is recorded before the restored run.

The 16 controls cover the observed boundary, reconstructed-display equality and continued frozen paints, undefined/NaN/infinite/negative authority, zero authority, unpaused behavior, resume, stop/new-scene isolation, another scene, explicit finish, the reveal milestone and one normal correctness cue, reduced motion with the information embargo, disabled percentages and zero votes. The original 30 s unit timeout and separate 60 s owned-process bound are retained.

## Source gate history

All runs used the original configuration and rules; no ignore, rule override, waiver or baseline suppression was added.

| Frozen source | Format         | Original configured lint                                                   | Actual TypeScript / unit evidence                                                                              |
| ------------- | -------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 05893ac4      | Four-file FAIL | 13 errors: eight historical and five introduced                            | TypeScript 7.0.2 extensions, web-app and supplementary E2E leaves PASS                                         |
| 3efb50d1      | Five-file PASS | Nine errors: eight historical and one newly exposed export-padding error   | Same 16 controls PASS; actual extensions TypeScript 7.0.2 PASS                                                 |
| 7b21411e      | Five-file PASS | Eight historical errors, zero introduced, zero warnings; overall lint FAIL | No repeat: prior 16-unit and extensions type evidence reused after exactly one newline in the test-only helper |

The final format/lint batch ended at 14:34:22.788985 UTC. The source fingerprints were unchanged and both owned process groups, including zombie entries, were absent. Its raw aggregate remains FAIL because lint fails; the narrower introduced-diagnostic correction is qualified.

The five initial introduced diagnostics were fixed by one Motion blank line, extraction of the unchanged SyntheticAnimation class/constants into a test-only helper, and block bodies for three forEach callbacks. The moved class/constants were byte-identical after removal of export prefixes, before deterministic formatting. All 16 case bodies were preserved at extraction.

The final helper correction adds exactly one newline between exported constants. Removing that newline restores the preceding helper byte for byte. This justified reuse of the immediately preceding 16-control and extensions TypeScript results.

The earlier web-app and supplementary E2E type results are reused with the reviewed difference explicitly recorded: Motion gained one blank line; Stage's deterministic formatting removed an optional trailing comma; the E2E file stayed byte-identical; the remaining changes are confined to the new test/helper. A separately prepared AST comparison proposal was **not executed**. No AST or additional comparator-fault result is claimed.

### Eight remaining lint diagnostics

| File              | Rule                            | Current line | Existing statement                       |
| ----------------- | ------------------------------- | ------------ | ---------------------------------------- |
| motion.ts         | capitalized-comments            | 1101         | Existing useLayoutEffect comment         |
| motion.ts         | max-params                      | 1007         | Existing six-parameter resultEffect      |
| motion.ts         | multiline-comment-style         | 1005         | Existing result-clock block comment      |
| TadazzV4Stage.tsx | curly                           | 262          | Existing syncResults conditional         |
| TadazzV4Stage.tsx | no-nested-ternary               | 654          | Existing originalFamily render selection |
| TadazzV4Stage.tsx | padding-line-between-statements | 251          | Existing livePaused guard                |
| TadazzV4Stage.tsx | padding-line-between-statements | 261          | Existing resultElapsedMs guard           |
| TadazzV4Stage.tsx | padding-line-between-statements | 263          | Existing livePaused branch               |

Historical classification compares the exact path, rule, message and original statement text with the authenticated de42 lint artifact, not merely the total error count. These diagnostics remain failures requiring their own repair.

## Preserved preparation failures and custody

The first unit attempt executed zero tests because the tiny isolated checkout lacked an existing peer dependency link. Only the installed motion 14.1.0 link was added; no package installation or configuration change was made.

A later MCP launch returned an internal error. A subsequent readback observed no output directory or matching owned process. It remains a tool error with no execution observed.

The first source preparation inventory included historical QA JSON and exceeded the 24 MiB budget. It stopped before source writes. The final exact text/config/import closure materialized 1,940 files totaling 17,401,888 bytes. No public assets or full checkout were materialized, and workspace aliases remained bound to the owned tree.

All original unit reports, failures, source gate output, setup guards and restoration receipts remain private. The manifest includes preparation files and proposals as well as actual executed evidence; its file count is not a count of independent tests or artifacts. Draft maintained documents are preserved separately before this final summary.

## Integration handoff and remaining acceptance

Base: 72906c4fd751eade5ac920d02aa56d3fcfe481e9.

Source chain:

1. 3ddab835e77a3146f7ea11fc28189026590f2c65 — original-paint regression.
2. 05893ac478c5b17d2dc2c6ce56fc653de1cfde74 — display anchor, two Stage call sites and exact browser assertion.
3. 3efb50d1f8ac1b19520e05b9ac03e40b6851c94c — introduced style corrections and test-only helper extraction.
4. 7b21411e2ea8071d2cc6b279f60c92909a47f67e — one helper export-padding newline.

The final five file hashes are in result.json. Root owns integration and any later combined CI/build. Fresh original Chromium and WebKit exact-parity execution remains required. This lane performed no app build, real browser, production, PSP, payment or PSTN action for this correction.
