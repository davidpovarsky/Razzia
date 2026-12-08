# Mandatory managed-client preview routing

The original generic Playwright ledger contains 153 identities in 46 files. Actual discovery exposed two additional managed-client preview tests requiring the separate account/package/private-media fixture. Running them on the generic server is incorrect, and dropping them to restore the count would leave a coverage hole.

The ordinary config now excludes exactly those two files, in addition to the existing theme lab and dedicated Quality Lab golden journey. The new mandatory Managed client previews CI job discovers and runs both unchanged original tests through playwright.package-runtime.config.ts, in Chromium and WebKit: two source cases and four executions. The frozen original ledger is unchanged.

## Verified now

- Actual ordinary discovery: 153 cases, 46 files; every original identity matches.
- Actual dedicated config discovery: exactly two expected cases in both engines.
- Ten focused validator/isolation tests and twelve release-admission tests pass.
- Removing the mandatory managed-preview job in an isolated source mutation makes its independent release-admission assertion fail; original bytes are restored.
- Product-browser lane independently reviewed the fixture, build flags, resource paths, private media, worker and output contracts.

Discovery did not start a browser or server. The first ordinary-user dedicated discovery failed because the host's existing /evidence parent is not traversable. That failure is retained. A subsequent enumeration used a fresh root-owned disposable package-staging-tql-discovery directory, removed afterward; existing parent permissions were unchanged. This is only a discovery receipt, not a privileged application execution.

## Actual runtime remains NOT_RUN

The GCP development host has neither a docker executable nor /var/run/docker.sock. No Docker installation, production-container reuse or unsandboxed package-build substitute was attempted. The new portable CI image and complete application/browser/builder run require actual GitHub runner execution. Therefore image construction, read-only runtime startup and all four browser outcomes remain NOT_RUN, despite passing discovery and validator fixtures.

The image build deliberately verifies the actual ffmpeg and ffprobe version after browser dependencies are installed. If the original pinned Debian decoder version or declared Node base is unavailable, CI fails; no newer decoder may silently be represented as the original 5.1.9 toolchain.

## Execution boundary

The image is built from the checked-out candidate with the frozen workspace lockfile, original native preview and original account site. The inline-game-preview Vite compile flag is explicitly enabled because a runtime flag cannot enable compiled-out UI. Node's resolved repository digest is recorded before building; the immutable resulting local image ID and candidate label must match the actual checkout.

The entire application/browser fixture has no network, no published ports, a read-only root, ordinary runner UID, dropped capabilities, no privilege escalation, a bounded temporary filesystem and one exact evidence bind. Its original HTTP/socket, TLS runtime proxy and browser communicate on loopback inside that container. The game process never receives a Docker socket.

The host broker invokes the unchanged scripts/qa/package-build-worker.py against only this synthetic fixture's store. That original worker starts its separate immutable-image, networkless, read-only UID65534 sandbox, with read-only source and output-only mounts and original CPU/memory/PID/time budgets. Real build receipts are required for both browser fixtures; there is no fake build-ready response.

Admission rejects changed/missing case identities, skips, retries, other browsers replacing an expected browser, missing/empty/escaping trace paths, altered runtime network/privilege/mount boundaries and missing mandatory release jobs. Original traces and test/build results are retained. The private synthetic account configuration and temporary TLS private key are excluded from CI upload paths.

This job supplements the original 153 cases, original eight operator cases and independent golden browser gate. It does not authorize production publication or waive image, provider, PSTN, physical-device or final independent acceptance.
