# Activity Intelligence: bounded drain, crash and restore experiment

## Finding TQL-11-PERF-001

The scheduled monitoring drain runs synchronously on the application event loop.
Its original implementation committed a WAL/FULL transaction for each event.
On the shared isolated Google Cloud development host, a drain of 100 records took
1,067.85 ms at the median and 3,017.64 ms at the largest of 15 observed batches.
This is a concrete event-loop blocking risk during queue backlogs. No network or
production load was generated, and these observations do not establish a game
capacity or an approved service-level objective.

The fix uses one bounded transaction (existing maximum 500 events, runtime default 100) and an independent savepoint for each promoted event. A rejected row retains
its retry metadata; successful rows remain eligible to commit together. A failed
batch commit or lost transaction reports zero persisted records and preserves the
durable outbox. WAL, FULL synchronization, enqueue durability, deduplication,
tenant scope, queue capacity and retention behavior are preserved.

## Original before/after measurements

Both probes used the actual ActivityStore with native SQLite and a temporary
on-disk database, 2,000 synthetic automated-test events and two tenants.
The child promoted 1,500 events, left 500 durably queued, opened an uncommitted
DELETE, and was killed with SIGKILL. The parent reopened the real database,
verified rollback of the uncommitted deletion, drained the remaining queue,
replayed 200 duplicates and checked tenant counts.

| Observation                                          |            Before |             After |
| ---------------------------------------------------- | ----------------: | ----------------: |
| Durable enqueue p50                                  |           5.77 ms |           3.97 ms |
| Durable enqueue p95                                  |          14.62 ms |           8.99 ms |
| Durable enqueue p99                                  |          22.87 ms |          13.04 ms |
| Drain of 100, p50 (15 batches)                       |       1,067.85 ms |          75.04 ms |
| Drain of 100, maximum                                |       3,017.64 ms |         141.37 ms |
| Reopen, integrity check and replay of 500            |       4,330.64 ms |         356.11 ms |
| Restore copy, open, integrity and logical comparison |         227.21 ms |          87.03 ms |
| Accepted records lost after crash                    |         0 / 2,000 |         0 / 2,000 |
| Tenant A / B / empty tenant scope                    | 1,000 / 1,000 / 0 | 1,000 / 1,000 / 0 |
| Extra records from 200 duplicate replays             |                 0 |                 0 |

The shared host's competing workload differed between observations: enqueue also
became faster despite its code remaining unchanged. Therefore the measured values
are preserved as observations, without a promised speedup or production SLA.
Synchronous enqueue and drain still consume event-loop time; production latency
under concurrent game traffic needs its own real-engine evidence.

## Backup and recovery boundaries

Each probe created a SQLite VACUUM INTO snapshot, copied it into a separate new
directory, verified its SHA256, reopened it and checked PRAGMA integrity_check and
the ordered event payload digest. A separate SQLite writer then held the real
database lock: enqueue rejected with retryable storage_unavailable in about 54 ms,
and the same event persisted exactly once after the lock was released.

These are actual filesystem/SQLite recovery operations, not a simulated backup.
They are also not an encrypted production backup, separate-host disaster recovery,
application restart or provider recovery. The recorded durations exclude deployment,
service startup, network reconnection and other application dependencies.

## Regression evidence

Three new cases use actual SQLite to check a per-row RAISE(ABORT), a commit fault
and a RAISE(ROLLBACK) that invalidates the entire transaction. All accepted records
remain recoverable, with counters and returned persistence counts matching durable
state. The 17 original store, 7 runtime and 3 health cases also passed: 30 total.

Original evidence is under:

- `docs/quality-lab/evidence/activity-store-before/`
- `docs/quality-lab/evidence/activity-store-after/`
- `docs/quality-lab/evidence/activity-store-batch-tests.json`
- `docs/quality-lab/evidence/activity-store-batch-tests.log`

The probes record base commit ba5d7c490729c7373a11e595c36ff3051bf3a032. The after
probe ran against the working implementation before commit, explicitly identified
by ActivityStore source SHA256
47f9306d5e4f0b3fa9cf2825735193b585ce4616d76e326caad55b5f94ec3c03.
The before source hash was
60db65b7950dd2170a0d6b7872f5d577ad349082767bdbbe6b5824195d28ed78.
The commit-to-source readback manifest binds the after source to its final commit.
Neither receipt supplies a production image identity.

## Reproduction

From the repository root, with the existing dependencies:

```sh
TQL_MUTATION_ISOLATED=1 node --import ./extensions/node_modules/tsx/dist/loader.mjs scripts/qa/activity_store_lab.ts --output-dir work/quality-lab/activity-store 2000
```

The probe requires explicit isolation, rejects NODE_ENV=production, creates and
removes only its own temporary directory and kills only the child it spawned.
It contains no network API, customer message, payment or phone operation.
