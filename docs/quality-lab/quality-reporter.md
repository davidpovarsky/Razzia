# Bounded Hebrew Quality Lab reporting

## Source handoff before operational activation

The coordinator is prepared and tested. It has **not** been installed as a
service and has sent **no email**. The existing production relay source was
read through the verified `tadazz-quiz-server` route, without reading or
exporting provider credentials. Its observed source SHA-256 is
`40b3e7b7c8f68dd60abaff7c477041cc319bf729edc43f194e27bc34b1dea0e8`.

`scripts/qa/quality_reporter.py` reads two existing snapshots and formats a
Hebrew email. It does not run product tests, change the application, write a
Heartbeat, or establish release approval. The recipient is fixed to the
authorized self-address `davidpovarski1@gmail.com`; the relay sender remains
`accounts@send.goldypov.com`.

## Observation contract

The intended quality source is
`/mnt/development/projects/tadazz-tql-root-20261207/docs/quality-lab/quality-report.json`.
The reporter consumes the schema-1 output of `quality_lab.py`, including the
candidate commit/image/config, actual scenario denominator, all outcome
counts, mandatory coverage, open critical defects and blocker ledger. It
checks these counts against the individual rows. Missing or malformed data
is `UNKNOWN`, with no invented success counts. A report whose generation or
run timestamp is more than 30 minutes old is also `UNKNOWN`; its old figures
are explicitly labeled historical. Component source passes with null image
and configuration digests remain displayable while the overall gate is
`NO_GO`. This reader does not independently reexecute the evidence validator.

The Heartbeat source is `/var/lib/project-heartbeat/latest.json`, schema 3.
Only a self-report matching **every** configured identity field is eligible:

| Field        | Exact current root identity              |
| ------------ | ---------------------------------------- |
| Project      | `Tadazz`                                 |
| Project ID   | `4859b77aa4fbf7b87f5b75a8e95db1a5`       |
| Conversation | `conv-703cd917c1a946d7adc87853914a85d2`  |
| Run          | `chat-4530827812a2436c82b50b403a584149`  |
| Agent        | `agent-86734a17903b48738b17d568aead98b6` |
| Agent kind   | `chatgpt`                                |

Both the root report and the collector must be at most 600 seconds old.
An unrelated working process, another agent, a matching title or a current
collector alone cannot establish root activity. A stale or absent report
means current activity is unknown; it does not prove the agent has stopped.
All messages say that the email timer itself is not evidence of active chat
or testing. Timestamps are rendered with `Asia/Hebron` as the user-facing
timezone. Each immutable outbox record retains the source-file SHA-256 and
observation timestamp.

## Schedule and immutable delivery

A new run must have a new `tql-report-*` identity, a fixed 26-hour window and
its own local and production configuration directories under
`/var/lib/tadazz-quality-reports/<run_id>/`. A new process can initialize a run
only within five minutes of its declared start. The original fleet run,
configuration, ledger and window are never reused or extended.

The schedule is an opening email, 30-minute slots `report-01` through
`report-51`, and one `final` at hour 26. The final takes the 52nd half-hour
slot, avoiding two simultaneous emails. A fresh exact-root `done` report
stops regular reporting and emits one `alert-completed`; the existing relay
rejects early `final` messages, so that slot is never misused. A self-reported
completion does not override a remaining `NO_GO` or imply all tests passed.
`waiting`, `blocked`, `stopped`, absent and stale states are reported honestly;
they do not cause an invented successful completion.

The local ledger and lock are `reporter-ledger.json` and `reporter.lock`.
Writes use a private temporary file, file fsync, atomic rename and parent
directory fsync. A nonblocking file lock serializes sending. Configuration
and message payload digests are immutable. The exact payload is persisted
before contacting the relay and reused after an uncertain response.

Retries are limited to six per slot, at least five minutes apart. Once the
next slot arrives, an older uncertain send is recorded as unconfirmed and
is not replayed. Missed slots are recorded as missed without fabricated
historical snapshots or a burst of catch-up emails. Subsequent reports state
the missed/unconfirmed counts. The final has at most six one-minute retries
within the relay's existing five-minute final-delivery grace; this grace
does not extend the 26-hour schedule. No send is attempted after that grace.
Successful provider acceptance is recorded as acceptance, not proof that
the message reached the inbox or was read.

The existing production relay is reused as code only:
`/opt/fleet-maintenance-26h/fleet26h-20261204T1425Z/mail_sender.py`.
It receives a **new** config path
`/var/lib/tadazz-quality-reports/<run_id>/mail_config.json`, so its own
`mail-ledger.json` and `mail-ledger.lock` are also new. Before invocation, the
transport checks the relay source hash and exact config equality. It uses
the existing strict-host-key `fleet-tadazz` SSH route as `d_povarsky` and
passes the JSON request on stdin. Credentials remain on the production
host. Neither the old ledger nor the application environment is changed.

## Review and activation handoff

The committed example configuration is intentionally invalid until an
operator sets a new run ID and actual start/end epoch. The root coordinator
owns any installation, fresh operational config creation, relay check,
first real send and service supervision. These steps are **NOT_RUN** in this
change, and the manual 30-minute reporting owner remains unchanged.

The safe read-only preview and relay-config rendering commands are:

```sh
python3 scripts/qa/quality_reporter.py --config /path/to/reviewed-config.json preview
python3 scripts/qa/quality_reporter.py --config /path/to/reviewed-config.json mail-config
```

The default action is preview. `tick` and `run` refuse to send without the
explicit `--send` flag. For a reviewed deployment, `run --send` polls at most
every 30 seconds and handles SIGTERM/SIGINT. The operator must first verify
the existing SSH route, install the fresh matching remote config with
private permissions, and establish bounded service restart behavior. Do not
copy an old operational config or select a root agent by the newest record.

## Evidence and test scope

The focused suite has 26 synthetic cases, all passing on the GCP development
host. Transport is replaced by an explicit fake; these results are **not**
email-delivery evidence. The first draft retained one failed wording
assertion; the implementation wording was corrected and the full focused
suite passed. Two isolated temporary source mutations were detected by the
original tests: trusting stale Heartbeat data and accepting a receipt for
the wrong recipient. No live source or relay was mutated.

A read-only render using the actual root identity and configured aggregate
path was captured at `2026-12-06T23:49:05Z`. At that observation the root
Heartbeat was stale and the quality report had not been created. The preview
correctly reported `UNKNOWN` and did not create operational state or send.
That is a timestamped observation, not a claim about later root progress. A readback at 23:50:40Z found the newer collector snapshot (23:49:08Z) and the exact root self-report at 23:48:25Z; the reporter correctly classified it FRESH. The first preview used the earlier 23:47:07Z collector snapshot, which still contained the 23:21:30Z root report. Both observations are retained.

Original test outputs, mutation failures and preview data are in
`docs/quality-lab/evidence/quality-reporter/`. The manifest records the exact
source hashes and original artifact hashes. Tests cover freshness, exact
identity, missing data, denominator consistency, null image/config with
`NO_GO`, immutable retries, concurrent locking, restart deduplication,
finite schedule and grace, no old-ledger writes, early completion, receipt
validation and explicit-send admission.

The existing mandatory CI unittest discovery under `scripts/qa/test_*.py` includes this new reporter suite. An independent product-lane read-only review found no concrete blocker in exact identity, stale-data honesty, immutable retries or fresh-ledger separation; it did not execute a mail operation.

## Operational activation

The root coordinator reviewed the source and verified the existing strict-host-key SSH route to `tadazz-quiz-server`. A new independent reporting run and private relay configuration were installed; the old fleet run and application were not changed. The GCP reporting service is active, with the first scheduled message at **2026-12-07 00:05 UTC / 02:05 Asia/Hebron** and subsequent messages every30minutes. Its maximum schedule is26hours and it stops early on a fresh exact-root completion report. At activation, the first send was not yet due; no delivery acceptance was inferred. See `evidence/reporting/reporter-activation.json` for the pinned source, unit, identity, fixed recipient and exact window.
