# TQL infrastructure findings and original evidence

Base: `d062464226c000fcd6b114ed22d8ea0014643f0d`.
Environment: isolated Google Cloud worktree; disposable test storage.
No production change, PSTN call, charge or customer-data mutation occurred.

## TQL-15-HEALTH-001 · Background failures reported healthy

Severity: P1 for monitoring acceptance. Status: fixed in this branch, pending
independent integrated acceptance.

The existing Activity runtime catches scheduled outbox-drain and retention errors.
It recorded a timestamp, while the health response only checked the count of failed
producer events. Thus an isolated background failure could return `healthy`
when no producer event was lost. A startup retention failure after storage opened
had the same false-green behavior.

Independent expectations: a failed retention operation must degrade health until
retention succeeds; a successful drain cannot clear a retention failure; a drain
failure must degrade health without calling durable queued records lost; queued
records must persist after drain recovery.

Three new assertions failed against the unchanged implementation, then all passed
after the narrow fix. The change tracks each operation separately and clears only
that operation on actual success. The existing health endpoint and dashboard
consume the same alert contract; no parallel monitoring engine was added.

- Original failing run: `evidence/infrastructure/monitoring-before.log`.
- Fixed run: `evidence/infrastructure/monitoring-after.log`: 27 passed
  (3 new, 7 runtime and 17 storage assertions).
- Deliberate mutation: `evidence/infrastructure/health-mutation/mutation-receipt.json`.
  Suppressing the health alert loop made all 3 independent assertions fail.
  The original runtime bytes were restored and their hash verified.
- This proves detection of this specific false-green fault. It does not prove
  external email delivery, production deployment or every monitoring fault.

## TQL-16-CI-001 · Extension regressions omitted from CI

Severity: P1 for release assurance. The CI `pnpm test` used root Vitest projects
for common/socket/web only. The extension workspace has its own tests and was not
invoked by CI. Billing, phone, extension editor/runtime and storage checks could
therefore be absent from a nominal CI success.

The Quality Lab infrastructure job now invokes extension tests explicitly,
preserves the existing 153-case E2E identity ledger and operator gate, validates
the scenario registry, runs evidence-admission negative controls and the existing
release/recovery protections, and proves the false-green mutation is detected.
Checks and tests now use the same declared candidate head as the E2E lanes.
Daily isolated CI runs are configured at 03:30 UTC; actual activation/runs require
the workflow to be merged and enabled on GitHub.

## TQL-16-RELEASE-001 · Docker publication had no acceptance dependency

Severity: P1 for release assurance. The original release workflow published a
release-tag image without requiring CI or independent acceptance first.

Publishing now requires the latest successful CI run for the exact candidate,
all expected jobs (no failed/skipped/incomplete job), the original trusted operator
receipt, and a separate trusted `Tadazz / Quality Lab acceptance` status with
the original evidence digest. This workflow does not create an acceptance status.
Existing production safe-release/image qualification remains mandatory: a rebuilt
image is not automatically accepted merely because its source commit passed.

## Admission tests and evidence boundaries

`quality-gate-tests.log` records 38 passing checks: 6 preserved operator checks,
22 evidence-validator checks and 10 release-publication checks. They exercise
missing/changed/empty/escaping artifacts, stale/future observations, wrong
revision/type, invalid or missing scenarios, mandatory N/A, unresolved critical
defects, untrusted authors, omitted jobs and newer failed CI runs. These are
validator fixtures, not product/PSTN/production success.

The existing release/recovery suite ran 171 cases: 169 passed as an ordinary
development user and two root-owned temporary permission fixtures were skipped.
Those exact two fixtures subsequently passed under authorized root execution in
temporary directories; no live paths or services were involved.

An original security shard was submitted just before root's message identifying
its already-running full baseline. It completed 59 assertions across 7 files.
This duplicate receipt is retained for honesty, but must not inflate the master
coverage denominator; root owns the authoritative original-suite receipt.

## Remaining acceptance

TQL-11 load/capacity envelope, current external-provider boundaries, actual backup
restore and RTO/RPO, broad security/contract inventory, production alert delivery,
real PSTN, physical devices and exact deployed-image acceptance remain separate
scenarios. They are not marked PASS by these checks. The master owns the unified
registry, original inventory, final evidence aggregation and release verdict.

## Bounded follow-up: actual storage, engine sockets and browser gate

The actual durable-store crash/restore and bounded disk timings are recorded in
activity-store-recovery.md. The actual 250-client, two-room original Socket.IO
exercise and narrow fanout fixes are recorded in socket-load-investigation.md.
The functional score/duplicate/reconnect ledger passed; multi-second event-loop
responsiveness remains an OPEN P1 acceptance gap. The dedicated golden browser
CI gate and a newly exposed 155-vs-153 generic-discovery mismatch are also recorded
there. No production capacity, provider or deployed-image acceptance is implied.
