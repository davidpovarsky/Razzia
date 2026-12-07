# Answer progress: exact-source profile and protocol compatibility

## Outcome

The original 250-client protocol run passed on runtime
**701098f6c3807a31ff3e25005e4176778dfd06bd**, but the responsiveness finding
remains open. We made **no production runtime change** in this follow-up.

Independent profiling did not justify adding a 16 ms answer-presence delay:
the already deferred full-presence work accounted for 37.636 ms and
35.932 ms of sampled time in the two answer bursts. The required immediate
answer-progress broadcast accounted for 608.272 ms and 630.913 ms.
Restricting that event to the manager would break the native player and
display counters.

A new actual Socket.IO compatibility regression was committed as
**e548d8fc8de1b12b81cbed492ba78535f3443261**. All original 74 cases plus
the new case passed. An intentionally incorrect manager-only broadcast
failed the new case; the original runtime file was restored byte for byte.

Evidence is indexed by
[evidence/answer-progress-20261207/manifest.json](evidence/answer-progress-20261207/manifest.json).
Gzip artifacts preserve both stored and decoded SHA-256 values. Their
original failures and the first remote-wrapper timeout remain in the bundle.

## What the original requirement actually says

[TQL-11, task 1221203598593562](https://app.asana.com/1/1219597879016953/project/1219846276680200/task/1221203598593562)
requests a measured baseline, 20/50/100/250 seats, five simultaneous rooms,
step/ramp/spike/soak, and a safe operating envelope. It directs the lab to
derive measurable objectives from approved requirements and measured
baselines. **It supplies no numerical latency threshold.** Its two comments
at the time of this read also supplied no approved numerical budget.

The exact task readback is preserved in
`requirements/tql11-original-task.json.gz`. A functional pass cannot close
the open latency finding or satisfy the absent five-room/soak matrix. The
250 clients here are Node Socket.IO protocol clients, not 250 rendered
browsers, purchased seats or phone calls.

Physical PSTN remains **NOT_RUN, explicitly deferred by the user**. This
follow-up did not perform or request calls, payments, provider configuration
changes or production writes.

## Isolated baseline

Execution: **2026-12-07 00:34:24.115898–00:35:00.352846 UTC**.

```sh
TQL_LOAD_ISOLATED=1 TQL_LOAD_CPU_PROFILE=1 \
  node scripts/qa/socket_load.mjs 250 /absolute/owned/evidence/directory
```

The original driver started the real Hono/Game server, native state machine,
Socket.IO WebSocket transport and Activity Intelligence with `GAME_SPEED=1`.
The existing isolated fixture explicitly disabled accounts and billing.
It used two rooms, 250 participants and two managers on loopback port 39532.

The original oracle checked 500 accepted answers, 500 refused duplicates,
25 reconnections with preserved identity/scores, two independent question
outcomes, all final player scores, and both durable result ledgers.
Question scores were independently expected as 500 or 700 for correct
estimation answers and zero outside the configured margin. Final scores
were 500/700 according to each participant's fixed index, independent of
submission order.

| Observation                                              |                           Exact baseline |
| -------------------------------------------------------- | ---------------------------------------: |
| Actual simultaneous connections, including managers      |                                      252 |
| Join p50 / p95 / p99 / max                               | 197.762 / 366.662 / 574.107 / 621.112 ms |
| Question 1 accepted ACK plus duplicate refusal p95 / max |                     907.575 / 908.894 ms |
| Question 2 accepted ACK plus duplicate refusal p95 / max |                     929.405 / 931.777 ms |
| HTTP health p95 / p99 / max                              |            75.761 / 771.221 / 824.523 ms |
| Largest recorded event-loop delay                        |                               666.370 ms |
| Active server CPU from resource-usage samples            |                            10,714.627 ms |
| Maximum sampled active server RSS                        |                        336,953,344 bytes |
| Shared host one-minute load before / after               |                              2.49 / 2.20 |
| Available CPU parallelism                                |                                        4 |

The ACK metric intentionally includes both the accepted answer and its
subsequent duplicate refusal. It is not a single-packet ACK latency.
One-second event-loop samples are labelled at the interval end and can
straddle phase transitions; a phase too short to contain a sample is not
measured by that histogram.

The previously recorded 14e run had a 2,780.824 ms maximum event-loop delay
and question-1 ACK-plus-duplicate p95 of 3,818.520 ms. The present lower
numbers are **not a measured improvement from a new change**: no such
change was made, source and shared-host contention differed, and the runs
were not a controlled before/after intervention.

## Independent sampled-stack analysis

The original profile contains 28,404 samples over 35,653.877 ms, including
startup and teardown. Profile SHA-256:

`5c779624c1671adcb12ab8f7d8cf93d20f08714b10cf034a426543626c3d8588`.

These are sampled stack wall-time estimates. Inclusive buckets overlap.
They are neither exact function-call counts nor exclusive CPU consumption.

| Phase                          | `selectAnswer` | Required answer-progress broadcast, inferred from stack branch | Scheduled full presence | Activity store |
| ------------------------------ | -------------: | -------------------------------------------------------------: | ----------------------: | -------------: |
| Answer burst 1                 |     673.078 ms |                                                     608.272 ms |               37.636 ms |   0 sampled ms |
| Answer burst 2                 |     675.559 ms |                                                     630.913 ms |               35.932 ms |   0 sampled ms |
| Join ramp                      |              — |                                                              — |                       — |   3,178.802 ms |
| Driver completion and teardown |              — |                                                              — |                       — |   1,000.574 ms |

The branch attribution identifies `selectAnswer` followed by the
Socket.IO broadcast operator without `sendStatus`, membership count or
full-presence ancestors. The source has one matching immediate scalar
answer-progress emit. It is an explicit inference from current source and
stacks, not an instrumented invocation counter.

Within the `selectAnswer` stack, native `writev` accounted for 945.375 ms
of sampled self time. Socket.IO adapter encoding accounted for only
12.286 ms inclusive. This points at transport delivery work, not another
large JSON snapshot encoding problem.

Phase alignment uses the same host's monotonic-to-wall-clock offset,
recorded in `before/independent-phase-profile.json.gz`. The inferred profile
start/end falls inside the original driver execution receipt. Boundary
samples may still straddle phases. The complete profile, original
NDJSON, phase checkpoints and derived summaries are retained.

The already implemented `setImmediate` presence coalescing remains
unchanged. We rejected the proposed 16 ms window because its target was a
small share of the current burst cost. We also rejected event dropping,
delaying authoritative answers, narrowing the audience without a verified
contract, or patching private dependency transport internals.

## Actual event consumers

The complete tracked-text inventory is in `before/exact_symbol-inventory.txt`
and `before/exact_literal-inventory.txt`. The literal event is
`game:playerAnswer`, defined as **`EVENTS.GAME.PLAYER_ANSWER`**, not under
the manager namespace.

| Source                                                                            | Meaning                                                                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `packages/common/src/constants.ts`                                                | Defines the public game event.                                                                                |
| `packages/common/src/types/game/socket.ts`                                        | Defines the numeric server-to-client payload.                                                                 |
| `packages/socket/src/services/game/round-manager.ts`                              | Emits every accepted answer count with `socket.to(gameId)`.                                                   |
| `packages/web/src/features/game/components/states/Answers.tsx`                    | Unconditionally listens, updates `totalAnswer`, and plays the legacy pop sound when platform audio is absent. |
| `packages/web/src/features/game/components/states/QuestionRound.tsx`              | Renders `Answers` for the voting body.                                                                        |
| `packages/web/src/features/game/utils/constants.ts`                               | Maps `SELECT_ANSWER` to `QuestionRound` for both native player and manager registries.                        |
| `packages/web/src/features/game/components/PlayerGameView.tsx`                    | Uses that registry for players and spectators.                                                                |
| `packages/web/src/pages/display/$gameId.tsx`                                      | Uses `PlayerGameView` with spectator role.                                                                    |
| `packages/web/src/features/game/components/tadazz-show/answer-stage-elements.tsx` | Renders the answer counter for all native roles; the role changes timer styling, not counter visibility.      |

The cinematic/theme framework may render a different surface, but the
native player route remains a legitimate consumer. There is no event-level
negotiated capability proving that a connected player does not need the
event. Searching the tracked source found no alternate literal listener
that would compensate for removing it. Historical QA observers and the
existing E2E helper primarily watched the host; that test coverage alone
does not define the product audience.

The current server excludes only the socket submitting that particular
answer. It sends that socket its direct acceptance ACK and WAIT status.
The same answering socket must still receive subsequent answers from peers.

## Compatibility oracle and deliberate fault

The added case uses the original server, authenticated sessions, signed
join tickets, native host start commands and actual Socket.IO ACKs.
A spectator joins through the actual spectator event. An unrelated player
joins another real room. No fake engine, socket emitter or clock is used.

After the first two of three players answer in separate I/O turns:

| Observer                               | Required ordered count events |
| -------------------------------------- | ----------------------------- |
| Manager                                | `[1, 2]`                      |
| Display                                | `[1, 2]`                      |
| Third player, still choosing an answer | `[1, 2]`                      |
| First answering player                 | `[2]`                         |
| Second answering player                | `[1]`                         |
| Player in another room                 | `[]`                          |

The test also checks authoritative answered cardinality equals two and an
actual duplicate retry changes none of these sequences.

The isolated negative control changed the answer-progress target from
the room to `getManagerId()`. The host still received the expected events,
but the display and native player assertions failed. The original
`round-manager.ts` SHA-256 was restored exactly:

`b61df9004ff720020de9bd92a2a4ee1611dfbb951b95fa19d4a920da13349f5b`.

After restoration, the original four-file native gate passed **75/75**.
Separate TypeScript checks for extensions/socket/web, scoped typed lint
and formatting all exited zero. The first attempt's 20-second remote tool
deadline expired during test transformation; it produced no product result
and is retained explicitly as `HARNESS_TIMEOUT`.

## CI continuation

The separate [functional CI wrapper](socket-load-ci.md) was implemented as
f61dabd43c3c083e7ce0294d01beae80c6887ebe and passed local validation around the
unchanged reviewed 20/250 driver. It requires exact candidate and source
hashes, all original personal and durable scoring oracles, phase/host metrics,
and a real isolated 20-client known-score fault. The original driver rejected
the actual injected score501 against expected500, and the source was
restored exactly. Empty evidence, resource holds and partial runs cannot
pass. The initial local port-collision failure is retained separately.

Its gate is explicitly about original protocol functionality. The full
50/100-seat matrix, five-room exercise, long soak, numeric latency budget,
rendered-browser load and commercial/provider capacity remain distinct
acceptance gaps. The open responsiveness finding is not closed by adding
this gate.

## Subsequent type-check scope correction

The archived web command using packages/web/tsconfig.json targeted an umbrella with files:[] and did not check its references. Its historical zero exit is preserved but is not full web source acceptance. The actual app and Node leaf projects were subsequently checked explicitly, alongside extensions and socket, and passed on the fixture-alignment source. [The follow-up report and original receipts](fixture-shutdown.md) record the exact commands and scope.
