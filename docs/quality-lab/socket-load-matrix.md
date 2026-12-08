# Explicit original-engine socket matrix

## Scope and compatibility

The original positional driver commands `20` and `250` continue to mean
total protocol clients distributed over two rooms: ten and 125 clients per
room. They do not mean the purchased 20/250-seat plans.

The new explicit interface names both dimensions:

```sh
TQL_SOCKET_CI_ISOLATED=1 NODE_ENV=test \
  python3 -B scripts/qa/socket_load_ci.py run-matrix \
  --candidate-sha COMMITTED_FULL_SHA \
  --rooms 5 --seats-per-room 50 \
  --output-dir /absolute/fresh/path/outside-checkout
```

Supported room counts are 1, 2 and 5; supported per-room counts are 20, 50, 100
and 250. Invalid, ambiguous or larger values fail before a server is started.
The run wrapper executes one selected case. It does not automatically move
to a higher load.

The real fixture runs original Hono, Game, Socket.IO and Activity Intelligence
at GAME_SPEED=1 on loopback. This is source-process execution, not a deployed container; an image digest is therefore not applicable. Actual local Node and Python versions are retained per case. Accounts and billing are disabled. These runs
therefore measure original protocol functionality, not a purchased licence,
rendered browsers, actual PSTN, a PSP, or production capacity. PSTN remains
NOT_RUN under the user's explicit instruction to skip it.

## Independent oracle

Every participant has an independent expected per-question and cumulative
score. The two original answer rounds, accepted ACK followed by refused
duplicate, original native phases and durable result checks are retained.

Schema2 additionally requires:

- A unique live game and saved quiz for each room.
- One contemporaneous observation of every room in the question phase, with
  its manager and every requested participant connected.
- Exact per-room cardinality, identities, answers and cumulative scores in
  the final durable ledger, bound to that room's original saved quiz.
- Real reconnect observations in every room. Selected participants alternate
  first-round correct and incorrect outcomes; both 500 and 0 must survive
  fresh socket identities. The original schema 1 reconnect cadence stays
  unchanged.
- Full candidate SHA, all original source hashes, driver and options-module
  hashes, unchanged tracked source, native server shutdown, complete phase
  checkpoints and nonempty original metrics.

Twenty-six parser and evidence-validator tests pass. Their synthetic
schema 2 data is explicitly a validator fixture, not an actual load result.
Those tests reject incomplete concurrent rooms, wrong room cardinality even
when the total matches, missing or cross-bound ledgers, missing/wrong
reconnect identities or scores, out-of-phase observations and scope/hash
substitution. The existing original-engine 501-versus-500 score mutation
remains part of the separate 20/250 functional CI gate.

## Measurements and remaining scope

| Scenario   | Clients per room | Total clients | Actual status   | Accepted / duplicate refusals | Fresh reconnects | Exact ledgers |
| ---------- | ---------------: | ------------: | --------------- | ----------------------------: | ---------------: | ------------: |
| Five x 20  |               20 |           100 | PASS            |                     200 / 200 |               10 |             5 |
| Five x 50  |               50 |           250 | PASS            |                     500 / 500 |               25 |             5 |
| Five x 100 |              100 |           500 | PASS            |                   1000 / 1000 |               50 |             5 |
| Five x 250 |              250 |          1250 | FAIL (shutdown) |          2500 / 2500 recorded |     125 recorded |    5 recorded |

|   Clients per room |   Join p95 | Q1 ACK + duplicate p95 | Q2 ACK + duplicate p95 | Largest loop delay | HTTP health maximum | Server maximum sampled RSS |
| -----------------: | ---------: | ---------------------: | ---------------------: | -----------------: | ------------------: | -------------------------: |
|                 20 | 286.584 ms |             123.510 ms |             104.365 ms |         142.737 ms |          110.319 ms |          272,887,808 bytes |
|                 50 | 274.671 ms |             612.695 ms |             404.946 ms |         433.848 ms |          463.520 ms |          296,636,416 bytes |
|                100 | 302.913 ms |           1,542.116 ms |           1,349.771 ms |         928.514 ms |        1,367.917 ms |          310,919,168 bytes |
| 250 (overall FAIL) | 321.275 ms |           8,131.083 ms |           8,593.930 ms |       2,550.137 ms |        8,389.278 ms |          339,288,064 bytes |

| Case       | Exact candidate                          | Started UTC                      | Finished UTC                     |
| ---------- | ---------------------------------------- | -------------------------------- | -------------------------------- |
| Five x 20  | 40ca1bb2a6790de273965b8f3dce659769ce9716 | 2026-12-07T01:17:51.793642+00:00 | 2026-12-07T01:18:16.006083+00:00 |
| Five x 50  | be4d511b66dff4f9882eb3baacae6789892d6f05 | 2026-12-07T01:33:59.350677+00:00 | 2026-12-07T01:34:30.442178+00:00 |
| Five x 100 | be4d511b66dff4f9882eb3baacae6789892d6f05 | 2026-12-07T01:35:04.657322+00:00 | 2026-12-07T01:35:47.726725+00:00 |
| Five x 250 | be4d511b66dff4f9882eb3baacae6789892d6f05 | 2026-12-07T01:43:43.874648+00:00 | 2026-12-07T01:45:08.629064+00:00 |

The first five×20 case ran on 40ca1bb2a6790de273965b8f3dce659769ce9716.
Its structured scope and five distinct live rooms are correct. Independent
review found one inherited free-text limitation that still said "Two short
rooms". The raw receipt is preserved unchanged. Metadata-only follow-up
be4d511b66dff4f9882eb3baacae6789892d6f05 corrects only schema 2 explanation;
no engine, timing, count, score or validation contract changed.

The join ramp uses the original concurrency 10. Answers are synchronized
across all clients; each first ACK is followed by the original duplicate
attempt. Reconnect concurrency remains 5. These are short two-question games using the original estimation questions with time=-1 and cooldown=2. They do not establish behavior under a finite voting deadline at high load.
This evidence does not establish a long soak, a full synchronized join or
reconnect storm, rendered UI/media/editor/upload performance, gateway/call
capacity, cost model, or an approved numerical latency SLO.

The previous responsiveness finding remains open. TQL-11 requires measured
SLOs but supplies no numerical threshold. Functional PASS is not latency
acceptance. Shared-host load, phase sampling boundaries, actual toolchain,
and both p95 ACK-plus-duplicate values remain visible in every receipt.

## Resource controls

The original client and server each retain a 1 GiB RSS guard. The driver
requires more than 1 GiB shared memory available; total 250 or more clients
also require the one-minute host load to be at most twice available CPU
parallelism before starting. These are isolated test safeguards, not a
product capacity promise.

Each case is run in a coordinated quiet window. The next load starts only
after the preceding result and actual resources are reviewed. All original
failures and resource holds are retained. No timeout, resource guard or
game clock is widened to make a case pass.

## Original five-by-250 failure

The original driver recorded all 1,250 participants, 2,500 accepted answers, 2,500 duplicate refusals, 125 reconnects and five result ledgers before cleanup. Its pre-cleanup status was PASS. The independent acceptance gate remained FAIL because the owned fixture server required SIGKILL after the unchanged five-second shutdown guard. A separate read-only audit of 12,548 conditions confirmed every original personal score and durable ledger entry against independently calculated 500/700 results; it did not override the failed acceptance or alter the raw receipt.

The fixture shutdown called io.close() before clearing the registry. Production instead clears Registry, stops account reconciliation and stops Activity before exit. Hundreds of synchronous disconnect handlers ran in the fixture against live game records. This is a fixture/production lifecycle mismatch and is not proof of a production shutdown failure. A fixture-only repair and fresh unchanged-load retest are pending at this evidence checkpoint.

Responsiveness remains a distinct P1: at five rooms of 250, p95 ACK plus duplicate refusal was 8,131.083/8,593.930ms and HTTP maximum 8,389.278ms. The histogram maximum 2,550.137ms is not an upper bound on all stalls: the original monitor also recorded a 5,822.111ms interval with 5,639.918ms CPU but zero histogram delay. Raw sampling gaps are preserved; no optimistic aggregate replaces them.

## Evidence

[The machine-readable matrix index](evidence/socket-matrix-20261207/matrix-index.json) records the four scenario IDs, expected and observed outcomes, source/config/toolchain and remaining gaps. [The original evidence manifest](evidence/socket-matrix-20261207/manifest.json) records every archived raw receipt, NDJSON sample, server log, wrapper result, initial validation failure and independent review with stored and decoded SHA-256 hashes. No raw receipt was rewritten to correct wording or replace an earlier result.

The source interface and verifier are in commits 40ca1bb2a6790de273965b8f3dce659769ce9716 and be4d511b66dff4f9882eb3baacae6789892d6f05. Root integration and CI acceptance are owned separately; these local results do not authorize release.

## Post-alignment retest

The fixture lifecycle alignment passed its real SIGTERM/SIGINT regression and deliberate fault control. The unchanged five-by-250 retest still failed the five-second shutdown guard. [The follow-up report](fixture-shutdown.md) preserves the second failure, 10-second response measurements, exact source and the remaining signal-starvation inference. This original checkpoint remains three PASS / one FAIL; no raw evidence was replaced.
