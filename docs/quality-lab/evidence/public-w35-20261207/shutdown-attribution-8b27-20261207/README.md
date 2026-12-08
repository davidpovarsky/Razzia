# Original 1,250-player diagnostic: strict shutdown remains FAIL

The one authorized original five-room ×250-player execution on 8b27cc34bb763c94bae2d8b683f979f5c61cbd8a passed gameplay and failed the unchanged normal-shutdown gate. It ran from 13:38:05.949785 to 13:39:49.873042 UTC on 7 December 2026. The original wrapper exited 1 with “GateError: Original owned server did not stop normally”; the owned fixture exited via SIGKILL. This receipt does not replace any earlier failed run or admit a shutdown/capacity PASS.

## Exact experiment boundary

The fresh isolated checkout descends from the original df020f039d79c8cc681db9c4feccd60741689f26 baseline and projects only six previously qualified QA files from a91ba489d7a77d5e6f8c214ab4277e3693b66cda. Of the original 1,864 bound files, 1,863 are byte-identical. The one changed existing fixture contains only the approved QA imports/opt-in hook; its stop body and signal tail are byte-identical. Five QA collector/control files are added. All 217 runtime files remain byte-identical to df. The complete 1,869-file/21,388,704-byte vector and 154 dependency links matched both before launch and after exit; seven installed dependency pins also matched during preparation. The root checkout's advancing metadata HEAD is not an experiment input.

The original driver, matrix wrapper, options, resource monitor, strict assertions, signal/cleanup order and workload remain unchanged. The experiment retains five rooms, 250 players per room, 125 reconnects, the 240-second original wrapper, 5,000ms shutdown guard and 1GiB RSS limit per process. Activity remains enabled and durable. The outer 290-second owned-process custody bound did not fire. The previously qualified collector was explicitly enabled; no application guard or behavior change was introduced.

## Original result and cleanup

The original driver reports 1,250 actual participants, a maximum 1,255 concurrent connections including managers, 2,500 accepted answers, 2,500 duplicate rejections and 125 reconnects: gameplay PASS. The original matrix is FAIL because the owned server did not stop normally. Both independent post-exit parsers returned exit 1/INCOMPLETE; diagnostic results do not override the matrix.

The first post-exit observation retained a failed plain-port bind, successful reuse bind and zero LISTEN entries. At 13:41:00.970948 UTC, the separate terminal check found no owned process-group members or zombies, no fixture process, no port TCP state entries, successful plain and reuse binds, and no isolated config. No cleanup intervention was performed. Both observations are retained; this report does not invent a cause for the difference. The full source/link check completed at 13:42:12.067532 UTC and found no changes.

## Recorded prefix and its limits

The original observer recorded only “signals-armed”; it did not observe handler entry. It recorded a signal-send request, the guard firing after 5,001.896755ms and child exit after 5,117.206118ms. Missing entry is not proof of signal starvation.

The new parser validated 16 complete chained prefix records for the same child, ending with 352 completed native-disconnect callbacks and five completed manager callbacks. No final record exists. Its two problems are FINAL_RECORD_MISSING and ORIGINAL_FIXTURE_STAGES_INCOMPLETE. No partial bytes trail the last valid record, but unrecorded execution and final-write timing remain unknown.

Between checkpoint 8 and checkpoint 15, after all five manager callbacks had completed, the child recorded 222 further completed native callbacks over 4,745.623333ms. The summed exclusive synchronous spans account for 2,885.804919ms; preceding completed diagnostic writes account for 2.438623ms; 1,857.379791ms remains unassigned. Process-wide CPU deltas were 2,049,566µs user and 1,628,995µs system. Those CPU values are not attributed to individual methods.

| Measured span in this completed window | Completed calls | Inclusive ms | Exclusive ms |
| --- | ---: | ---: | ---: |
| Native disconnect | 222 | 2,885.804919 | 33.637601 |
| Game disconnect | 222 | 2,827.175683 | 30.075366 |
| Adapter broadcast | 666 | 1,523.210033 | 1,478.945116 |
| Adapter encode | 666 | 44.264917 | 44.264917 |
| Activity participant | 222 | 1,156.934909 | 101.177334 |
| Activity enqueue | 222 | 1,055.757575 | 120.151795 |
| SQLite BEGIN | 222 | 17.015627 | 17.015627 |
| SQLite COMMIT | 222 | 918.590153 | 918.590153 |
| Activity drain | 0 | 0 | 0 |

Nested inclusive spans overlap and must not be summed. Adapter-exclusive time includes all synchronous adapter work other than the separately measured encoder; it is not a pure network measurement. Cumulative maxima in the JSON are not interval maxima. The span collector did not record recipient identities or per-call SQL contents.

Across the validated prefix, 15 preceding completed writes account for 6.674612ms, with maximum 1.083920ms. At least one completed write's duration remains unreported; an unfinished or rejected later write may also exist. No complete teardown attribution, all 1,250 final-disconnect completion, durability-tail proof, Node/environment cause or five-second SIGKILL cause is claimed. The observation is sufficient to direct a source review of synchronous broadcast and durable enqueue work; it does not authorize another run or a behavior change.

## Custody

PUBLIC_SAFE_RESULT.json contains aggregate numeric/source metadata and preserves the failed verdict. private-raw-manifest.json contains exact private paths, sizes and SHA256 hashes for all retained files below:

<PRIVATE_PATH_1>

The raw artifacts remain private. The manifest is a local custody receipt, not evidence of off-host archive preservation. The failed source-preparation marker check and failed controller text-newline hash check are included as preparation-only history; neither launched the application. The original run's execution receipt still says later checks were pending, and the separately timestamped post-source/parser receipts provide their subsequent results without rewriting that first observation.

No production/provider/PSTN operation, deployment, restore, merge, public push or retry was performed. No second load is authorized by this evidence package.
