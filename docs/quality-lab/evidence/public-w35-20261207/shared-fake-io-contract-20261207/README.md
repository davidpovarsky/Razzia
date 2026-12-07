# Shared Socket.IO test fixture contract

This is a fixture-only correction at source commit `610861504b8daec732c570f32ffbe6b5ddedd5b9`, based on `be841368a9009372c06512b443e815e58f51ccd4`. The runtime manager-presence guards and all nine original failing test files remain unchanged.

## Diagnosis

The original de42 root-unit job `146608487215` reported 66 failing cases in nine files, alongside 1,095 passing cases. All 66 first failures were the same missing native namespace contract: 14 cases first failed in `broadcastSessionSnapshot`, and 52 first failed in `Game.broadcastHostPresence`, when code accessed `io.sockets.sockets`.

The shared helper cast a partial object to the native server type without providing the default namespace registry or socket `connected` state. Installed Socket.IO 4.8.4 creates the namespace map before application connection callbacks, sets a newly connected socket's state, then removes its namespace membership and marks it disconnected before the application disconnect callback. The original-source and installed-dependency hashes are in [initial-diagnosis.json](initial-diagnosis.json).

The correction adds a per-fixture registry, connected state, own-room membership, targeted room leave/disconnect behavior and direct socket disconnection. Five new controls cover isolated registries, absence of phantom managers, targeted and repeated disconnect, reconnect identity, room selection and preservation of existing emission logs. The recorder still records requested emissions; it does not simulate successful network delivery.

## Actual results

| Execution | Actual result | Scope |
| --- | --- | --- |
| Original de42 root-unit CI | 1,095 PASS / 66 FAIL | Historical whole-root result; retained |
| Exact old helper restored temporarily | 1 expected FAIL | Unchanged manager/player notification case reproduces the original missing-namespace TypeError |
| Fixed helper, nine original files plus five new controls and native audience file | 111 PASS / 1 FAIL | Original aggregate remains FAIL; the sole remaining failure is an omitted tracked MP4 in this isolated checkout |
| Exact MP4 restoration, selected original case only | 1 PASS / 0 FAIL | 22 other cases excluded by the explicit name filter |
| New fixture controls within the aggregate | 5 PASS | Included in the 111, not additional tests |
| Real native Socket.IO audience controls within the aggregate | 7 PASS | Included in the 111, not additional tests |
| Original configured source gates | PASS | Two-file format, all 233 configured lint rules with zero diagnostics, actual socket TypeScript 7.0.2 project |

The aggregate ended at **2026-12-07 12:33:20 UTC**. Its one failure was `ENOENT` for the original `extensions/fixtures/packages/generated-video.mp4` before the installed-theme case reached its later assertions. The exact 1,736-byte tracked asset was restored from the already resident, verified base bytes: SHA-256 `8e94de92d8154dc3d1daff31048698dfde212ff42eb2ce2c6ea2e76bc1f5e295`, Git blob `83bb0255d86d40b74a466558b1faa5bab01f7382`. No replacement media was generated.

Only that unchanged original case was then run. It passed at **2026-12-07 12:43:05 UTC**, with original assertions, config and case timeouts, one worker, no retries or application-source change. Its body took 518.22 ms. All recorded input hashes were identical before and after, tracked source remained clean and the owned process group was absent. The single-case temporary directory was empty. The earlier aggregate retained only the recorded Node/tsx cache directories.

**There was no second combined 112-case run and no new whole-root run.** The two receipts must remain separate. The first controller's process exited zero after writing a FAIL receipt; its receipt and Vitest exit one are authoritative. The recovery controller explicitly propagates its final verdict to the process exit code.

## Commands and controls

The original negative control temporarily substituted the exact old helper in this owned tree, ran the unchanged `notifies the manager and the players` case, then restored the fixed bytes in a `finally` block. The original TypeError was required, rather than accepting any failure. The subsequent fixed run included the entire unchanged `game.test.ts` file, which passed all 40 cases.

The recovery command was:

```sh
node node_modules/vitest/vitest.mjs run \
  packages/socket/src/api/managed-clients.test.ts \
  --maxWorkers=1 \
  --testNamePattern='launches the original installed custom theme with its music/media and charges/saves under its owner' \
  --reporter=json --outputFile=<private-report-path>
```

No case timeout or Vitest configuration was overridden. The controller had a separate 120-second custody bound; execution completed in 7.70 seconds. Every owned process group was checked after exit; no forced cleanup was needed.

The configured lint used the existing official `tsgolint` wrapper on PATH and the repository's unchanged rules. No dependency installation, runtime-guard fallback or assertion relaxation was introduced.

## Evidence and limits

[result.json](result.json) provides safe result metadata; [evidence-manifest.json](evidence-manifest.json) binds the retained private receipts, reports, controller sources and output bytes by size and SHA-256. Raw reports and logs remain private. Historical receipt bytes, including the failed aggregate and initial preparation errors, have not been replaced.

The initial source-materialization attempt stopped on a missing promisor object with lazy fetch disabled. This was preparation without test execution. It was resolved by using resident index identities and matching source files, without changing shared sparse-checkout configuration. The MP4 omission was a separate later preparation defect and is retained in the actual aggregate result.

These tests use disposable synthetic fixtures. The managed-client case title's billing wording does not establish a real PSP charge. No production, provider, payment or PSTN operation occurred in this work. The separate full-show and strict five-room shutdown failures remain open; no performance or release acceptance is inferred from this fixture correction.
