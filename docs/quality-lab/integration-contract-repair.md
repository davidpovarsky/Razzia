# Integration audit and repair — 7 December 2026

The draft integration remains **NO_GO**. Successful component runs do not qualify a later source, a production image, a payment provider or a real telephone call.

## Reproduced integration failures

The original PR21 CI logs are retained under `evidence/ci-initial`. The generic Web build failed because seven runtime extension entry points were not exported. The production-specific alias build had hidden this boundary. The platform gate found 34 raw controls in 13 maintained files, and seven non-English locale bundles lacked six required keys each.

Commit 565074ed5d003e88b399ebbf7b5ae1a5f984593d adds exactly seven explicit exports and an independent production-import resolution test, supplies all 42 translated values, and uses the existing unstyled canonical Button for the 34 controls. The control migration preserved handlers, attributes and children; the original inverse-transform comparison is retained. A checkout recovery constructor was changed to an explicit field assignment for the Web project's erasable TypeScript syntax requirement. No business behavior was intentionally changed by that constructor edit.

The focused pre-fix contract run had 4 passing and 9 failing tests. The corrected run had 28 passing tests. All three corrected TypeScript projects passed and the standard Web build passed. These results are in `evidence/integration-contract-repair`. The first verification failed because the new worktree lacked nested MCP dependency links, and because the checkout constructor really violated the Web compiler setting. The first attempt at a full pnpm build did not start: its historical absolute executable path was absent. That original exception is preserved in `initial-job-notification.json`. No successful full pnpm build is claimed.

Formatting changes are isolated in 54048cb5. Immutable historical inputs and evidence remain byte-preserved. The initial write timed out after 180 seconds; the subsequent check found three remaining maintained files. Those three were formatted separately. Final whole-tree format/CI verification remains required.

## Whole-suite findings

At 4eaad2d5d5b88019cec7c6c54aa02abfcddecae8, the root suite passed 1090/1090. The extension suite passed 2859 and failed 16 assertions. A further motion suite could not load its original tracked reference in the sparse checkout; the exact Git blob was restored and all 40 motion cases passed in a separate run. The original failed suite was not rewritten.

The phone roster fixture bypassed the original host lifecycle and expected scores before the lawful reveal. Its replacement uses actual Socket.IO commands, retains all 100/85/100 identities and exact score assertions, and catches deliberately lost revealed scores. The native rollback fault injector targeted an obsolete public copy path; the corrected test fails an actual private restoration copy and catches a deliberately restored dangling reference. These are test repairs with original failures and mutations retained.

Five native theme/source contract failures were reviewed against the real registry and original markup. The historical Family definition digest is retained unchanged. A separate seven-field provenance-only privacy correction pins the current definition and every unchanged field; actual saved native files, current admission and strict rejection of the old cached digest are covered. No legacy runtime hash alias or customer-name restoration was added.

## Answer broadcast finding

The independent actual Socket.IO test reproduced two redundant TOTAL_PLAYERS events for two answers while membership remained three. Commit 14e132d76122835894607e36b8405afa1dc3ae71 removes only that answer-path count broadcast. ACKs, answer-progress events and the real kick count remain tested. All 74 selected original game/handler/audience/scope tests passed.

At that exact committed runtime, the original 20- and 250-client probes both passed their bounded functional oracles. The 250-client probe used two rooms of 125, with 500 accepted answers, 500 duplicate rejections, 25 reconnects and independently checked persisted score ledgers. Billing was disabled; these were protocol clients, not rendered browsers, paid-cap acceptance or PSTN.

**Responsiveness remains open.** The latest 250-client run observed ACK-plus-duplicate p95 of 3.819 seconds and 1.504 seconds across the two rounds, maximum event-loop delay of 2.781 seconds and maximum health latency of 3.591 seconds. Shared-host contention varies. The previous coalesced run had different timings; these measurements do not prove a general latency improvement and no timing budget was relaxed.

## Newly executed lint gate

Once the real typed-lint executable was available, the complete root lint ran and failed with 49 warnings and 11049 errors across 2102 files. The original 5.3 MB log is retained in `evidence/answer-cardinality/typed-lint.log`. Earlier CI had stopped at formatting and never executed lint. Scope/configuration/baseline triage is in progress. These diagnostics must not be described as 11049 proven customer bugs, nor as a passing CI gate.

## Remaining acceptance

Current checkout storage/fairness defects are being repaired separately. The combined source needs fresh browser, full-suite and CI receipts. Real provider sandbox confirmation/retry behavior, authorized PSTN for all three public lines, original StoryBuilder artwork, physical devices, sustained multiroom capacity, candidate image/configuration qualification and final owner acceptance remain unverified. No ordinary production deployment is authorized by these results.

## Explicit user decision

At 2026-12-06T23:57Z the user instructed the coordinator to skip the proposed real PSTN calls and document that choice in Asana. Those scenarios are NOT_RUN by user instruction, not waiting for handsets and not successful. The decision is recorded on TQL-04 and the master task. Other verification continues.
