# TQL-04: native roster redial and reveal-clock CI correction

## Outcome

Source commit: **e16e26836bc2f06a5f93699f16c262d0a38fefc2**. Only `extensions/src/server/p0-telephony-roster.test.ts` changes. There is no production/runtime correction in this commit.

The original CI comparison of phone-visible 0 with a preserved native total (992 in the parent CI receipt) mixed two different states. The phone controller deliberately hides the current question's contribution until the shared result-reveal boundary. The old test wrote private round fields and called its private score function, then expected the true total to be immediately visible on a redial.

The corrected test drives the original manager Socket.IO commands, keeps the real HTTP phone endpoint and native game engine, and independently verifies both sides of the contract: **hidden points before reveal, exact preserved points after reveal**. The original 100 registered / 85 connected after hangup / 100 connected after redial invariant remains unchanged, with no duplicate roster identities.

## Original failures preserved

The unmodified test failed on the older, unbatched isolated branch at the first positive-score assertion. The extensions suite sets `GAME_SPEED=5`, so its ten-second fixture gives only two actual seconds to submit 100 requests. Private `acceptingAnswers` writes bypassed the real timer while time-based scoring still decayed to zero.

Changing only the fixture question duration to 120 seconds, without changing any assertion or runtime code, reproduced the same later failure as CI: phone-visible **0 versus the original native total 899**. The total varies with real answer timing; the contract is exact preservation of each participant's own measured original total.

The original test source is preserved as a deterministic gzip with decoded SHA-256. Both failure receipts remain available. The parent's original CI log is maintained in `docs/quality-lab/evidence/ci-initial/146281794605.log`; this child did not overwrite it.

## Correct native lifecycle

The fixture now uses manager `START_GAME` for opening, lobby and Q1; `END_ANSWER_TIMER` ends voting; `PAUSE_GAME` freezes the real pre-reveal result clock; `RESUME_GAME` lets that clock progress; `ADVANCE` moves through the original native post-result stages into Q2. No private round field is written.

The 120-second question setting supplies a 24-second window under the suite's existing speed factor. The host explicitly ends each question when all expected answers have arrived, so the test does not wait for this whole duration. This is a roster/reconnect correctness scenario; its duration is not a production performance benchmark.

After Q1, all 100 native totals must be positive. Fifteen callers disconnect with their exact totals intact, then redial using fresh CallIds and their original phone identities. While the host has paused the result clock below the 3,000 ms platform boundary, all redial responses must expose 0 and no verdict. The native roster must still hold each original Q1 total.

After resume, the original HTTP endpoint must return every redialed participant's exact Q1 total and correct verdict for the original epoch. The host starts Q2 through normal native progression. The 15 redialed callers answer correctly, and their duplicate answers are rejected. All 15 totals must increase; the other 85 totals must remain exactly equal to Q1. After Q2 reveal, phone-visible totals must equal the corresponding native totals.

## Independent verification

| Check                                      | Result                                                                  |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| Full original roster file after correction | 2/2 passed                                                              |
| Deliberate visible-score-loss fault        | Detected: 0 compared with expected original 989 after legitimate reveal |
| Runtime source restoration                 | Byte-identical SHA-256                                                  |
| Full roster file after restoration         | 2/2 passed                                                              |
| Scoped typed lint                          | 0 warnings, 0 errors                                                    |
| Extensions TypeScript                      | Exit 0                                                                  |

The deliberate fault changes only the controller's post-reveal returned total to zero. Its pre-reveal zero behavior remains intact. Therefore, the new test cannot pass merely by expecting zero everywhere: its exact-score assertion fails after the real reveal boundary. The controller was restored in a `finally` block before the passing rerun.

These are actual loopback HTTP / Socket.IO / native-engine checks with synthetic test callers. They are not PSTN media, physical handset, carrier, DTMF audio or production traffic evidence. Physical telephone acceptance is NOT_RUN after the user explicitly skipped the proposed pilot; the separate runbook is retained as an inactive reference.

## Type-check scope correction

The preceding checkout delivery had passed socket TypeScript, but root's independent web TypeScript gate found an `erasableSyntaxOnly` incompatibility in the new `CheckoutRecovery` constructor parameter property. Root replaced it with an explicit field/assignment and reported all three project type checks and the standard web build passing. That runtime-equivalent repair is owned by the root branch, not duplicated in this test-only commit. Future commerce changes will run extensions, socket and web type checks explicitly.
