# Exact-source compute-only proposal

This new lane is **unarmed**. It does not publish or retain a release artifact.
The predecessor artifact toolkit at `059b7219a009eed2a3ec1f8d9aafe198ce2435a1`
remains unchanged, including its unresolved artifact-storage admission.

The checked-in input names aggregate
`ef89c3fc9936e00739b71f4426e22a917bb536a0`, tree
`664ec91b408f618b92c26cfd062e0043f27e5e0f`. Engineering's independent
source-composition review is
`/mnt/development/projects/agent-evidence/tadazz-engineering-candidate-next-8f36-20261210/ROOT_INDEPENDENT_COMPOSITION_REVIEW_v1.json`,
SHA-256 `35b85ac23948306f73109ab3aa90139a8a048ae88a804cc86bffc3ecf05fb375`.
This records Engineering source acceptance. The combined-source Quality review
and the original 31-case qualification outcome remain required before activation;
no Quality acceptance or runtime result is asserted by this binding.

The independently reviewed compute toolkit is
`4248cac832cca227f07e58fa0ff3581d1e9fa399`. Its source-only acceptance is
`/mnt/development/projects/agent-evidence/tadazz-candidate-compute-independent-8f36-20261210/SUCCESSOR_4248_SOURCE_REVIEW_v1.json`,
SHA-256 `b7dffce8fb8c4cad81101de2d3d2f6064171f5978f66df007374233755a856da`.
The source input is explicit. Any later candidate requires its own full SHA, tree
and independent source receipt. This binding remains a local unarmed proposal.

## What one admitted run does

The new workflow accepts only a push to
`review/tadazz-candidate-compute-20261210-8f36`. It uses `contents: read`, the
standard `ubuntu-24.04` runner, a public-repository condition and a 25-minute job
ceiling. The contract also verifies the actual public push payload, toolkit
commit, workflow path, GitHub-hosted Linux x64 environment and Ubuntu24.04.
It does not accept a private repository or self-hosted runner.

It checks out the reviewed toolkit and the separately accepted exact product
source into different directories. Existing pinned checkout/pnpm/setup-node
actions remain in use. Pnpm caching and setup-node automatic caching are
explicitly disabled; there is no cache, artifact-upload or custom-image action.
The original frozen-lock install uses `--ignore-scripts`; the original single
Chromium installation is followed by physical browser-byte attestation.

The original six stages are unchanged:

| Stage | Command and source |
| --- | --- |
| Focus lifecycle | Original `focus-lifecycle/run.mjs`, exact source SHA, six original checks |
| Native renderer | `node extensions/qa/build-application-preview.mjs` |
| Native verification | Same builder with `--verify-manifest` |
| Canonical web | `node extensions/deployment/build-production-site.mjs --out-dir <owned output>/overlay/web` |
| Canonical MCP | `node extensions/src/mcp-app/widget/build-full-show.mjs` |
| Native host | `node extensions/deployment/build-native-host.mjs`, with the original output-directory environment |

The eight builder/fixture source hashes,117 dependency package identities,
Node24.22.0 x64 ABI137 binary hash, pnpm11 constraint, lock hash and Chromium1248
identity are preserved. The original producer receipts and complete physical
runtime inventory verification remain, including native/web/MCP/host pairing.
There is no CMS, sealer import, encryption or upload operation in this lane.

## Resource and physical completion contract

The build requires fresh available disk of **10,200,547,328 bytes**: the original
8GiB reserve plus1.5GiB generated-output budget. It retains the original2GiB
memory cap, zero swap, CPU100%, Node1400MiB heap, GOMAXPROCS1,120-second maximum
per stage,180-second inner budget,210-second unit,10-second stop grace and
235-second controller watchdog. Fresh available memory must be at least3GiB.
No GCP runtime slot is consumed by a separately authorized hosted attempt.

The original ordinary-user/private-network systemd worker, exact cgroup path,
PID birth-time tracking, observed resource checks, two physical closure probes,
OOM rejection, intervention rejection and source/dependency checks remain.
An actual timeout or capacity failure stays a failure; there is no automatic
retry, lower reserve or weaker deadline.

## Path mapping

| Existing GCP role | Disposable hosted-runner location |
| --- | --- |
| Exact source workspace | `$GITHUB_WORKSPACE/candidate-source` |
| External immutable build controller | `$GITHUB_WORKSPACE/scripts/release/candidate-compute/` at exact toolkit SHA |
| Original dependency cache identities | Isolated frozen install under candidate `node_modules/.pnpm`, compared to the same117 package hashes |
| Original Node binary | setup-node's resolved exact24.22.0 binary, compared to the same SHA256 |
| Original Chromium cache | `$RUNNER_TEMP/tadazz-browsers-gh-<run>-<attempt>` with complete byte inventory |
| Build metadata and overlays | Candidate-local `work/candidate-compute/gh-<run>-<attempt>` |
| Source/toolchain admission receipt | `$RUNNER_TEMP/tadazz-compute-gh-<run>-<attempt>` |

These output directories are temporary runner-local build data. They are not
Actions artifacts or caches and are not a new persistent storage route.

## Evidence and limits

After the build, `report` verifies the original worker receipt hash against
physical closure, all six actual stage results and complete producer output
bindings. A fixed allowlist of metadata and original compiler/fixture logs is
emitted as JSON to ordinary Actions logs. Success additionally requires all six
original stage logs to exist and their actual byte strings to match the
producer's `logSha256`; those bindings are checked again for the emitted bytes.
Partial failure evidence may be reported, but it cannot produce a success or
complete-log claim.

The16MiB ceiling is on **this controlled reporter's encoded stdout packet**:
JSON envelopes and escaping, every newline, workflow-command suspension frames
and the final status record are all measured before any bytes are emitted.
The original16MiB raw-read bound is also retained. This is not a ceiling on
other Actions/setup/install logs, GitHub-added framing, stderr or step-summary
storage. A reporting failure returns a nonzero status without an extra stdout
record; unexpected top-level diagnostics are bounded and written to stderr.
If encoded evidence exceeds the limit, the reporter emits bounded partial
hash/size metadata with an explicit failure and omitted-content flags. It
never substitutes that metadata for complete compiler logs or falls back to
an upload. No built JS/HTML/media, checkout, dependency cache, home, DB or
credential input is selected.

Only `PASS_COMPUTE_ONLY` is eligible as the final success label. The summary
states `runtimeArtifactRetained=false` and `releaseReady=false`. Runner-local
compiled outputs are not a usable retained release artifact. Independent
product acceptance, source composition of later fixes, full reusable artifact
custody, final release ownership and production gates remain separate.

## Activation remains a separate reviewed action

Before any push, root must inspect the final exact branch-trigger delta and
this candidate binding, review the original 31-case qualification outcome and
the combined-source Quality receipt, and record an explicit activation reference.
Only that reviewed admission may change state to
`ACCEPTED_SOURCE_AND_COMPUTE_TOOLKIT`. Both source/toolkit review pairs now contain
the concrete receipts above; `state` remains `UNARMED_SOURCE_PROPOSAL` and
`activationReference` remains null, so this checkout cannot execute. A push to
the exact trigger branch is an activation action requiring that review. No
workflow, branch, artifact or cache has been published by preparing this code.

Local tests exercise only the unarmed/public/compute admission boundaries with
temporary synthetic JSON and mocked identity reads. They do not execute a
build, browser, provider, CMS operation or workflow.
