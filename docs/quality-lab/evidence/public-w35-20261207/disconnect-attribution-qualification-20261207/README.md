# Disconnect attribution collector — bounded qualification

## Result and scope

The QA-only collector is qualified on the isolated native fixture for its two original three-player SIGTERM/SIGINT lifecycle cases. Both cases passed at source `a91ba489d7a77d5e6f8c214ab4277e3693b66cda`, with the original normal-exit and durable Activity assertions retained. Their diagnostic chains were separately admitted as **RECORDED_WITH_LIMITS** after process termination. The original strict five-room/1,250-player shutdown remains **FAIL**. This work did not repeat that workload, change a deadline, or establish its cause.

The frozen implementation spans exactly six maintained QA paths: the collector, its declaration, its Node controls/profile, the parser, the Python parser controls, and the existing isolated fixture hook. No application method, load driver, monitor, original lifecycle test or strict acceptance verifier was changed by these commits.

## Source handoff

Apply the source chain in order, or review/project the six final file bytes:

1. `26202e9aa8ae842be4c9a076150f21db5b863a8f` — initial bounded collector/parser and controls.
2. `bea7eb28e8d67cec106a80ca5b20e3b3fb4c682e` — resolve the native Socket constructor through the pinned owning package, reject externally supplied Socket targets before wrapping, and scoped source formatting.
3. `2b68133bde90393106f436045099c1f7d8a8dc76` — omit invalid `io.close()` on the profile's never-attached Server.
4. `a91ba489d7a77d5e6f8c214ab4277e3693b66cda` — release the Registry timer created by importing Game, in the profile-only `finally` block.

The final six file hashes are in `PUBLIC_SAFE_VALIDATION.json`. Everything outside `nativeProfile()` in the Node control file is byte-identical between the fully qualified control source and the final profile correction. The 45 unchanged controls were not repeated for the profile-only changes.

The complete local evidence remains under `work/quality-lab/disconnect-attribution-qualification/` in the owned checkout. `docs/quality-lab/disconnect-attribution-qualification-20261207/private-raw-manifest.json` binds the original receipts, logs, failure attempts, controllers, source diffs, and post-exit records by size and SHA-256. Its private paths and the raw files are not publication artifacts.

## Actual verification and retained failures

| Source/attempt | Actual outcome |
|---|---|
| Initial 262 controls | Node 17/17 and Python 27/27 PASS. |
| Initial 262 source gates | Formatter FAIL on two files; configured 233-rule typed lint FAIL with 51 errors and one warning, including the unresolved external Socket import. The two actual TypeScript 7.0.2 leaves nevertheless passed. Native qualification was not started. |
| Corrected bea7 controls/source gates | Node 18/18, Python 27/27, configured four-file formatting and 233-rule typed lint with zero diagnostics PASS. Actual TypeScript 7.0.2 socket and extensions leaves both PASS. |
| First bea7 profile | FAIL before imports: the outer argv used a bare loader path, which Node treated as a package name. |
| Second bea7 profile | FAIL after one descriptor frame: `io.close()` rejected because this Server had never attached an HTTP/Engine.IO transport. |
| 2b profile | FAIL at the unchanged 30-second normal-exit bound; SIGTERM cleanup returned -15. The imported Game module had created Registry's referenced 60-second cleanup interval. |
| Profile cleanup source gate | One missing-blank-line lint error was preserved, corrected within the approved file, then configured formatting and all 233 rules passed. |
| Final a91 profile | PASS, normal exit 0 in 2.71 seconds, exactly one valid fourteen-method frame, no fixture config or surviving owned group. |
| Final a91 original lifecycle | PASS 2/2, original SIGTERM and SIGINT identities and assertions, zero skipped cases. Normal runner exit, both fixture PIDs and owned group absent, config absent, pinned sources unchanged. |
| Separate post-exit attribution | Both cases RECORDED_WITH_LIMITS, two valid ready/final records each, original eight-stage stop sequence and identity/order binding verified. |

The original native command used the existing `extensions/vitest.config.ts` and `extensions/src/server/tql-fixture-shutdown.test.ts`, with its existing per-test bounds and a 90-second outer custody limit. The test still requires normal fixture exit, exactly three joined facts, the one genuine disconnected fact remaining unchanged through shutdown, and an empty durable Activity outbox afterward.

The JSON reporter suppresses the test's console records. The first post-exit reader therefore stopped when it looked for a console exit record; no diagnostic result was admitted by that failed read. The corrected metadata reader attributes normal child exit explicitly to the exact passing original `expect(exit).toEqual({ code: 0, signal: null })` assertion. It does not fabricate a bulk-driver `driver.json` or a standalone console record.

## Why the profile-only corrections were needed

The profile obtains the same Socket and default adapter constructors as the real product owner. The actual application constructs `new ServerIO(server, { path: "/ws" })`, with no alternate adapter or connection-recovery option. The profile's `new Server()` does not attach a transport, open a listener, construct a Game, or connect clients. Its `close()` method nevertheless unconditionally dereferences Engine.IO, so it was inappropriate for this unattached object.

A separate import side effect explained the later normal-exit failure. Game's module-level `Registry.getInstance()` starts Registry's 60-second referenced cleanup interval. The profile now calls only that existing registry's `stopCleanupTask()` in a `finally` block around construction, inspection and output. It neither changes the application's timer policy nor forces the process to exit. The normal exit in the final retry is distinct evidence from the preceding failure.

The fixed profile emits one exact-schema frame. The controller verifies its pinned source profile, Node 24.22.0 / SQLite 3.53.4 runtime, fourteen method rows, and recomputed canonical target digest before accepting it. Other imported-module console lines are retained privately and represented by count/hash only.

## Native diagnostic observations and limits

Each native case recorded four completed native disconnect callbacks, one genuine Game disconnect, one public snapshot, five adapter broadcasts/encodes, one Activity participant/enqueue span and one Activity drain. Both cases recorded native SQLite begin/commit spans. The small fixture does not exercise manager-close or roster-reconcile spans: their counters are zero, and no native coverage of those paths is claimed.

Ready occurs before the original signals-armed record; final occurs after the original before-exit record for the same fixture PID, parent PID, source, run and module hashes. All collection is assessed after the original fixture exits. The collector's records do not change either test's verdict.

This is synchronous invocation attribution only. Returned Promises are not awaited. Diagnostic bookkeeping and synchronous writes add overhead. Completed earlier write costs are reported separately; the final write duration, unfinished/rejected tail, and time outside the selected spans remain unmeasured. Filesystem operations do not acquire a wall-time guarantee merely because each write has a byte cap. No manager/player/public event or durable Activity acceptance is dropped or delayed by a new queue.

Both parsed results explicitly retain `completeTeardownAttribution: false`, `lastWriteDurationReported: false`, `originalAcceptanceOverridden: false` and `causalDiagnosisEstablished: false`. The small observed durations cannot be scaled into a cause or capacity claim for the original 1,250-player failure.

## Operational boundary

All runs used the isolated owned checkout and synthetic fixtures. Original stop/signal order and body, the five-second normal-shutdown guard, load options, Activity durability and all earlier failed runs remain unchanged. No bulk workload, production action, provider traffic, deployment, or public CI run was performed by this qualification. All resource windows were released after owned process cleanup; the final native group ended at 12:45:13.340126 UTC.
