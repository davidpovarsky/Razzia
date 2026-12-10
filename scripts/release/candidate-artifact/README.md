# Exact candidate build and complete artifact proposal

This is an unarmed, source-only build toolkit. It adds one isolated branch workflow and does not change an existing CI workflow, a product source file, production, an account, a provider, or a deployment route. No build is accepted by publishing this source.

## Source selection and activation

The only trigger is a push to `review/tadazz-candidate-artifact-20261210-8f36`. It is outside the existing `main` and `integration/tadazz-next-*` selectors and has no pull-request, release, schedule, or dispatch trigger. GitHub documents that push workflows can run before they are merged to the default branch: [push events and branch filters](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#push).

The checked-in `admission.json` pins aggregate source `4ddda73bf1e97e54a9e636f5d22daac9bffa93ff` and tree `ab1e9edfd40af30db6b985330e43e799f9a23d97`, while deliberately retaining an unarmed state and unresolved acceptance/storage references. Before an authorized push, independent review must accept this exact toolkit and the chosen aggregate source. Its full commit SHA, tree OID, source acceptance reference and receipt SHA-256, toolkit review reference, and existing no-new-charge artifact storage evidence must be recorded. The candidate commit must already be accessible in the same repository. Do not substitute an unreviewed branch name or the toolkit commit for the candidate.

The workflow checks out two separate trees: the exact triggering toolkit SHA, with a narrow sparse checkout, and the separately accepted full candidate under `candidate-source`. Both use the existing pinned checkout action and disable persisted Git credentials. The toolkit's initial proposal parent is only provenance; it does not select the future aggregate source. The artifact records both identities. No automatic retry is provided.

## Preserved six-stage contract

The starting controller is the frozen Wave3 `build-preparation/build-candidate.py`, SHA-256 `b1228f46678958baade1fdd15c8b6faeea93bdcb0280ead78cdc11f20006677e`, under `/mnt/development/evidence/tadazz-engineering-app-wave3-8f36-20261210`. The original eight builder/fixture source pins, public build settings, stage order, verification assertions, and output ceiling remain enforced.

| Stage | Original command, with the selected absolute Node and candidate paths |
| --- | --- |
| Component focus lifecycle | `node focus-lifecycle/run.mjs SOURCE SHA OUTPUT BROWSERS`; only the final browser-cache locator is added |
| Native renderer | `node extensions/qa/build-application-preview.mjs` |
| Native manifest verification | The same command with `--verify-manifest` |
| Canonical web | `node extensions/deployment/build-production-site.mjs --out-dir OUTPUT/overlay/web` |
| Canonical MCP | `node extensions/src/mcp-app/widget/build-full-show.mjs` |
| Canonical native host | `node extensions/deployment/build-native-host.mjs`, with `TADAZZ_NATIVE_HOST_DIST_DIR=OUTPUT/overlay/socket` |

The component fixture bytes are unchanged, SHA-256 `5ed6f376d8c7af3b9456a77c33659dc962a3680e5dc633741db8cf436adac66c`. Its runner changes only the browser locator from the fixed GCP cache to the supplied owned cache; the original six checks, waits, screenshots and closure requirements remain. This fixture is not full product/browser acceptance.

## Explicit GCP-to-hosted-runner mapping

| Existing GCP input | Hosted-runner equivalent and guard |
| --- | --- |
| Fixed Wave3 working tree | Full isolated `$GITHUB_WORKSPACE/candidate-source`, exact accepted commit and tree, tracked clean before work |
| `/usr/local/bin/node` | Existing setup-node action, version 24.22.0; actual x64/ABI 137 and binary SHA-256 `67ca5783febb8bf85736c79fcdd92c8d6d465a0eb2a082672bcdfa76a506751c` required |
| 117 shared-cache links | The same 117 relative package paths and package.json hashes, from an isolated frozen install; 111 third-party targets must resolve below candidate `node_modules/.pnpm`; six first-party links must resolve to their exact candidate packages |
| Original dependency reference `d0f973eb7e94ddfb1f8c2e467557051979db4b38a895c52135d3401f5d943e15` | `dependency-reference.json` removes only host-specific cache targets and adds explicit first-party workspace targets; no package hash is changed |
| Fixed Playwright cache | New attempt-specific directory under `RUNNER_TEMP`; original Playwright 1.64.0 headless revision 1248 required; all installed browser bytes are inventoried and rechecked |
| Root-owned transient unit | Ordinary hosted-runner identity; sudo is used only to create/stop the unique owned systemd unit, with explicit numeric User/Group |
| GCP artifact sibling directory | New `candidate-source/work/candidate-artifacts/gh-RUN-ATTEMPT`; reuse is rejected |
| Shared GCP slot receipt | Exact disposable GitHub run/attempt identity; no GCP slot is consumed |

The existing pnpm 11 setup action, frozen lockfile and `pnpm install --frozen-lockfile --ignore-scripts` route are reused. No new Actions cache is requested. The actual pnpm minor version is recorded; an exact historical GCP pnpm version was not established. The selected lockfile and every original dependency package pin must match. Chromium setup has network access; the six-stage build unit has a private network and a fresh HOME with only the original public environment values.

## Limits and physical completion

The original build limits remain: 2 GiB memory, no swap, CPU quota 100%, 1,400 MiB Node heap, GOMAXPROCS 1, 120 seconds per stage within 180 seconds of inner work, 210-second unit maximum, 10-second stop grace and 235-second controller deadline. Fresh available memory must be at least 3 GiB. Fresh free space must be at least 10,200,547,328 bytes: the original 8 GiB reserve plus 1.5 GiB output allocation. The reserve is rechecked during work.

The controller validates the exact cgroup before reading process identities, checks the observed resource settings, and records two closure probes with the unit stopped, cgroup absent, remembered process identities gone and collector exited. Only its own unit may be stopped. Cancellation or missing closure cannot produce an accepted artifact. Any original failure and original worker receipt are retained without converting them into a pass.

The disposable standard `ubuntu-24.04` job has a 25-minute outer limit. Dependency and Chromium setup have five-minute step limits each. The six-stage step has six minutes to include its original bounded controller cleanup. Sealing has six minutes so it does not truncate the unchanged original CMS helper's 300-second encryption bound. These are new setup/packaging wrappers, not changes to the original six-stage acceptance deadlines.

## Complete encrypted artifact custody

Only a successful six-stage receipt plus physical closure permits the complete runtime directories:

- `overlay/web`: the complete canonical branded site, site assets and packaged native application runtime.
- `overlay/mcp`: full-show HTML and both original MCP provenance manifests.
- `overlay/socket`: complete canonical native host output and its provenance.
- `native-metadata`: generated native manifest, artifact, registry and verification records.

The artifact also contains original build logs, source snapshots, commands, public settings, toolchain attestation, resource observations, physical closure and synthetic component evidence. `COMPLETE_ARTIFACT_HANDOFF.json` enumerates every selected file's bytes, mode and SHA-256 and binds the candidate commit/tree and toolkit SHA. A failed build retains only original bounded failure evidence and never labels its partial output as a complete runtime.

The worker now records `runtime-inventory.json` for all four complete physical runtime directories before finalizing its receipt. The receipt pins that inventory; physical closure pins the exact receipt. Before packaging, every current file, byte hash and mode must match that producer inventory, and all original web/native/MCP/host digest and pairing checks must still hold. The retained inventory's complete file set must equal the original sealer's selected runtime set. Hidden descendants, including empty hidden directories, cause a block instead of being silently omitted. The same bindings are rechecked after sealing. Old receipts without this new producer inventory are not promoted or backfilled; a fresh accepted build must produce it.

The existing `scripts/qa/seal_artifact.py` is reused without changes, pinned to `2e443362de44f4e7dce619170aec7cbbc8e385a3122ad4038e84db52007eeb2b`. Its original public certificate fingerprint is required. No private key is used or copied. Direct reuse of its existing function supplies the candidate SHA explicitly; the standard composite would otherwise stamp the toolkit checkout's HEAD.

Only the guarded `evidence.cms` and restricted `receipt.json` are uploaded by the existing pinned upload action, with one-day retention. No database, WAL/SHM, environment file, private key, checkout, dependencies, HOME, customer data or live capture is selected. Before packaging, the original 8 GiB reserve plus space for both the measured archive and encrypted envelope is required. The complete selected source set remains capped at 1.5 GiB.

Immediately before publishing the upload directory, a separate admitted limit checks the actual `evidence.cms` plus `receipt.json` sizes: at most 2,147,483,648 bytes (2 GiB) in total. Exactly those two regular files are permitted; exceeding the limit blocks upload. This is an upload-input limit. The upload action adds its own ZIP/compression wrapper, so it is not an exact maximum for GitHub stored or billed bytes and does not establish account entitlement. The original 1.5 GiB source ceiling, reserve, sealer and completeness checks remain unchanged.

The workflow records the immutable upload ID, URL and GitHub artifact digest. Independent retrieval must still verify that upload, authenticate the CMS envelope through the existing custody route, validate the original archive manifest and candidate/toolkit pins, and qualify actual product behavior. A build artifact is not release clearance; `releaseReady` remains false.

## Entitlement and unresolved execution facts

The repository was observed public, and [GitHub's current documentation](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) identifies the standard public Ubuntu runner as free. No larger runner, subscription or new cache is requested. Artifact storage has a separate documented accounting model; existing account-specific no-new-charge entitlement has not been established by this source proposal. Admission remains blocked until a real evidence reference resolves that condition.

Fresh hosted-runner capacity, availability of the pinned actions/dependencies/browser, actual six-stage completion, artifact upload/readback and independent product acceptance remain unexecuted. The original GCP disk gate remains intact. No space was deleted or reclaimed for this proposal.
