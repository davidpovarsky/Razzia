# Tadazz Activity Intelligence — production release closeout

Asana task: `1221154715625729`. All times in this report are UTC on
**4 December 2026**. The technical release, production acceptance and credential
retirement gates passed. The final operational check completed at **08:17:09**.

The deployed application is `95c5b524575d3925d4a0f0df83637e3729a64c58`.
Its corrective R9 activation completed at **08:05:40**, after a controlled
20.45-second release operation. The actual production interface, API, privacy,
export, authorization revocation and preservation checks subsequently passed.
The selected production results are recorded in
[final-production-acceptance.json](evidence/final-production-acceptance.json).

This report retains the initial authentication defect, the unsuccessful
qualification and release attempts, and the temporary HTTP maintenance
interval. No active game was stopped to complete this release. An absence of
forced game interruption does not mean that every HTTP request was continuously
available: the R8 refusal retained the owned maintenance response for
approximately three minutes before the original service was restored.

## Delivered system

All seven execution domains are integrated on the task branch. The application
uses the existing account, managed-client, game registry, billing and telephone
authorities. The administration entry point is **`/studio/activity`** within the
original Tadazz Studio interface. It appears only for an explicitly authorized
Activity administrator.

| Domain                            | Delivered behavior and supporting specification                                                                                                                                                                                                                                                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event contract and scope          | Versioned events, server-resolved tenant and actor scope, durable sequence cursors, explicit source/evidence categories, strict metadata allowlists and currency-preserving monetary fields. See [contract.md](contract.md).                                                                                                                                    |
| Collection and historical queries | Persistent collection, deduplication, bounded retries, scoped query/export/stream APIs and reconciliation from real existing records. See [ingestion-acceptance.md](ingestion-acceptance.md).                                                                                                                                                                   |
| Native customer and game activity | Accepted account/client actions, client assignments and redemption, editor operations, previews, room lifecycle and participant transitions feed the history. Current room state comes from the native registry. See [instrumentation.md](instrumentation.md).                                                                                                  |
| Payments and telephony            | Financial events follow verified provider/ledger state, with currency and refund meaning retained. A bounded loopback telemetry proxy forwards telephone callbacks to the existing stateful gateway; the gateway and SIP service remain running. See [payments-and-phone.md](payments-and-phone.md) and [gateway-live-alignment.md](gateway-live-alignment.md). |
| Administration interface          | Overview, live activity, customer timelines, conversion funnel and fault views; scoped filters, event details, cursor-based streaming, pause/reconnect and export; English/Hebrew and mobile/tablet layouts in Tadazz's existing design. See [ui-acceptance.md](ui-acceptance.md).                                                                              |
| Privacy and operations            | Optional browser measurement with consent and withdrawal, minimized pseudonymous identifiers, approximate country with provenance, retention and erasure controls, redacted access logs and runtime/storage/backlog health. The public bilingual disclosure and preference link are published. See [privacy-and-operations.md](privacy-and-operations.md).      |
| Integration and safe release      | Exact source/artifact binding, isolated image qualification, scoped production QA, owned admission and maintenance gates, preserved source data, container-only rollback after a coherent baseline, and verified encrypted application archives. See [release-runbook.md](release-runbook.md) and [startup-wal-recovery.md](startup-wal-recovery.md).           |

Business success is recorded at the accepted native operation or verified
provider/ledger boundary. Consented browser observations and inferred inactivity
remain distinguishable from those facts. Existing historical records retain
their source; missing earlier actions, countries, devices or identities remain
unknown. Historical gaps are not filled by guessing. Customer defaults exclude
the explicitly classified synthetic QA activity, and test/staff/unknown data
remain separately inspectable under authorized scope.

## Exact deployed identity and source lineage

| Artifact                          | Verified value                                                            |
| --------------------------------- | ------------------------------------------------------------------------- |
| Application revision              | `95c5b524575d3925d4a0f0df83637e3729a64c58`                                |
| Published operator/recovery chain | `796758bbdb35ca2122e8eb125be7e1ef64bbaab1`                                |
| Task integration branch           | `chatgpt/tadazz-activity-intelligence-20261204-8202013c`                  |
| Production image                  | `sha256:603421dc9f7c288b95334c3b239cb4e79870f451848902fc97a6b821bb911712` |
| Production container              | `3c283bc987c35ee9ab64d0a26291238fd7440e376a65e845d78a242afacfd920`        |
| Compiled application archive      | `integrated-release.tgz`, **11,120,737 bytes**                            |
| Archive SHA-256                   | `5ac7e559a9e2a3eb71050f07598ae85f9519553db0616cab2b72ee3666a11d52`        |
| Qualified application inventory   | **129 files and 138 routes**                                              |
| Public preservation inventory     | **69 HTTPS assets, 49,448,854 bytes**, all expected hashes verified       |
| Upgrade operator SHA-256          | `67e3529a2b315b7ddada1327750ce125cff8f1145defeb43e930583fc1f2bbd2`        |
| Recovery helper SHA-256           | `db11c331b72e06b07f3358fd684868f9b273a73f46b464249c1cc8ca1abfb210`        |

The integration includes the intervening production release
`9d92aa5891af7fe9bcfc14009ee5b831d025aa22`; its host controls, compiled previews
and public assets were preserved. The original Activity release was `1dc278d`.
The corrective source commit `6af32610` fixes account-database startup locking.
`a6a37c27` freezes the generated build provenance, and `95c5b524` incorporates
the reviewed public privacy disclosure and link with its regenerated provenance.
The subsequent commits `1f576ac7` and `796758bb` change only release/recovery
helpers and their tests. They do not rebuild or alter the qualified application.

The compiled source-input hashes were checked against the frozen source tree,
covering 989 widget and 742 native input records. The final documentation and
QA-evidence commit is separate from the running application revision. Source and
operator publication used normal fast-forward updates to the task branch;
unrelated main-branch history was not rewritten.

## Acceptance results and their revision boundaries

The following are separate results. Overlapping suites are not added together
to produce an inflated total, and earlier failed browser captures are not
relabeled as passes.

| Verification                             | Result and precise boundary                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corrective native source checks          | On the `6af32610` build: **198 common/socket**, **226 extensions**, and **44 phone** tests passed; all four TypeScript checks, three design/token/catalog gates and preview/site/widget/native builds passed.                                                                                                                                                       |
| Original v7 journey attempt              | The build receipt remains `success:false`: Chromium 158 timed out capturing the first owned-preview screenshot after three completed business groups. This is preserved as a failed capture attempt.                                                                                                                                                                |
| Fresh native business journey            | **8/8 passed at 06:50:59**, using the exact built v7 native application and matching Chromium 156. Real create/save/assignment/redemption/preview/game/participant/timeline operations produced the events; no direct event seeding or mocked HTTP. Zero page errors and all owned processes closed. See [native-journey-v7](evidence/native-journey-v7/README.md). |
| Final disclosure build                   | The narrow `95c5b524` build passed all **nine affected build/type/design steps**. Renderer JavaScript and CSS remained byte-identical to the already exercised v7 build. This does not claim another full game journey was run on the final revision.                                                                                                               |
| Public disclosure and consent UI         | **4/4 passed at 07:19:59** on the final disclosure bytes: English desktop and Hebrew 390-pixel layout, keyboard controls, the published policy anchor, essential-only decline, and no optional POST/cookie from reading or declining. See [privacy-disclosure-v8](evidence/privacy-disclosure-v8/README.md).                                                        |
| Release safety suites                    | The earlier complete root-run suite passed **138/138**. Subsequent focused final suites passed **15/15 upgrade** and **28/28 recovery** checks. The unchanged 17-case WAL validator and 8-case renewal suite are already covered by earlier qualification; no combined aggregate is asserted.                                                                       |
| Exact-image qualification                | The final image passed isolated qualification without production data mounts, including 138 routes/129 files and actual post-start external session revocation. The immutable nginx configuration proof and final helper hashes were bound into the release.                                                                                                        |
| Actual final production UI               | **6/6 passed at 08:10:54** on `95c5b524`; seven original screenshots, zero page errors, worker exit 0 and all owned browsers closed. See [production-ui-95c5b524.md](production-ui-95c5b524.md) and its [manifest](evidence/production-ui-95c5b524/manifest.json).                                                                                                  |
| Actual final production API/privacy      | **5/5 passed at 08:12:28**; production export also passed. These use the explicitly marked, scoped QA identities. See the [final production receipt](evidence/final-production-acceptance.json).                                                                                                                                                                    |
| Still-unexpired authorization revocation | At **08:14:50**, the same renewed tokens had **1,307 seconds remaining** and received 401 on both loopback routes and all four public HTTPS account/route checks. Both QA accounts were disabled and their owned sessions absent.                                                                                                                                   |
| Final operational preservation           | At **08:17:09**, public health returned 200, admission was open, database quick checks passed, all 69 HTTPS asset hashes matched, and 100 sampled Caddy log records passed the redaction checks.                                                                                                                                                                    |

The original v7 build receipt has SHA-256
`f45629394cfc48b3aeb4fe75933a018b97c17964c6445f4ffb93c834cbbd9e35`;
its final failed capture status is retained. The narrow final build receipt has
SHA-256 `a6e97469abf8674d5a3baab785dda231b167a5246653a368b8a2f2882aa63be0`.
Successful replacement journey evidence is a separate receipt, not an edit to
that original failure.

## Authentication defect found and corrected

The first production release passed its UI and API acceptance, but cleanup
revealed that an external SQLite connection saw the QA accounts revoked while
the native process still accepted their sessions. The native process held
deleted-open WAL/SHM files. The failed result is preserved in
[initial-production-acceptance.json](evidence/initial-production-acceptance.json).

An exact-image synthetic reproduction established the cause: a raw owner-file
snapshot after opening the live SQLite singleton could release same-process
POSIX locks. The application now completes that snapshot before opening the
singleton and refuses a later raw snapshot. The regression exercises external
revocation while the same native process and still-valid token remain active.
See [account-wal-lock-reproduction.json](evidence/account-wal-lock-reproduction.json).

Before corrective shutdown, the reviewed recovery helper preserved and pinned
the main database, orphan WAL/SHM and the independently proven empty named
generation. It validated checksums and committed extents, reconstructed private
views, and compared the complete schema and all ten non-fixture source tables.
After verified shutdown it preserved the final evidence before opening live
SQLite and repeated those comparisons. The only permitted row changes were
revocation of the same two owned QA identities and their sessions. **No database
replacement, backup restore or orphan-sidecar relinking occurred.**

Final production acceptance confirmed that the native PID/start time and all
account-file inodes remained stable across renewal and revocation, with no
deleted account descriptors. Unrelated customer rows remained unchanged. The
complete cause, strict recovery scope and operating procedure are in
[startup-wal-recovery.md](startup-wal-recovery.md).

## Cutover safety, failed attempts and availability

Only the release owner operated production. The release lock, exact container
and image pins, ownership receipts and fresh zero-room observations prevented
overwriting concurrent work. A newly observed production revision caused an
earlier attempt to stop and be integrated before deployment.

The bootstrap gate admits no new application TCP connections while existing
connections drain naturally. An identity-bound, single nginx graceful reload
uses unchanged configuration to retire idle keepalive connections while active
HTTP and WebSocket traffic can finish. All nonterminal application connections
on ports 3000 and 3001 must reach zero; no socket class is exempted. The
corrective upgrade additionally holds native game admission before this gate.
The application drain did not force an active game to stop; the existing phone
gateway and SIP processes remained running.

Earlier natural-drain timeouts restored admission without cutting over. R7
qualification failed inside an isolated nginx fixture before any production
hold; the corrected disposable runtime-directory layout was independently
qualified against the same exact image. See
[nginx-upgrade-qualification.json](evidence/nginx-upgrade-qualification.json).

R8 reached zero rooms/connections but refused the unexpected named sidecar pair
before stopping the old application or opening its source files. The operator
retained maintenance for review. At **07:43:20**, verified pre-stop restoration
returned the exact original Caddy runtime, removed only owned admission state,
and confirmed that the original native process had never stopped. The
approximately three-minute HTTP maintenance interval is recorded in
[upgrade-r8-abort-restoration.json](evidence/upgrade-r8-abort-restoration.json).
The narrow empty-pair support was reproduced, tested and independently reviewed
before the fresh R9 activation.

The final corrective cutover preserved customer source/files, runtime secrets,
GeoIP configuration, Caddy logging and routing, the original phone gateway, SIP
service and existing telemetry proxy. Its sole environment change was the
Activity release revision. The final gate was clean and admission resumed.

## Credential retirement and operational interpretation

The production checks used explicitly marked synthetic accounts with scoped
Activity permissions, never a real owner's session. Both accounts are disabled
and their sessions removed. Revocation was verified while the same JWTs still
had more than twenty-one minutes of validity; expiry cannot explain the 401
results. Production credentials and manifests from both R9 and the earlier
failed R6 cleanup were removed. Hash/ownership-verified deletion of the final
cloud handoff completed at **08:15:27**; intermediate handoff copies were also
removed. Historical failure and recovery receipts remain without credentials.

At the **08:17:09** health snapshot, the Activity queue depth was **1**. A bounded
read-only follow-up at **08:24:22.027** observed depth **0**, no pending age or
attempts, and the same exact final container. Both point-in-time observations
are retained; no continuous-zero backlog claim is made. The 100-record Caddy
redaction check establishes the observed sample; it is not an assertion about
every historical log entry. The still-running phone services and proxy were
verified, but this acceptance did not place a real PSTN call or create a real
charge. Historical call completeness remains explicit; gateway health is not
used to invent a zero active-call count.

## Verified encrypted application archive

Only the exact compiled application tar was stored through the existing
authorized encrypted archive helper:

`dev_archive_crypt:archives/Tadazz/8202013c-95c5b524/integrated-release.tgz`

The helper verified remote readback; a separate restore to a new local path was
independently hashed. Both matched the approved 11,120,737-byte archive and
SHA-256 `5ac7e559a9e2a3eb71050f07598ae85f9519553db0616cab2b72ee3666a11d52`
at **07:25:50**. See the metadata-only
[archive-receipt-corrective.json](archive-receipt-corrective.json).

The initial `1dc278d` compiled artifact remains separately verified in
[archive-receipt.json](archive-receipt.json). Whole delivery bundles, configuration,
environment values, production backups, credentials and customer records were
not included. No original artifact was deleted. Browser evidence remains in
the separately reviewed repository evidence directories.

## Evidence index

- [Final production acceptance and cleanup](evidence/final-production-acceptance.json)
- [Final production UI report](production-ui-95c5b524.md) and [file manifest](evidence/production-ui-95c5b524/manifest.json)
- [Native customer/game journey](evidence/native-journey-v7/README.md)
- [Public privacy disclosure acceptance](evidence/privacy-disclosure-v8/README.md)
- [Startup locking, recovery and operating procedure](startup-wal-recovery.md)
- [Initial acceptance and failed revocation](evidence/initial-production-acceptance.json)
- [R7 nginx qualification failure and accepted fixture](evidence/nginx-upgrade-qualification.json)
- [R8 refusal and verified restoration](evidence/upgrade-r8-abort-restoration.json)
- [Initial production UI history](evidence/production-ui-r3/README.md)
- [Corrective archive readback verification](archive-receipt-corrective.json)
