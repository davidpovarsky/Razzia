# Original package operator lanes in disposable CI

## Scope and current evidence

This change makes two existing operator lanes executable in a fresh Docker
boundary. It preserves the original case identities, timeouts, client counts, and
assertions. It does not admit the trusted operator status.

| Original lane                                   | Source cases | Projects            | Browser executions |
| ----------------------------------------------- | -----------: | ------------------- | -----------------: |
| package-runtime                                 |            6 | Chromium and WebKit |                 12 |
| package-sequence                                |            1 | Chromium            |                  1 |
| Separate staged Tzila lane, outside this runner |            1 | Chromium            |                  1 |

The checks in offline-controls-final.json are **17 offline metadata mutation
controls**, Python compilation, and a clean diff check. They execute no Docker
container, browser, package compiler, dependency fixture code, production
request, or real telephone call. Both unit attempts and their raw output are
retained. Their synthetic metadata never counts as operator acceptance.

Actual Node 26 image compilation, original Playwright discovery, all 13 browser
executions, media probing, and package build receipts remain CI work. The root
integration owner wires the separate evidence jobs in the workflow.

## Invocation and immutable inputs

Build scripts/qa/managed-preview-ci.Dockerfile from the exact candidate checkout,
with the workflow's pinned Node 26 image and the complete candidate SHA as
TQL_CANDIDATE_SHA. The image now compiles the original
extensions/qa/package-runtime-server.ts to /runtime/runtime.mjs, which the
existing sequence configuration requires. It uses pinned esbuild 0.28.2 and the
same createRequire banner as the existing trusted platform-runtime build script.
A Node 26 check, syntax check, and nonempty output check run during image build.

Use the actual resulting immutable Docker image ID:

```sh
TQL_PACKAGE_CI_ISOLATED=1 python3 scripts/qa/ci_operator_packages.py \
  --image "$TQL_IMAGE_ID" --lane package-runtime
TQL_PACKAGE_CI_ISOLATED=1 python3 scripts/qa/ci_operator_packages.py \
  --image "$TQL_IMAGE_ID" --lane package-sequence
```

The runner also requires GITHUB_ACTIONS=true, an ordinary nonroot runner UID, a
clean tracked checkout, and an image revision label equal to the current candidate
SHA. The runtime's observed image ID must match. Each lane uses a separate
work/quality-lab/operator-packages/<lane> evidence directory; existing evidence is
never overwritten.

The original configurations and reviewed routing ledger supply exact case
identities and projects. Discovery and final results must match that ledger.
Every execution must pass on its only attempt and retain its own nonempty trace
beneath the evidence mount. Missing, extra, duplicate, skipped, flaky, retried,
or foreign results fail admission.

## Isolation and finite execution

The existing ci_managed_previews.verify_container boundary check is reused.
The existing four-execution managed-preview runner is unchanged. The application
and browser share one fresh container with:

- disabled external networking, with only its internal loopback servers;
- a read-only image filesystem and an ordinary nonroot UID/GID;
- no published ports, privileges, added capabilities, or privilege escalation;
- exactly one writable bind mount, /evidence, and a bounded /tmp tmpfs;
- no Docker socket or production/customer directory mount;
- 2 CPUs and 512 MiB shared memory in both lanes
- 4 GiB memory and 512 tasks for package-sequence
- 6 GiB memory and 2,048 tasks for package-runtime only.

The host runs the original package-build-worker.py broker. Every compiler job
uses that worker's separate networkless, nonroot, resource-bounded sandbox.
Package input is read-only; output is restricted to its disposable output
directory. Relevant source hashes are recorded and checked after execution.

Original per-case timeouts remain unchanged, including the 420-second load case.
The original fanout remains forty Chromium displays and twenty WebKit displays.
The process-level wait budgets are 65 minutes for package-runtime and 10 minutes
for package-sequence, allowing the original tests to enforce their own limits.
The workflow timeout must also allow image construction. The full display load
hit the previous limit of 512 tasks in job 151932821101. Linux counts browser
threads toward this limit. A new run must still pass every original case.

## Actual package build admission

For each browser, package-runtime requires six successful builds
(managed-client, load, heavy, declarative, arcade, cinematic) and three compiler
rejections (reject-node, reject-dynamic, reject-css). That is **twelve successes
and six expected rejections** in total. Sequence requires one successful
sequence-<candidate prefix> build.

Every request and receipt must bind the actual source archive digest. Its fixture
identity and requested theme must match the original test. A success requires
the pinned toolchain, actual media validation, the original bundle and its digest,
and the exact requested theme set. Declarative correctly has themes=[] and
bundle={}.

A negative result must use the exact original dependency fixture input, produce
no bundle, and contain BUILD_REJECTED with the matching source digest. That alone
is insufficient: the original builder uses that error for media failures too.
The verifier correlates each original worker diagnostic with its job ID and
requires exit 1, TADAZZ_BUILD_REJECTED, and the intended policy cause:

| Fixture | Original required diagnostic                                 |
| ------- | ------------------------------------------------------------ |
| node    | Dependency not allowed: node:fs                              |
| dynamic | Dynamic dependency not allowed                               |
| css     | Dependency not allowed: https://example.invalid/external.css |

Fallback errors without source digests, timeouts, wrong policy causes, missing
diagnostics, duplicate jobs, and unexpected failures fail qualification. These
are the original isolated package-product contracts. The runner does not add a
session-revocation exercise.

## Sequence proof and remaining release boundary

The sequence proof must match the candidate SHA and unique source-run identifier,
reach complete, pass all four original sections, and contain neither a failure nor
a failureState key, even with an empty value. The original test sets its success
flags before its final screenshot; a later failure must not qualify. Real
Playwright exit, case identity, and trace checks are independently required.

Read-only review found an old sequence expectation of a sandbox iframe during
lobby, conflicting with the current root-owned lobby contract. The product lane
owns that narrow reconciliation. This runner preserves the test identity and
retains actual failures without bypassing the oracle.

The separate Tzila case needs its approved private base document, V2 sidecar,
and validated contact book, including the original 31-table fixture. This runner
does not access, recreate, or substitute those inputs. The eight original audio
assets were present and hash-matched in the earlier read-only feasibility review;
they do not supply that missing staged game fixture.

Neither lane publishes GitHub status. Even two successful CI receipts cover only
seven source cases. The original trusted same-candidate Tadazz / operator E2E
gate still requires all eight cases, its original owner identity, and a receipt
digest. operatorStatusAccepted, stagedTzilaExecuted, and productionAcceptance
remain false in this runner's output.

## Review basis

Source baseline: 1e0e16f05b2430ab0f82571531f60e6c04267316.
The contract comes from the original routing ledger, package runtime and sequence
configurations/specs, extensions/src/testkit/package-fixtures.ts,
extensions/qa/package-builder.ts, scripts/qa/package-build-worker.py,
extensions/deployment/package-runtime/build-runtime.cjs, and
scripts/qa/ci-e2e-routing.py.

No production deployment, restore, service change, customer-data operation,
private staged-fixture read, or trusted-status publication was performed.
