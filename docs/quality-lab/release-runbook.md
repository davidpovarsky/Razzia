# Quality Lab release and recovery runbook

## Current decision and scope

**NO_GO for an ordinary feature release.** This review adds evidence classification
and an operator handoff; it does not authorize deployment or close TQL-12/TQL-16.
The master acceptance contract remains
[TQL master](https://app.asana.com/0/1221203579710515),
[recovery TQL-12](https://app.asana.com/0/1221203598576505), and
[release TQL-16](https://app.asana.com/0/1221203621258655).
Missing mandatory acceptance or unresolved P0/P1 findings continue to block the
ordinary release. A separately authorized incident hotfix has its own existing
approval and safety path; an observed deployment does not establish Quality Lab
acceptance.

This is a read-only evidence review on Google Cloud. No new backup, restore,
production database query, deployment, service stop, admission hold, provider
call, payment, security test, or fault injection was performed. Real PSTN is
skipped under the owner's current instruction and is not represented as PASS.
The repository source assessed here is
`90eb2e05d64b36b8a2331823152b0361cc701b56`.
The review does not overwrite the scenario registry or its coverage denominator.

The reproducible, metadata-only readback is
[release-backup-review-20261207.json](evidence/release-backup-review-20261207.json).
It records exact hashes and the limits of the observations. Thirty artifact
references in three existing manifests matched their recorded size and SHA-256;
these are artifact checks, not thirty new product tests.

## Keep the identities separate

| Identity                                          | Verified observation                                                                                                                                                                                       | Limit                                                                                                                                                                                                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Quality Lab source reviewed                       | `90eb2e05d64b36b8a2331823152b0361cc701b56`                                                                                                                                                                 | Source review only; no candidate image or production config identity established                                                                                                                                         |
| Last supplied live observation                    | 2026-12-07 00:47:34 UTC, application `06e71ebee725134e4e7a1df78b48e2ff609a86d0`, container `14a076b5e27a68d610c451de9c6f45ea53e41569fc9d2c47b5d8cba0f9092831`                                              | Point-in-time read-only container inspection by the coordinator                                                                                                                                                          |
| Observed live image                               | `sha256:6b214b5c483a18d6270e87e898f7839e976b90e0b5019e9688ae4d89ddd0cccc`, started 2026-12-06 23:46:02 UTC                                                                                                 | No current config digest, backup identity, restore receipt, or Quality Lab acceptance is contained in that observation                                                                                                   |
| GCP package for the observed application revision | 151,503,529-byte `integrated-release.tgz`, SHA-256 `aa792a45fd2ca4f255880a9b47729e2e81c9854f6c19d5e72771a503027a8cfb`; manifest SHA-256 `0f2d4a39f90a2421073f68295f8a6a7c80e6cc56676d65ad7dc73550359eeadf` | Bytes matched the packaging receipt. Its `deploymentPerformed:false` describes packaging, not the later observed production state. The bundle-to-running-image chain still requires the actual stage/activation receipts |
| Release owner's phone-fix statement               | Asana P0 incident comment `1221204741743886`, 2026-12-06 23:46:59 UTC: billing rows, saved-game assignments and existing remediation deadlines preserved; no new migration                                 | Attributable owner report. This review did not independently inspect the underlying current deployment, data comparison or backup receipts                                                                               |

The coordinator's original observation is
`docs/quality-lab/evidence/production-observation-0048.json`, SHA-256
`9f73c51841f3ad92659d6bdf4bd8bb015fdbe154f0bfa7a476fd4252e6ed601d`.
Its application entry is copied as metadata in this review so the distinction
survives changes to the integration working tree. Do not infer a config digest
from a source SHA or an image label.

## Existing evidence and its actual scope

| Evidence                                                                                                                                                                                                  | What it demonstrates                                                                                                                                                                                                                                                                                                                                                  | What it does not demonstrate                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [November 19 backup qualification](../extensions/plans/ux-unified-20261119/release-evidence/backup-qualification-result.json), SHA-256 `a20d232084af90541c3f09dd3c1c783c2603641686623620ea5af1f33b164a16` | Historical stopped-source config archive: 341 files, three SQLite databases, extracted bytes/modes checked, and candidate clone boot passed with network disabled, no published ports and no live config mount. Source revision `d8a402dd39bf3cd7e5b046c3bf3b955181815a62`; candidate image `sha256:ca3717033dc0206e3b64f697e74b344637eb3b197f9910c1018c74e8b22c2001` | Current schema, saved-quiz licensing, Activity Store, current operator/config or encrypted offsite restore. The reported 9.404-second stop-to-healthy interval is historical and is not a current product RTO/RPO           |
| [Historical backup/operator review](../extensions/plans/phase3-takeover-20261117/production-handoff-20261118/backup-and-provenance-review.json)                                                           | Preserved November 18 receipts report isolated restore/clone boot and an actual failed deployment followed by container rollback without restoring data                                                                                                                                                                                                               | No new observation of those operations in this lane; current operator bytes do not establish which bytes ran historically                                                                                                   |
| [Activity compiled-artifact archive](../activity-intelligence/archive-receipt-corrective.json)                                                                                                            | Encrypted remote readback and a separate local restore matched an 11,120,737-byte compiled application archive, SHA-256 `5ac7e559a9e2a3eb71050f07598ae85f9519553db0616cab2b72ee3666a11d52`                                                                                                                                                                            | The receipt explicitly excludes configuration, credentials, databases and customer records                                                                                                                                  |
| Existing offsite backup preparation, `tadazz-backup-prep-20261125-cad48291/qualification-v4-acl-delta` on GCP                                                                                             | The saved synthetic qualification reports encrypted roundtrip/committed-WAL, private workspace and commit-recovery checks. All nine source hashes in that receipt still match. Its `production_access` is false                                                                                                                                                       | No fresh production archive, actual Windows scheduled-context success, current recipient/key recovery availability, or full Linux application boot. The README explicitly leaves full app-boot recovery to a separate drill |
| [Activity Store recovery](activity-store-recovery.md) and [400-event receipt](evidence/typed-lint/store400/activity-store-lab.json)                                                                       | Actual isolated SQLite SIGKILL, queued-event recovery, lock rejection/retry, separate-directory snapshot restore, integrity and logical comparison. The later run retained all 400 events with zero unexpected duplicates                                                                                                                                             | Full application restart, game continuity, provider recovery, production data backup, encrypted transport or a product RTO/RPO                                                                                              |
| [Native binary rollback fault test](native-rollback-injection.md)                                                                                                                                         | Corrected fault injection hit once; the selected regression passed, two fresh recovery processes ran and the unsafe-reference mutation was detected                                                                                                                                                                                                                   | An application deployment rollback or current production data restore; 25 unselected cases are not new passes                                                                                                               |
| Current Activity upgrade helper source                                                                                                                                                                    | Existing design takes a private archive after the source stops, lists it, hashes it and compares source rows and customer file hashes around startup; rollback uses owned containers and preserves data                                                                                                                                                               | Archive listing and a digest do not by themselves prove successful extraction, encrypted offsite custody, restored SQLite logic or restored application behavior                                                            |

The latest 400-event receipt's Activity Store and harness bytes match the reviewed
source exactly: store SHA-256
`8001eb498e6b08158d8b337076b043cb643c4d1306315374e7816b21303cb103`;
harness SHA-256
`bb388148ec5e1cac874c38c8a36ceec05bad21ad6d4da056178cad05da058214`.
This permits scoped evidence reuse subject to the normal dependency, toolchain
and fixture checks. It is not permission to promote that fixture's synthetic
config digest to a production config identity.

## Current recovery and release gaps

These are acceptance gaps in the reviewed evidence set, not assertions that a
backup service has failed or that a historical restore never happened.

| Requirement from TQL-12/TQL-16                                                                                                                                | Status for the current combined candidate                                                        | Required evidence                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full source/image/config/operator binding                                                                                                                     | BLOCKED                                                                                          | Exact candidate image digest, effective config fingerprint, dependency/build provenance and immutable qualification/activation receipt chain                                                                                 |
| Fresh encrypted production-data backup                                                                                                                        | BLOCKED                                                                                          | Current source/mount inventory, coherent capture boundary, complete archive membership, ciphertext and manifest hashes, verified destination receipt, usable approved recipient and actual schedule/last-success observation |
| Restore current backup into a separate directory/host                                                                                                         | NOT_RUN in this lane; current accepted proof absent                                              | Authenticated retrieval/decryption using the existing approved procedure, extraction into a new owned destination, full byte/metadata checks, SQLite and logical comparison, isolated application boot                       |
| Saved quizzes, media, billing/licences and results preserved                                                                                                  | BLOCKED for current candidate                                                                    | Private before/after logical evidence and restored functional checks tied to the same snapshot and source/image/config; public report contains only counts/digests                                                           |
| Current rollback compatibility                                                                                                                                | BLOCKED                                                                                          | Exact retained predecessor image/container/config, tested current-schema compatibility and preserved licence semantics, with controlled isolated rollback evidence                                                           |
| Product recovery time and recovery point                                                                                                                      | NOT_RUN                                                                                          | Declared measurement boundaries and owner-approved objectives, latest acknowledged durable-operation comparison and timed restored service/business acceptance                                                               |
| Application/socket restart, room continuity and duplicate result/payment prevention                                                                           | NOT_RUN by this review                                                                           | Isolated original-application scenarios, independent state/ledger oracles and current-source evidence                                                                                                                        |
| Browser disconnect, network loss/latency, provider/webhook outage, asset failure, backlog, DNS/TLS failure, clock skew, expired session, disk-full and replay | NOT_RUN by this review except the explicitly bounded historical SQLite/queue/replay checks above | Each original critical-dependency scenario classified in the registry; no inference from one store fixture                                                                                                                   |
| Ordinary release preflight, controlled canary and post-release acceptance                                                                                     | BLOCKED                                                                                          | All mandatory pre-release gates passed first; then fresh room/call state, owned drain, approved rollback, exact live routes/assets and labelled QA acceptance under the established workflow                                 |

No new coverage denominator is invented here. Keep each original scenario in the
registry, including blocked and unrun cases. A metadata check, unit fixture,
synthetic encrypted roundtrip, historical clone boot and real current production
canary are different evidence types.

## Preservation contract

Use the existing release/recovery tools and inspect their actual receipts. Do not
replace them with an ad hoc filesystem copy, SQL edit or restore into the live
mount.

- **SQLite:** inventory every database and WAL/SHM/journal companion. Preserve
  coherent source boundaries. A stopped-source archive and a verified stable
  live capture are separate procedures; their proofs are not interchangeable.
  Compare schema, complete original-column row digests and counts. Reopen only
  disposable restored copies for the drill and retain the authenticated archive.
- **Accounts and authentication:** preserve account/session relationships and
  named-file identities. Reuse the reviewed startup/WAL guard. Do not relink
  orphan sidecars or overwrite live databases from a backup.
- **Media and saved games:** verify archive membership, byte hashes, metadata
  required by the runtime, original quiz/game IDs, references and restored
  availability. Verify private media using isolated labelled fixtures; do not
  put customer content or identity lists in public evidence.
- **Licences and money:** preserve tenant plus `sourceQuizId` ownership,
  assignments, participant caps, purchases, refunds/revocations, idempotency
  records and existing one-time remediation deadlines. The server remains
  authoritative for expiry. An already-migrated restore/restart must not extend
  deadlines or create a second assignment or purchase. The accepted saved-game
  contract allows repeat launches and unlimited phone use within the purchased
  participant capacity; a rollback must preserve that contract.
- **Activity data:** the current generic source-row comparison excludes
  `tadazz-activity.sqlite` and the GeoIP database while the whole-config archive
  includes the directory contents. Independently prove Activity outbox/events
  and required GeoIP availability after restore instead of assuming that the
  customer-row comparison covers them.
- **Active games and calls:** a filesystem backup does not establish restoration
  of in-memory room/socket/call state. Use actual zero-room/zero-call checks and
  the owned admission workflow for an approved cutover. Never stop an active
  event to obtain a passing backup or force a blocked drain to succeed.
- **Configuration and secrets:** record effective environment/configuration,
  mount, Caddy, helper and phone-service fingerprints through the existing
  private mechanism. Keep values and credentials private. The offsite config
  package explicitly does not cover full host/TLS/service reinstallation; that
  dependency must have its own recovery evidence.

## Select and qualify the actual operator

The reviewed repository copies and the latest release handoff copies differ:

| File                                            | Repository SHA-256 at review source                                | Latest GCP handoff `operator-r2` SHA-256                           |
| ----------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `scripts/activity/upgrade-activity.py`          | `4461092832ef8ca66562c2d90cb126243874ae25c37850157e7622e461db6519` | `3f504317aaf71013dbd20652bc1f735578e9789e75c3b69262b51e21967089c9` |
| `scripts/activity/upgrade-coherent-activity.py` | `af8ea69bdb92052be6d3208e412c459ae6d77c6d149e5adc4aefc5520d1c603e` | `76519ac3420cb553231b0517977f9e11d4c8370a028f02ea40cf96e42781f08f` |

The handoff `upgrade-activity.py` adds precise billing-column/index validation,
one-time remediation bounds and an already-migrated path that requires exact
existing rows. It also changes the public catalogue comparison. The coherent
wrapper adds an `-r2` suffix to owned rollback/failure names. These are observed
source differences, not a new independent qualification of those changes or
proof that these exact bytes ran in production.

The repository helper's generic `verify_source_rows` call has no per-quiz
column allowance. It must not be used for a first saved-quiz migration merely
because its generic release tests passed. Conversely, do not replace an
already-reviewed current release operator with a copied legacy helper. Select
one explicit set of operator bytes, bind them to the candidate and prior
receipt chain, and reuse accepted tests only where the affected inputs match.

## Safe completion sequence for the release owner

1. **Freeze the candidate and evidence.** Resolve the current integration SHA,
   immutable image, all generated assets, dependency/build inputs, effective
   private config fingerprints, chosen helper hashes and actual predecessor.
   Verify the latest required CI and Quality Lab evidence for that combination.
   Preserve failed attempts and all unknown classifications. Do not stage or
   activate an ordinary release while its mandatory acceptance remains blocked.
2. **Read existing backup state first.** Locate the current immutable producer,
   receiver and scheduled-context receipts. Confirm timestamps and the current
   data/mount scope without printing customer data or keys. A successfully
   registered task or old `last-success` file is not a fresh backup. Reuse a
   suitable authenticated backup rather than creating duplicate captures.
3. **Complete the isolated restore proof.** Under the already approved backup
   procedure, restore into a new private owned directory or isolated host.
   Record archive/cipher/manifest identity, full membership and bytes, required
   filesystem metadata, every SQLite integrity result and logical business
   comparisons. Boot the exact intended candidate with no live data mount,
   no public ports and no provider-capable outbound access. Prove the restored
   account, saved-game, media, licence and result paths with labelled fixtures.
   Keep the original archive and failed attempts.
4. **Prove recovery and rollback.** Measure from explicitly recorded failure and
   recovery boundaries, report excluded setup time, and compare the recovery
   point to the last acknowledged durable operation. Record observed values
   separately from the owner's objective. Exercise the current-schema
   predecessor in isolation and show that restored payment/licence deadlines,
   assignments, saved games and media remain valid.
5. **Perform approved preflight only after acceptance.** Acquire the existing
   single release lock, verify fresh live container/image/config identity,
   active room/call state, exact backup and rollback retention, and the owned
   admission/drain behavior. Unknown state or an active event blocks the
   cutover. Reuse the existing transaction-aware operator; never invent
   clearance by editing its receipts.
6. **Verify the result.** Only after an approved controlled cutover, record the
   actual live revision/image/config, route and asset hashes, labelled QA
   outcomes, customer-data preservation evidence, admission resumption and
   complete gate cleanup. Keep provider evidence correctly classified. Final
   production acceptance cannot precede its actual post-release observations.

### Rollback rules

The existing Activity runbook deliberately uses **container rollback without
automatic customer-data restore**. Writes accepted after a snapshot must not be
erased to make an older image start. Retain the exact old image/container,
private data archive and original Caddy/config identities; reconcile only the
recorded transaction's owned names, flags and namespace rules.

A candidate failure must preserve the same data and its compatible additive
schema. Stop if the old image cannot support the current saved-game licence
contract or schema; a pre-quiz single-start image is not a valid rollback simply
because it boots. A database restore is a separate recovery operation with its
own ownership, reconciliation and acceptance, never an automatic deployment
exception. Interrupted or ambiguous operations require inspection of the
existing private transaction receipts, not a blind retry.

## Required final receipt

Keep raw sensitive evidence private and publish only the minimum metadata:

- Scenario IDs, expected/actual outcomes, evidence type, owner, UTC start/end and
  explicit PASS/FAIL/BLOCKED/NOT_RUN; links to original failures and retests.
- Source commit, image digest, build/source-input hashes, config fingerprint,
  helper hashes, host/environment and prior/current container identities.
- Backup capture boundary, source scope, archive/cipher/manifest hashes and
  bytes, file/database counts, verified offsite readback and approved key
  availability without disclosing the key.
- Restore destination isolation, extraction/metadata checks, SQLite integrity,
  logical digests/counts, licence/payment/idempotency preservation and actual
  restored application acceptance.
- RTO/RPO measurement definitions and observed results, objectives and any gaps;
  rollback result and post-rollback preservation; no reused timing labelled as
  a fresh current-candidate measurement.
- Immutable evidence paths, hashes and verified archive readback. A successful
  backup, a successful restore and a release decision remain separate fields.

Existing operational details remain in the
[Activity release runbook](../activity-intelligence/release-runbook.md),
[WAL recovery procedure](../activity-intelligence/startup-wal-recovery.md) and
[event licence handoff](../../extensions/deployment/event-licence-handoff.md).
This document adds the Quality Lab acceptance boundary and does not weaken those
procedures.
