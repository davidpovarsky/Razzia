# Fixture shutdown alignment and remaining load failure

## Outcome

The fixture now uses the original production cleanup sequence before it
closes Socket.IO: Registry cleanup, account reconciliation stop, then
Activity stop. This fixes a demonstrated lifecycle difference in the test
environment. Production runtime files were not changed.

**The five-room, 250-client-per-room load still fails overall.** Both original
and post-change runs completed their game/scoring assertions, but their
owned servers required SIGKILL after the unchanged five-second shutdown
guard. The small semantic fix does not close the large-load shutdown finding
or the separate responsiveness P1.

Source commit: **7db7ba78ad3141c6cc935356bf0d7c4b4c52d3e7**.
Only `extensions/qa/site-fixture-server.ts` and its new real-process
regression changed in that source commit. The driver, original clocks,
five-second shutdown guard, 1 GiB process guards, 240-second wrapper timeout,
audience, answer counts, sender exclusions, scoring and sound contracts were
retained.

## Causal regression and deliberate control

The regression starts the actual fixture, creates a saved quiz and native
room, and connects a manager and three real Socket.IO players. One player
disconnects voluntarily. A separate read-only SQLite connection observes
that genuine event and its original identifier and timestamp. The fixture
then receives SIGTERM or SIGINT while the other two players stay connected.

| Observed behavior                 | Original fixture  | Aligned fixture                    | Deliberately removed cleanup |
| --------------------------------- | ----------------- | ---------------------------------- | ---------------------------- |
| Native players joined             | 3                 | 3                                  | 3                            |
| Genuine disconnects before signal | 1                 | 1                                  | 1                            |
| Disconnect facts after stop       | 3                 | 1, original identity/time retained | 3                            |
| Pending Activity outbox           | 17 → 19           | 17 → 0                             | 17 → 19                      |
| Real two-signal tests             | 2 FAIL            | 2 PASS                             | 2 FAIL                       |
| Source restoration                | Original baseline | Fixed source                       | Exact fixed SHA-256 restored |

The original small processes exited normally. Their failure was the extra
facts and undrained durable outbox, not a startup error or a deliberately
lengthened shutdown. The final test version detected a deliberate removal
of the three cleanup calls, and passed again after byte-exact restoration.

The fixed fixture SHA-256 is
`318654902b67f21a6c1b01ed17791ae3ab00cdd263aea7d52fd32e2197d8ce23`.
The final test SHA-256 is
`b1897fe0b16b190c2e9f86f8f12dd2115b73a28fde7384d36e6c6132130e4da8`.

The first newly written regression polled an HTTP path without the required
`/api` prefix. That attempt failed before joining any player and is retained
as HARNESS_ROUTE_PREFIX. It is not counted as mutation detection. The first
negative-control collector also failed to recognize ANSI-prefixed JSON in
the original test log. The log was preserved and decoded; the actual two
assertion failures and observed database facts establish detection. No test
was rerun to substitute a different result for that collector error.

## Exact-source large-load retest

The single authorized retest ran from **2026-12-07 02:13:26.559827 to
02:15:17.729125 UTC** on the committed source above. Its observed local
toolchain was Node 24.22.0 and Python 3.12.3.

| Observation                           |  First five × 250 | Post-alignment five × 250 |
| ------------------------------------- | ----------------: | ------------------------: |
| Strict overall acceptance             |              FAIL |                      FAIL |
| Pre-cleanup original driver status    |              PASS |                      PASS |
| Concurrent players / managers         |         1,250 / 5 |                 1,250 / 5 |
| Accepted answers / refused duplicates |     2,500 / 2,500 |             2,500 / 2,500 |
| Native fresh-socket reconnects        |               125 |                       125 |
| Durable result ledgers recorded       |                 5 |                         5 |
| Q1 ACK plus duplicate refusal p95     |      8,131.083 ms |             10,640.072 ms |
| Q2 ACK plus duplicate refusal p95     |      8,593.930 ms |              9,151.263 ms |
| HTTP health maximum                   |      8,389.278 ms |             10,322.213 ms |
| Maximum sampled server RSS            | 339,288,064 bytes |         341,200,896 bytes |
| Final server termination              |           SIGKILL |                   SIGKILL |
| One-minute host load before / after   |       0.61 / 1.40 |               1.26 / 2.78 |

The retest's original receipt again contains every participant and every
ledger. An independent read-only audit matched 12,541 score, identity and
ledger conditions against the fixed 500/700 expected results. It explicitly
returns overallGateStatus FAIL and verifies that the raw bytes were not
changed. It is a partial data-integrity result, never an acceptance override.

Neither Registry cleanup marker appears in the retest server log. There
were 416 captured disconnect lines across 1,380 connections, including the
125 deliberate reconnects. The driver disconnects its clients before
sending SIGTERM. Signal-handler starvation behind the resulting synchronous
disconnect workload is a supported **inference**, not established by direct
handler-entry instrumentation. It remains possible for log buffering to
limit what the tail shows. No production shutdown failure was demonstrated.

The retest's histogram maximum was 3,414.163 ms, while a separate monitor
interval lasted 7,212.250 ms and accumulated 7,191.746 ms CPU with no histogram
samples. Histogram maxima are therefore not an upper bound on every stall.
All raw intervals and gaps are preserved. Different shared-host load and
source scope prevent claiming a speed improvement or regression factor from
these two runs.

The fixture-owned listener and configuration directory were removed after
the failed retest. There was no subsequent retry, guard increase, live
customer action or production deployment.

## Type-check scope correction

Earlier archived commands targeted `packages/web/tsconfig.json`. That
umbrella configuration has `files: []`; a plain `tsc -p ... --noEmit` does
not check its referenced projects. Those historical zero exits remain in
the record but are not treated as full web source acceptance.

The final source passed the actual four leaf/project checks:

- `extensions/tsconfig.json`
- `packages/socket/tsconfig.json`
- `packages/web/tsconfig.app.json`
- `packages/web/tsconfig.node.json`

Scoped lint and formatting also pass. Initial lint failures are retained
alongside the final receipts. These local checks do not replace root's
fresh integrated GitHub acceptance.

## Evidence and remaining scope

[The sealed manifest](evidence/fixture-shutdown-20261207/manifest.json) retains
original test logs, old and mutated failures, source restoration, all
compiler receipts, the scope correction, the complete failed retest, and
the read-only audit program/results with both stored and decoded hashes.

[The original matrix checkpoint](socket-load-matrix.md) remains three
passing cases at 20/50/100 clients per room and one failing case at 250 per
room; that last case has now failed twice. The original checkpoint and its
raw files were not rewritten.

Both load runs used short, untimed estimation questions, actual original
Hono/Game/Socket.IO, Activity enabled, and billing/accounts disabled. They
prove neither a finite voting deadline, rendered browser capacity, purchased
licence capacity, a provider, nor production performance. PSTN remains
NOT_RUN under the user's explicit deferral. Responsiveness P1 and the
large-load shutdown condition remain OPEN.
