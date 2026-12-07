# Original Socket.IO functional CI gate

## Purpose and limits

`scripts/qa/socket_load_ci.py` wraps the existing original-engine load
driver. It does not replace the game, fake Socket.IO, accelerate the clocks
or infer capacity from unit-test counts.

The gate runs the reviewed **20 and 250** participant scenarios sequentially,
then introduces a known score fault in the isolated checkout and requires
the original 20-client scenario to reject it. It preserves original raw
receipts, server metrics, logs and independently checked durable ledgers.

This is **protocol functionality acceptance only**. There is no invented
latency threshold. The original TQL-11 task requires measured objectives
but does not supply a numerical latency budget. The additional per-room
matrix, including five simultaneous rooms and its preserved shutdown
failure, is documented in [socket-load-matrix.md](socket-load-matrix.md).
Long-soak and rendered-browser requirements remain separate gaps.
Accounts and billing are disabled by the original isolated fixture; this
gate proves neither purchased-tier capacity nor authentic PSP/PSTN behavior.
PSTN calls remain NOT_RUN under the user's explicit deferral.

The profile and product-audience decision are documented in
[answer-progress-contract.md](answer-progress-contract.md). No 16 ms delay
or manager-only answer-progress optimization was applied.

## CI invocation

Use an independent fresh Linux job with the existing repository
`.github/actions/setup` action. That action installs Node 26, pnpm 11 and
the frozen workspace dependencies. The gate itself needs Python 3.9 or
newer and the original installed Node/TypeScript runtime dependencies,
including the extensions' `tsx` loader. It needs no browser installation,
frontend build, paid provider credentials or external endpoint.

The evidence path must be new and **outside the checkout**:

```sh
TQL_SOCKET_CI_ISOLATED=1 NODE_ENV=test \
  python3 -B scripts/qa/socket_load_ci.py run \
  --candidate-sha "$(git rev-parse HEAD)" \
  --output-dir "$RUNNER_TEMP/tql-original-socket"
```

The job must upload that complete directory with an always-run artifact
step and fail if evidence is absent. Capture the actual Node/Python versions
in the job log as well. A 15-minute job timeout leaves room for the three
bounded original processes and cleanup; that timeout is an execution
safeguard, not a product latency objective.

Run the evidence-validator negative tests separately with:

```sh
python3 -B -m unittest discover \
  -s scripts/qa -p test_socket_load_ci.py -v
```

The existing Quality Lab Python test discovery also includes this file.

## What must be observed

For each 20/250 scenario, the verifier requires:

- The exact full candidate commit, original driver hash and all six source
  hashes captured by the original driver. The tracked checkout must remain
  unchanged before and after each unmodified run.
- Original `GAME_SPEED=1`, Activity enabled, accounts/billing disabled,
  two-room configuration and loopback transport.
- Exactly 20/250 participants and 22/252 simultaneous connections including
  managers; two original answer rounds, one accepted and one refused
  duplicate submission per participant per round.
- The independently expected per-question and cumulative results for every
  participant, both durable result ledgers, unique room membership,
  original submitted answers and native completion.
- Two/25 reconnects, respectively, matching the existing driver's cadence.
- All ten original ordered phase checkpoints and nonempty real HTTP/server
  metric observations. Metrics retain their raw scope and shared-host load.
- No game/reset errors or HTTP health failures, and orderly owned-server
  termination.

A PASS string alone, stale candidate, partial participant list, wrong
personal score, wrong durable score, cross-room ledger entry, missing phase,
nonfinite metric, empty receipt or resource hold cannot pass this gate.

Latency values remain visible in the verification summary, including the
original accepted-ACK-plus-duplicate-refusal metric. They are not silently
converted to a single-ACK metric. One-second server samples are labelled
at interval end and can straddle transitions; missing short-phase samples
are not fabricated.

## Real engine negative control

The wrapper requires explicit `TQL_SOCKET_CI_ISOLATED=1` and rejects a
production environment. It preserves any existing fixture configuration.

After both unmodified scenarios pass, it changes exactly one reviewed
original-engine expression: the estimation maximum score becomes one point
too high. The source mutation anchor must occur exactly once or the wrapper
stops for review.

The unchanged original 20-client driver must then fail its first-answer
score oracle. The verifier requires all 20 clients to have joined, the
actual wrong score **501** to appear in original personal-result evidence,
the expected score **500**, the original assertion failure and exit code 1.
A startup error, resource hold, unrelated game error or successful driver
cannot substitute for detection.

The original file is restored in a `finally` block. Its exact hash and the
tracked checkout must match again before the suite may pass. Interrupted or
timed-out owned subprocess groups are terminated; cleanup is confined to a
fresh fixture directory carrying the original exact ownership marker.

The Python unit tests mutate copies of a preserved actual 250-client
receipt to verify rejection of false-green evidence. Those synthetic
validator fixtures are explicitly separate from the actual engine fault.

## Artifacts and current validation

Each run creates:

- `suite.json` with the exact candidate, source hashes, completed probes,
  negative-control outcome and explicit remaining gaps.
- `original-20` and `original-250` with original `socket-load.json`,
  `server-metrics.ndjson`, server/driver logs, execution receipts and strict
  verification summaries.
- `score-fault-20` with the deliberately failing original engine run.
- `mutation-source.json` with original, mutated and restored source hashes.
- `manifest.json` with the byte counts and SHA-256 hashes of all retained
  artifacts.

Implementation candidate: **f61dabd43c3c083e7ce0294d01beae80c6887ebe**.
Sixteen evidence-validator tests pass on the preserved original 701
250-client receipt. The first actual wrapper attempt failed closed at
20-client startup with a local `EADDRINUSE` collision before admission.
That original failure is retained; it is not a product-scoring verdict.
The one fresh retry passed locally from **2026-12-07 00:59:41.518169 to
01:00:50.574566 UTC**, on Node **24.22.0** and Python **3.12.3**. Both
unmodified scenarios passed the original driver and the independent receipt
verifier. The actual score-fault20 run failed at the intended first-answer
assertion with 501 instead of 500; the exact original source hash was
restored. GitHub's Node26 execution remains a separate acceptance run.

| Observation                              |  Original20 |  Original250 |
| ---------------------------------------- | ----------: | -----------: |
| Accepted answers / refused duplicates    |     40 / 40 |    500 / 500 |
| Actual reconnects                        |           2 |           25 |
| Exact durable ledgers                    |           2 |            2 |
| Join p95                                 |  227.069 ms |   317.580 ms |
| Question1 ACK plus duplicate refusal p95 |   21.945 ms | 1,052.518 ms |
| Question2 ACK plus duplicate refusal p95 |   23.133 ms |   763.522 ms |
| Largest recorded event-loop delay        |   91.750 ms |   973.079 ms |
| HTTP health maximum                      |   37.851 ms | 1,029.283 ms |
| Shared host load before / after          | 0.88 / 0.81 |  0.83 / 2.01 |

These are functional CI validation measurements, not a controlled
performance comparison or closure of the responsiveness finding.

The observer recorded three distinct listener lifecycles, each followed by
an empty port, in this accepted retry. It did not establish the cause of
the first attempt's transient bind collision; no unproven port/runtime
fix was made. The first failure, retry, real score fault, source restoration,
toolchain, and observer records are preserved in
[evidence/socket-load-ci-20261207/manifest.json](evidence/socket-load-ci-20261207/manifest.json)
with 38 artifacts and both stored/decoded hashes.

Local raw receipts can mark the working tree dirty because of untracked
owned evidence. The wrapper separately verified no tracked diff and exact
original runtime/driver hashes throughout each unmodified run. CI evidence
is written outside its fresh checkout.

The root integration owner supplies the workflow job and same-head GitHub
acceptance. Local wrapper completion does not establish that branch
protection requires the new job, nor does it authorize a production release.
