# Account startup locks and the corrective Activity release

Task: `1221154715625729`. This document describes the verified defect, the
bounded recovery operator, and its acceptance gates. It is not a substitute for
the final production deployment and cleanup receipts.

## Corrective production status

The R9 corrective activation succeeded on **2026-12-04 at 08:05:40 UTC**. Its
production receipts verified all ten non-fixture source tables, the final orphan
view and the preserved empty named generation. They report
`namedGenerationMode=empty_readonly`, `namedGenerationPreserved=true`, and no
database replacement or restore. The release verified 138 application routes,
preserved the phone services, Caddy configuration and runtime secrets, and
resumed admission after cleanup of its owned gate.

| Bound artifact           | Verified identity                                                         |
| ------------------------ | ------------------------------------------------------------------------- |
| Corrective application   | `95c5b524575d3925d4a0f0df83637e3729a64c58`                                |
| Published operator chain | `796758bbdb35ca2122e8eb125be7e1ef64bbaab1`                                |
| Production image         | `sha256:603421dc9f7c288b95334c3b239cb4e79870f451848902fc97a6b821bb911712` |
| Production container     | `3c283bc987c35ee9ab64d0a26291238fd7440e376a65e845d78a242afacfd920`        |
| Recovery helper SHA-256  | `db11c331b72e06b07f3358fd684868f9b273a73f46b464249c1cc8ca1abfb210`        |
| Upgrade operator SHA-256 | `67e3529a2b315b7ddada1327750ce125cff8f1145defeb43e930583fc1f2bbd2`        |

The actual production browser acceptance passed all six groups at 08:10:54 UTC;
the subsequent production API/privacy acceptance passed all five checks at
08:12:28 UTC. **Fresh-fixture cleanup and still-unexpired JWT revocation were
verified at 08:14:50 UTC. Credential retirement and the final operational checks
are also complete**, as detailed below. The status cutoff is 2026-12-04 at
08:17:09 UTC; earlier failed attempts remain recorded as failures.

## What the production acceptance found

The initial Activity application `1dc278d934e3ad07f01255553e3f395c6fe3a94a`
passed its scoped production UI, ingest, consent, privacy, export and asset
checks. Its final QA-session cleanup then detected a real discrepancy: an
external SQLite connection saw both owned QA accounts disabled and their
sessions removed, while the running native host still accepted their JWTs.
The failed cleanup was retained as a failed acceptance gate.

The native process held the same account database inode as the mounted path,
but its WAL and SHM descriptors referred to deleted files. Private, stable
copies of the main database and those open files were preserved. Independent
reconstruction found valid databases and equal schema and non-fixture rows in
all ten source tables. The observed difference was confined to the two QA
accounts and their sessions. No customer rows are included in public evidence.

The exact-image synthetic reproduction is recorded in
[account-wal-lock-reproduction.json](evidence/account-wal-lock-reproduction.json).
The initial successful checks and failed revocation are separately recorded in
[initial-production-acceptance.json](evidence/initial-production-acceptance.json).

## Cause and application fix

Both startup entrypoints called `checkAccountConfiguration()` to open the live
account database and subsequently called `readStartupOwnerSnapshot()` again.
The latter performed raw opens, reads and closes of the database, WAL and SHM
from the same process. SQLite documents that a separate `close()` in the same
process can release that process's POSIX advisory locks; it expressly warns
against bypassing SQLite to read a database while a connection is open.
See [SQLite's locking explanation, section 2.2](https://www.sqlite.org/howtocorrupt.html).

The exact production image, running Node 24.22.1 and SQLite 3.53.4, reproduced
the distinction: normal connections retained the named sidecars and observed
external revocation; the raw snapshot sequence lost the sidecars and continued
accepting the revoked session.

Application commit `6af32610a0d2f2e8c183defdbc6a4d184caff270` makes four
source/test changes:

1. Both native-host and legacy socket startup complete their second fresh owner
   snapshot and guarded journal recovery before opening the live account DB.
2. `readStartupOwnerSnapshot()` refuses to run after the singleton DB is open,
   before touching any raw database file.
3. Existing capture consistency, WAL validation, owner identity, recovery-root
   and journal guards remain intact.
4. A cross-process regression verifies stable WAL/SHM inode identity and actual
   route authorization changing from 200 to 401 for the same unexpired JWT.

The new two-case regression and the existing 26-case startup recovery suite
passed. The source change does not itself repair an already running process
with detached sidecars; the controlled transition below handles that state.

## Restricted recovery scope

`scripts/activity/recover-account-wal.py` supports this observed transaction.
It is intentionally unsuitable for arbitrary database repair. It requires the
original private fixture ownership state and successful initial release receipt,
the pinned original fixture helper, the exact current container/image, and the
two known QA identities. A changed fixture password, email, identity, extra
session, schema, or unrelated row fails the comparison.

The upgrade operator first owns the shared release lock and creates its own
native admission flag. It verifies authenticated native zero-room status, then
uses the reviewed namespace-specific NEW-SYN barrier, identical-configuration
nginx graceful reload, complete TCP drain, and public maintenance response.
It never forces an active game or connection to finish.

While that gate is ready, recovery pins external read-only descriptors for the
main database and orphan WAL/SHM. Those descriptors remain open across native
shutdown so a late write cannot disappear with the process. It preserves stable
private copies and applies the following independent proofs:

- WAL header and every relevant frame checksum are valid.
- Both SHM headers agree and have valid checksums, byte order, page size and
  generation salts.
- SHM's committed extent, final frame checksum and database page count match
  the WAL. Reset tails and uncommitted tails are not replayed.
- A private reconstruction replays only `committedWalBytes`.
- The known QA state is reproduced: revoked in the disk copy, still active in
  the native copy. This prevents silently ignored WAL input from passing.
- Complete schema and every non-fixture table agree between the two views.

Only then may the exact old native process stop. Before opening live SQLite,
the operator captures the final pinned files, repeats committed-view validation,
and requires the final non-fixture views to equal the prepared view. A normal
checkpointed empty WAL is checked against the final main database instead.

### Canonical empty named generation

The native orphan descriptors can coexist with an empty pair at the ordinary
`-wal` and `-shm` filenames. SQLite documents that a last read-only connection
can leave these files behind; their presence alone does not establish an
additional committed transaction. See
[SQLite WAL file lifecycle, section 1.4](https://www.sqlite.org/walformat.html).
This explains a possible origin, without claiming which historical process
created the observed pair.

The reviewed helper supports only the exact empty structure independently
reproduced by creating a synthetic WAL-mode database, closing its writer, and
querying it through a separate read-only SQLite process. That process left the
main bytes unchanged, a zero-byte WAL, and a 32,768-byte SHM with SHA-256
`fd4c9fda9cd3f9ae7c962b0ddf37232294d55580e1aa165aa06129b8549389eb`,
matching the observed production pair. Validation requires the complete
canonical native-endian index: both header copies and checksums, format version
3007000, initialized state, zero frame/page/backfill counts, the initial read
marks and an otherwise empty index. A nonempty WAL, malformed header, changed
read mark or nonzero index tail is rejected.

Recovery pins this named pair alongside the main and orphan files. It requires
stable device/inode identity, regular-file type, ownership, mode, size,
timestamps and bytes, with no external descriptor holders or locks on the named
pair, and no rollback journal. A previously absent generation may not appear
later. Before verified stop, the pinned names must remain present and unchanged. After stop,
they may remain at the same inodes or disappear while the pinned, unchanged
empty inodes remain available; replacement files are rejected.

All five final snapshots are saved privately before the second-read stability
check. If either read differs, both observations are saved before recovery
fails. A late nonempty named WAL is therefore retained as evidence rather than
discarded when its last descriptor closes. Named identity, bytes and absence of
external access are checked again after private replay, before opening the live
database. This branch never deletes, checkpoints or relinks a source sidecar,
and does not weaken the original orphan-WAL or non-fixture comparison gates.

The sole source-data mutation is an ownership-checked transaction that disables
the same two QA accounts and removes their exact owned sessions. Every other
row and table must remain unchanged. The operator does not replace the database,
reattach an orphan sidecar, restore a backup, or overwrite another writer's data.

The current recovery helper has **28 passing focused tests**. The earlier
18-case result is historical; ten additional cases cover the real read-only
empty-generation reproduction, strict structure validation, named inode and
timestamp drift, early disappearance, post-stop retention/unlink, foreign
holders and locks, and preservation before rejecting a late or changing write.
The original real WAL reconstruction, checkpointed-empty-WAL path, late customer
commit rejection and descriptor-survival coverage remain. The unchanged pure
WAL validator has 17 passing focused tests, including real SQLite captures and
a real reset tail.

### R8 refusal and verified restoration

The preceding R8 attempt reached a ready gate with zero rooms and zero remaining
connections, then the earlier recovery helper refused the newly observed named
sidecars. This occurred before opening or capturing source files, creating a
live SQLite connection, mutating source data, or stopping the old container.
The operator retained its maintenance response and native admission flag for
review.

At 07:43:20 UTC on 2026-12-04, the release owner verified that the exact original
container, native PID and start time were unchanged, restored the saved original
Caddy runtime, and removed only the owned admission flag. The original process
had never stopped; source files and named sidecars were untouched, owned rules
were absent, and public health returned 200. The temporary maintenance interval
was approximately three minutes and is recorded explicitly, without claiming
uninterrupted HTTP availability. The failed activation and subsequent successful
restoration remain separate in
[upgrade-r8-abort-restoration.json](evidence/upgrade-r8-abort-restoration.json).

Subsequent external preservation established the stable empty generation with
no holders, locks or rollback journal. Only after the isolated reproduction,
new tests and independent review was the narrow support above included in R9.

## Upgrade operator

Use a new private release directory. `release.json` must bind the exact current
base container/image and the compiled application archive. The adjacent operator
and helper files are all bound by their hashes during stage and activation.

`activity-upgrade.json` contains exactly:

```json
{
  "format": "tadazz-activity-upgrade-v1",
  "fixtureRoot": "/path/to/original/private/release",
  "phoneProxy": {
    "container": "<existing full proxy container ID>",
    "image": "sha256:<existing full proxy image ID>"
  }
}
```

Run qualification before activation:

```bash
sudo python3 -B /path/to/upgrade-activity.py stage \
  --release-dir /path/to/new/private/release \
  --base-helper /path/to/reviewed/deploy-integrated.py

sudo python3 -B /path/to/upgrade-activity.py activate \
  --release-dir /path/to/new/private/release \
  --base-helper /path/to/reviewed/deploy-integrated.py
```

Stage uses the exact candidate in network-none containers without production
data mounts. In addition to the existing application/Activity qualification, it
creates an account after native startup, exercises ordinary-manager denial,
revokes externally, and requires 401 from the same still-valid token. It also
qualifies the current immutable base image's nginx configuration.

That nginx inspection uses the unchanged image-default root user, no network,
a read-only root filesystem, all capabilities dropped, no production or bind
mounts, and ten bounded tmpfs mounts for the exact runtime directories. The
configuration sources remain immutable and unmounted. The actual isolated
qualification reproduced the unchanged 18,270-byte configuration dump with
SHA-256 `d030430a03077f5a4d9c6b1c5b1082810e7f57930ba61c8e5b5f7f8e711493d0`.
The earlier R7 runtime-directory failure and accepted layout are retained in
[nginx-upgrade-qualification.json](evidence/nginx-upgrade-qualification.json).

The upgrade preserves the entire installed environment, byte order included,
except `TADAZZ_ACTIVITY_RELEASE_REVISION`. Existing HMAC and operator secrets,
JWT/billing/telephone settings, retention, GeoIP, Caddy bytes and JSON, log
configuration, original phone gateway and auxiliary phone proxy are retained.
This preserves pseudonym continuity and existing operational policy.

After successful stopped recovery, the operator takes a coherent source baseline
and private backup, creates the candidate from the preserved runtime settings,
and verifies exact application routes, customer rows/files, authorization,
native admission, phone identity and public responses. The owned admission flag
is removed only after public validation and gate cleanup succeed.

Any uncertainty before a coherent stopped baseline retains the public maintenance
response and owned admission flag for the release owner. It does not restart the
old process automatically. Private captures and receipts must be inspected;
never force a resume or restore a database to clear this condition. After a
verified coherent baseline, the existing rollback reconciles only
transaction-owned containers and names. It still does not restore a database.

The current upgrade operator has **15 passing focused tests**. Its earlier
13-case result is historical. The suite covers settings/secrets preservation,
native hold ordering, foreign flags, recovery/backup failure, final orphan
attestations, bounded recovery and external revocation qualification; the two
additional groups cover the exact isolated nginx runtime layout and cleanup
after failure, timeout or configuration drift.

## Post-upgrade acceptance and credential retirement

The old fixture JWTs may expire while the fix is built. Expired-token denial is
insufficient to prove immediate session revocation. For that reason,
`renew-production-fixtures.py` issues fresh bounded sessions only after verifying
the successful corrective deployment, original ownership and stopped repair.
It reuses the same two disabled QA identities; it cannot adopt a customer,
extend another session, change passwords, or broaden administrator scope.
Eight tests cover ownership, disabled state, old/colliding sessions, duplicate
renewal, preservation of unrelated rows and transaction rollback.

After actual production browser/API acceptance, run the unchanged original
`production-fixture.py cleanup` against the new release. Require all of:

- Both accounts disabled and all owned sessions absent.
- Actual 401 at both identity and Activity capabilities routes.
- Cleanup completed before the renewed JWT expiry, preferably with at least
  sixty seconds remaining.
- Token/manifest files removed on production and every temporary handoff host.
- No deleted account WAL/SHM descriptors in the new native process.
- Healthy public service, no admission hold and unchanged phone services.

### Verified final production outcomes

Cleanup completed at **08:14:50 UTC on 2026-12-04**. Both renewed QA JWTs still
had 1,307 seconds remaining before their 08:36:38 UTC expiry. The same tokens
received actual HTTP 401 at `/api/accounts/me` and
`/api/activity/capabilities` through loopback and through all four public HTTPS
account/route checks. Both owned QA accounts were disabled, their sessions were
absent, and unrelated rows were preserved. The old expired JWTs were explicitly
not used as evidence that the defect was fixed.

The native process remained PID `3467873`, start ticks `261202438`, throughout
fixture renewal and revocation. Its account database inode set stayed unchanged,
with no deleted account WAL/SHM descriptors. This verifies immediate revocation
in the same running process, without relying on a restart or token expiry.

Token and manifest files from both R9 and the failed original R6 were removed;
R6's failed ownership state remains preserved privately. Production, Windows and
transit credential copies were removed. At 08:15:27 UTC, ownership and hashes
were checked before removing the cloud browser's admin token, manifest and
private handoff directory. Credential material is not included in public
evidence.

The final operational check at **08:17:09 UTC** verified public HTTP 200, open
admission, unchanged phone/SIP services, Caddy and GeoIP configuration, and a
successful SQLite `quick_check`. All 69 checked assets, totaling 49,448,854
bytes, matched their expected hashes. One hundred Caddy log samples contained
none of the prohibited fields. The Activity queue depth was **1** in that
transient snapshot; this receipt does not claim a zero queue depth.

These final successful outcomes satisfy the post-upgrade acceptance and
credential-retirement gates above. The initial failed cleanup and R8 refusal
remain preserved as distinct historical results.
