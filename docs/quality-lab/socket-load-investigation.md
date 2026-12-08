# Original engine socket load investigation

## Verdict and scope

Functional acceptance for this bounded isolated protocol exercise is PASS. Responsiveness acceptance remains **OPEN / P1 (TQL-11-RESP-001)**. No production capacity, package entitlement, rendered-browser, provider or PSTN acceptance is implied.

The existing original site fixture ran the real Hono application, original Game/RoundManager, original Socket.IO server and actual Activity Intelligence SQLite storage on loopback port 39532. Two original quiz rooms held 125 synthetic players each, plus two managers. Accounts and billing were disabled by the existing isolated fixture; Activity Intelligence was enabled. GAME_SPEED was 1. There were no production requests, provider calls or live customer records.

The driver uses actual manager login, quiz creation, game launch, player session/admission and Socket.IO connections. Native opening/lobby/running transitions are observed explicitly. Its expected scores were declared before execution: exact estimation answers earn 500 then 700 points; far-outside-margin answers earn zero; alternating player groups finish on 500 or 700. It does not calculate the oracle through production scoring code.

Each successful 250-client run verified:

- 250 admitted players across two rooms, 252 simultaneous sockets including managers.
- 500 accepted original-engine answers and 500 explicit duplicate refusals.
- 25 disconnect/reconnect journeys with the same logical player identity and preserved score.
- Exact per-player totals and exactly 500 answer rows in the persisted original results API, with no duplicate scoring.
- Room roster separation and zero failed HTTP health requests.

These bounded runs are not a five-room soak, a physical-device test, a billing capacity qualification or a production SLA.

## Original timings

All values are milliseconds unless stated. ACK is the full accepted-answer ACK followed by its duplicate-rejection ACK, not a single acknowledgement. Runs share a four-CPU development host; host contention and profiler overhead differ. This is diagnostic before/after evidence, not a controlled capacity benchmark.

| Observation                       | Before fanout changes | Union recipient broadcast | Same-turn answer presence |
| --------------------------------- | --------------------: | ------------------------: | ------------------------: |
| Source revision                   |          ae6d8aecd738 |              9e282e790534 |              7a89186a436b |
| Run start UTC, 2026-12-06         |              22:37:31 |                  22:45:03 |                  22:51:00 |
| Host one-minute load at start     |                  2.68 |                      1.18 |                      6.17 |
| Answer + duplicate ACK p95, Q1    |               3194.71 |                   2440.80 |                   2466.95 |
| Answer + duplicate ACK p95, Q2    |               4604.96 |                   3571.38 |                   1991.64 |
| Largest sampled event-loop delay  |               3615.49 |                   3506.44 |                   2315.26 |
| HTTP health maximum               |               4406.71 |                   3352.66 |                   2417.39 |
| HTTP health p99                   |               3178.95 |                   2316.54 |                   1841.76 |
| Actual server active CPU, seconds |                 16.59 |                     13.19 |                     12.28 |
| Maximum server RSS, bytes         |             304340992 |                 294203392 |                 312545280 |

The latest observation still includes multi-second event-loop stalls. The functional ledger PASS cannot close that gap. No invented latency threshold has been used to convert these measurements into capacity approval.

Original per-player, per-round, resource and HTTP observations are in the three respective socket-load.json files and server-metrics.ndjson streams. Each receipt records source hashes, candidate revision, whether the worktree was dirty, runtime configuration, start/end time, shared-host load and explicit limitations. Original artifacts are not rewritten to replace their candidate with a later integration revision.

## Causal profile and narrow corrections

The original pre-fix Node CPU profile contains 35,223 samples across about 45.7 seconds. Among 4,064.175 ms of samples under selectAnswer, Socket.IO broadcast emission was on the stack for 89.13%; broadcastHostPresence for 59.71%; broadcastSessionSnapshot for 52.38%. These inclusive percentages overlap and must not be added. Self time included encodeAsString 26.76%, writev 26.58% and hasBinary 13.39%.

ActivityStore.enqueue appeared elsewhere during HTTP/admission/disconnection, but not in this sampled answer stack. The separate durable-store batching fix is documented in activity-store-recovery.md; this profile does not attribute the answer fanout stall to that store.

The first correction sends the same public snapshot to the explicit union of player and spectator socket IDs once. Socket.IO encodes that payload once and deduplicates overlapping recipients. The manager-private envelope remains separate. The explicit empty-recipient guard remains essential: an empty Socket.IO room set broadcasts globally.

The second correction coalesces only answer-triggered host-presence/extension snapshots within one event-loop turn. Authoritative answer mutation, answer count, ACK, score, phase and roster/revocation transitions remain immediate. Any immediate presence update cancels the queued refresh and uses current state; dispose cancels it too. No scoring interval or countdown was changed.

### Independent observer and fault evidence

Five new tests use real Socket.IO transport and actual original Game behavior. Four preserved audience-scope tests were also rerun at the original clock:

- Exactly one public envelope per selected socket, despite repeated recipient IDs.
- Manager-only fields do not enter public envelopes; outsider receives none.
- Empty public audience cannot broadcast to outsiders.
- Replacement socket receives the current state; the old disconnected socket does not.
- Two same-turn answers produce one latest presence view with both answered flags.
- Phase/end transitions cannot later be overwritten by a queued old-question snapshot.
- Dispose prevents the queued presence and extension snapshot.

The repeated-recipient test failed before the union fix (two deliveries instead of one). Both new presence assertions failed before the coalescing fix. The final combined focused run passed 9/9. Deliberately removing the empty-audience guard made the isolation regression fail; exact original bytes were restored and their hash checked. This is a real negative control for a known dangerous broadcast regression, not a mocked provider test.

## Preserved non-passing runs

All originals remain in the evidence manifest:

| Artifact directory            | Outcome                | Interpretation                                                                                                                                         |
| ----------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| socket-load-20-attempt1       | FAIL                   | Harness assumed one START_GAME command bypassed original opening/lobby; corrected to observe all native transitions. No product verdict from this run. |
| socket-load-250-after         | FAIL                   | Harness argv accidentally selected audience.ts as entrypoint; zero players, server exited cleanly. Fixed in 9e282e790534. No capacity verdict.         |
| audience-delivery-before      | 1 failing assertion    | Real duplicated recipient delivery reproduced.                                                                                                         |
| presence-observer-before      | 2 failing assertions   | Redundant answer presence and queued-frame behavior reproduced.                                                                                        |
| presence-observer-after       | 1 original test failed | GAME_SPEED=10 conflicted with the preserved fake-clock fixture. Recorded as harness configuration mismatch.                                            |
| presence-observer-native-time | 9 passed               | Proper original default clock; no failed or skipped assertion.                                                                                         |

## Dedicated browser CI admission

Commit b5d4a23aedad80230dbe04423ba00d7f9e57acb9 adds a separate mandatory Quality Lab golden journey CI job. It rebuilds the native preview and original account site, uses the dedicated original account fixture, installs Chromium, and runs the independent browser journey. Admission requires exactly that one case, no skips or retries, the original nonempty trace and oracle/wire attachments and exact intended score oracle. The existing independent receipt was checked without rerunning or inflating its browser execution count.

Nineteen focused Python validator tests passed. A deliberate mutation removing the golden job from REQUIRED_JOBS made the independent mandatory-job assertion fail. The source was restored byte-for-byte. These are gate fixtures and a validator mutation, not additional product successes.

The standard config excludes the golden test because its account fixture differs. Actual generic discovery then exposed two pre-existing added managed-client preview cases: 155 observed versus the frozen 153-case identity ledger. The failed result is retained in golden-ci-gates/original153-verification-failed.log. Correct dedicated routing is being coordinated; neither these tests nor the original identities are discarded. The generic identity gate remains blocked until that routing is independently verified.

The pull_request trigger has no base-branch restriction, so integration-branch pull requests are included. The golden job is additionally mandatory in publication admission; it does not waive trusted operator cases or independent final image/production acceptance.

## Reproduction

Use only an explicitly isolated checkout with no existing packages/e2e/.config and available loopback port 39532:

```sh
TQL_LOAD_ISOLATED=1 node scripts/qa/socket_load.mjs 250 work/quality-lab/socket-250
```

Set TQL_LOAD_CPU_PROFILE=1 for the optional bounded Node CPU profile. The driver refuses unsafe initial shared-host pressure for 250 clients, enforces memory limits, and cleans only its own child/configuration. It deliberately refuses to reuse production paths or external endpoints.

Source commits: 0b357115dbab27c43cf63de336b43a66a67ae48f, 9e282e790534efd36ce1e6b524663307d19e0fe9, 7a89186a436bbf0cfe7087c73e3541d81b7ab903. Manifest: evidence/socket-load-manifest.json. Final integrated regression, the remaining latency diagnosis, full capacity envelope, production DR and actual deployed-image acceptance remain separate requirements.
