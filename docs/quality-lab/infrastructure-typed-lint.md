# Infrastructure typed-lint triage and bounded cleanup

## Verdict and baseline

The actual full root lint at 14e132d76122835894607e36b8405afa1dc3ae71 failed: 11,049 errors and 49 warnings across 2,102 files. Previous CI stopped before lint and provides no lint PASS evidence. Global lint remains OPEN and normal release remains NO_GO.

The root rule configuration was byte-identical to d062464226c000fcd6b114ed22d8ea0014643f0d before this lane's exact historical-evidence classification. No nested tracked Oxlint configuration exists. The human output yields 11,045 located diagnostic entries, including 8,650 on files unchanged since d062 and 2,395 on changed files; these displayed counts do not replace the renderer's complete summary. The separate QA project-context correction has causal receipts in qa-typescript-context.md.

A detached, clean d062 checkout with its own workspace aliases and the same installed toolchain produced 214 diagnostics on the seven owned maintained paths already present there. The same seven at 14e produced 224; six newly authored paths contributed 179, totaling 403 across 13 files. This is an actual targeted baseline comparison, not an inferred full-root baseline.

## What changed

Safe fixes were applied only to explicitly listed maintained infrastructure/runtime/harness paths after retaining the original diagnostics. No dangerous or suggestion fixes, rule suppressions, broad exclusions, commerce source changes, product source changes, or raw evidence rewrites were used.

The runtime keeps explicit nullable initial state, the same environment bounds and evidence mapping, and the same operation-specific monitoring failures. ActivityStore's private stateless helpers are static, query options are named, and sparse metric/reconciliation dictionaries correctly retain optional values instead of deleting necessary fallback guards. Existing public funnel and audit call signatures stay compatible. The page cursor fails explicitly if an impossible empty continuation is requested. Native observer tests use the real socket event contract and preserve all privacy, recipient, score, final-state, disposal and cardinality assertions.

The protocol load harness retains its original server, 10-client join batches, native host opening/lobby/running order, two answer bursts, duplicate refusals, 10-percent reconnect exercise, exact independent score/result ledger assertions, deadlines, resource limits and billing-disabled scope. Named sequential phase functions and promise chains express required ordering without asynchronous loops. The receipt now also pins the actual harness SHA-256. The storage lab keeps the actual child SIGKILL, real SQLite lock/rollback and separate-directory snapshot restoration; stdout/stderr decoding and receipt-object typing are explicit.

The final scoped lint contains **two existing errors**, both public ActivityStore signatures exceeding the three-parameter style threshold: funnel (four) and audit (five). Both occur in the actual d062 baseline. They remain visible with exit code 1; the root gate has not been relabeled green. All newly authored owned paths are clear under the unchanged root rules. A public API migration was deliberately left outside this bounded cleanup.

## Regression evidence

Across two focused executions, 29 unique cases have passing case/file receipts: 17 existing ActivityStore cases, six real Socket.IO audience/cardinality cases, and six failure/rollback/monitoring cases. The first combined execution had a configured 52-second outer deadline and no retrieved aggregate result; its completed 17+6 file receipts are retained without inventing an aggregate PASS. Only the six previously unevidenced cases were rerun; that separate run completed with exit 0 and six passes.

Original JSON lint output, exact commands, source hashes, the targeted d062 baseline and unmodified test logs are retained in evidence/typed-lint/. triage-summary.json records the scope and remaining failures. A 20-client original-engine smoke and a 400-record real storage crash/restore will be recorded separately at the committed cleanup source; until those receipts exist they are NOT_RUN. No production load, provider calls, real payments or customer data are involved.

## Committed-source harness acceptance

The original-engine harness completed at source 84f0c9a09a5082674fa07e42a23384efa8440fcf: 20 real Socket.IO protocol clients in two original rooms, 40 accepted answers, 40 duplicate refusals, two reconnects, and exact persisted score/result ledgers passed. The monitoring lab at the same source accepted 400 actual records, killed its original writer with 100 durably queued, recovered all 400, preserved 200 events per tenant and zero for an empty tenant scope, rejected an actual SQLite lock, then retried once and verified a separate-directory snapshot restore. Both processes returned 0.

These are bounded functional regressions of the maintained harnesses and source. They do not replace the root's 250-client measurements, prove production capacity, qualify a paid participant tier, verify PSTN, or constitute production disaster-recovery acceptance. The measured timings are retained in the original artifacts without a comparative speed or SLA claim. The independently observed responsiveness P1 and full-root lint failure remain open. The original source/hash receipts are listed in evidence/typed-lint/committed-harness-manifest.json.
