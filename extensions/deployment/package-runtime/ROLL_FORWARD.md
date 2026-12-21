# Qualified package runtime roll-forward

Use one release owner for the runtime, application/MCP and package-worker
sequence. This guide prepares a release from the final integrated commit. It
does not authorize or claim production activation.

The main application serves `https://tadazz.com` through port 3000. The
isolated package runtime serves `https://www.tadazz.com` through the existing
loopback port 3192. The runtime capability file and package store stay mounted
read-only. Existing games, accounts, package pins, signing keys, billing and
gateway configuration are preserved.

## Freeze the source and obtain genuine build evidence

Set `TADAZZ_RELEASE_SHA` to the final 40-character integrated commit **after**
all release-tool changes are merged. Pin a clean source inventory to that
commit. Include these operator files in the canonical native-launch input
manifest, in addition to the normal application inputs:

- `extensions/deployment/release-transaction.py`
- `extensions/deployment/roll-forward-package-worker.py`
- `extensions/deployment/roll-forward-package-runtime.py`
- `extensions/deployment/deploy-mcp-site.py`
- `extensions/deployment/package-runtime/bootstrap.mjs`
- `extensions/deployment/package-runtime/build-runtime.cjs`
- `extensions/deployment/package-runtime/build-capture.cjs`
- `scripts/qa/package-build-worker.py`

The normal application inventory must also include
`extensions/src/presentation/package-runtime/capture-bridge-entry.ts` and all
first-party modules reached by that browser entry. The worker qualifier stages
exactly the canonical input-manifest files, so include the capture build helper
in that manifest before the native-launch run. Both build helpers are executed
build inputs and must appear explicitly in the runtime source inventory. The
canonical runner archives the complete tracked `extensions` tree, so these
files are admitted automatically once committed. Start a fresh run from the
final commit; an earlier inventory or `--reuse-run` cannot qualify new files.

The native-launch runner must execute the actual final source with its pinned
Node/dependency toolchain, retain before/after source hashes, and produce a
successful receipt. Required check labels are `native-site-build`,
`native-application-preview-build`, `native-widget-build` and
`native-launch-build`. All other reported checks must pass too. Do not
write a replacement receipt by hand or substitute local test output for it.

For the approved fresh QA/cache route, use the exact manifest, cache tree,
container and evidence root selected for this final source. The three cache
arguments are all-or-none; the two QA location arguments bind that route.
Historical defaults remain a separate mode. Do not mix receipts between modes.

```bash
TADAZZ_QA_ARGS=(
  --sdk-cache-manifest "$TADAZZ_SDK_MANIFEST"
  --sdk-cache-sha256 "$TADAZZ_SDK_MANIFEST_SHA256"
  --sdk-cache-path "$TADAZZ_SDK_CACHE_PATH"
  --qa-container "$TADAZZ_QA_CONTAINER"
  --qa-evidence-root "$TADAZZ_QA_EVIDENCE_ROOT"
)
python3 -B extensions/qa/phase3-recovery/linux-verify.py native-launch \
  --base-image "$TADAZZ_BASE_IMAGE" "${TADAZZ_QA_ARGS[@]}"
```

Native-launch automatically invokes production-launch after its native matrix
passes, forwards the same image/cache/QA pins and retains that result. Do not
launch a duplicate production-launch qualification. The native acceptance also
requires the `sdk-cache-contracts` and `production-launch-csp-contracts`
regression labels. Browser, full-show and
original-theme qualification must use the same source run and five QA/cache
arguments; preserve their existing independent acceptance gates.

The corresponding build commands, in the frozen source root, are:

```bash
node extensions/qa/build-application-preview.mjs --verify-manifest
VITE_TADAZZ_INLINE_GAME_PREVIEW=true \
VITE_TADAZZ_THEME_BUILDER_ENABLED=true \
  node extensions/deployment/build-production-site.mjs
TADAZZ_REMOTE_QA=1 node extensions/qa/phase2/runtime-package-probe.mjs
TADAZZ_WIDGET_PUBLIC_ORIGIN=https://tadazz.com \
TADAZZ_WIDGET_PACKAGE_RUNTIME_ORIGIN=https://www.tadazz.com \
TADAZZ_PACKAGE_RUNTIME_ORIGIN=https://www.tadazz.com \
  node extensions/src/mcp-app/widget/build-full-show.mjs
node extensions/deployment/build-native-host.mjs
```

The committed native-preview manifest must reproduce under that toolchain.
A failed verification is a source/toolchain discrepancy to resolve before
freezing a new final commit; do not regenerate tracked pins during qualification.

| Overlay directory | Built source                                                   |
| ----------------- | -------------------------------------------------------------- |
| `web/`            | `packages/web/dist/`, including the native application preview |
| `socket/`         | `extensions/src/mcp-app/native-host/dist/`                     |
| `mcp/`            | `extensions/src/mcp-app/widget/dist/`                          |

`unified-site.Dockerfile` copies these artifacts; it does not build them.
The inline-preview and theme-builder flags must be set during the site build;
both widget runtime-origin aliases must also be set during its build so an
inherited widget-specific value cannot override this release pin. The canonical
`extensions/qa/phase3-recovery/linux-verify.py` runner sets these same values
before widget compilation and enables the theme builder before its site build.
Use the freshly inspected immutable application image as `TADAZZ_BASE_IMAGE` and the
final commit as `TADAZZ_SOURCE_REVISION`. Normalize staged web files to
0644 and directories to 0755. Existing stage, restored-backup qualification and
application deployment gates remain required.

Pass the reviewed immutable base explicitly to `stage-mcp-site.py --base-image`
and the same value to `deploy-mcp-site.py --expected-build-base-image`. The
matching proxy qualification must record this image as its `runnerImage`.
The independently inspected live rollback image remains `--expected-image`;
neither pin has an implicit default or accepts a mutable image tag. An existing
canonical MCP nginx include is preserved exactly and is never inserted twice.
The stage gate requires both current site build flags above, the isolated
`https://www.tadazz.com` widget frame origin, and the exact owner-curated public
catalogue from `publishedGameIds`. Historical original-theme qualification stays
mandatory without republishing those historical sample games.

The source run and immutable build base are also explicit proxy-runner inputs:

```bash
python3 -B extensions/qa/phase3-native-consent/proxy-verify.py \
  --source-run "$TADAZZ_SOURCE_RUN" --immutable \
  --base-image "$TADAZZ_BASE_IMAGE" "${TADAZZ_QA_ARGS[@]}"
```

The proxy runner verifies the local image's exact ID and Linux/arm64 platform
before it creates its qualification container. Its receipt is required by stage;
an old receipt from another base image cannot qualify this release.

## Qualify the actual final package worker and runtime

The reusable controller and its driver live in:

```text
docs/extensions/plans/original-themes-20261122/worker-base-inventory-fe25457aa5c7-381ec4f3/
  final-package-worker-qualify.py
  final-package-worker-driver.mts
  final-package-worker-README.md
```

The directory name is historical; all invocation pins must be from this release.
Use the genuine successful native-launch run
`tadazz-codex-<final-sha12>-<8hex>` and the exact canonical source directory
bound by that run's input packet and receipts. For a selected fresh QA root this
is `$TADAZZ_QA_EVIDENCE_ROOT/$TADAZZ_SOURCE_RUN/source`. Do not infer an old
QA container or evidence root from a historical directory name.

Run the reviewed controller as root in the approved qualification resource
window. The following variables are required, each filled from the final
source/native-build evidence, not from an old preparation JSON:

```bash
python3 -B "$TADAZZ_QUALIFIER" \
  --candidate-sha "$TADAZZ_RELEASE_SHA" \
  --source-run "$TADAZZ_SOURCE_RUN" \
  --qa-container "$TADAZZ_QA_CONTAINER" \
  --qa-evidence-root "$TADAZZ_QA_EVIDENCE_ROOT" \
  --base-image "$TADAZZ_WORKER_BASE_IMAGE" \
  --source-root "$TADAZZ_SOURCE_ROOT" \
  --source-tree-sha256 "$TADAZZ_SOURCE_TREE_SHA256" \
  --input-manifest "$TADAZZ_INPUT_MANIFEST" \
  --input-manifest-sha256 "$TADAZZ_INPUT_MANIFEST_SHA256" \
  --native-build-receipt "$TADAZZ_NATIVE_RECEIPT" \
  --native-build-receipt-sha256 "$TADAZZ_NATIVE_RECEIPT_SHA256" \
  --driver "$TADAZZ_WORKER_DRIVER" \
  --driver-sha256 "$TADAZZ_WORKER_DRIVER_SHA256"
```

For the fresh route, `TADAZZ_WORKER_BASE_IMAGE` must equal the exact
`sdkCache.qaImage` bound by the successful native receipt. This compiler image
is independent of `TADAZZ_BASE_IMAGE`, the application launch/proxy/stage base.
The qualifier inspects the actual Linux/arm64 image and records the running
Node version and ABI; the Node version must match the cache identity.
Historical invocation without a fresh cache retains its original fixed worker
base and evidence root.

Stage also takes the paired `--qa-container` and `--qa-evidence-root`
arguments. It requires all seven source/launch/web/browser/full-show/proxy/
original-theme receipts to carry the same complete fresh cache identity,
before/after cache verification and exact frozen lock hashes. Its stage manifest
records that evidence root and cache provenance. A new path by itself cannot
qualify a source tree.

The controller requires 3 GiB available memory and at least 2 GiB Docker disk
headroom, or four times the source size if greater. It creates a fresh
`/home/ubuntu/tadazz-package-worker-<sha12>-<8hex>` root. It verifies all
source bytes in the new immutable worker image, builds a real external theme
package, installs its game into a synthetic native store, decodes and re-exports
its media, and checks a rejected below-minimum cooldown. It also compiles the
runtime with `esbuild@0.28.2` inside that same image.

The existing `compiled-runtime` qualification command runs `build-runtime.cjs`,
which calls `build-capture.cjs` to compile the trusted browser capture bridge
with the same compiler. The browser result is an in-memory IIFE embedded into
`runtime.mjs`; it is not a separately deployed asset. No dependency installation
or standalone capture-helper invocation is required.

The emitted `runtime-source-manifest.json` must inventory the union of server
and browser compiler inputs, plus both build helper files. In particular, its
`sourceInputs` must include `build-runtime.cjs`, `build-capture.cjs` and
`capture-bridge-entry.ts` under their complete repository paths. The qualifier
checks every recorded first-party hash against the canonical input manifest and
verifies the emitted runtime byte hash. Keep these checks active for the new
capture code; a successful server-only build is insufficient.

Accept only `matching-worker-proof.json` with `ok:true`, the final
revision, successful positive/negative cases, matching runtime hashes,
`productionChanged:false`, `customerStorageAccessed:false`,
`activationPerformed:false`, stopped qualification containers and no OOM.
The proof's image is the new worker pin. The default compiled artifacts are
`<qualified-root>/compiled-runtime/runtime.mjs` and
`runtime-source-manifest.json`. Qualification does not activate anything.

## Build the immutable runtime image

Create a fresh task-owned image context and artifact directory. Copy the two
compiled files byte-for-byte from the qualified root, and copy
`bootstrap.mjs` from the same final source. There are exactly three
runtime files in the context's `artifacts/` directory. Keep the qualification
proof and source manifest unchanged.

Use the recorded runtime manifest/runtime hashes and the actual bootstrap hash:

```bash
docker build --network none --pull=false \
  --label "org.opencontainers.image.revision=$TADAZZ_RELEASE_SHA" \
  --label "com.tadazz.package-runtime.source-manifest-sha256=$TADAZZ_RUNTIME_MANIFEST_SHA256" \
  --label "com.tadazz.package-runtime.runtime-sha256=$TADAZZ_RUNTIME_SHA256" \
  --label "com.tadazz.package-runtime.bootstrap-sha256=$TADAZZ_BOOTSTRAP_SHA256" \
  --iidfile "$TADAZZ_RUNTIME_IMAGE_ID_FILE" \
  -f "$TADAZZ_SOURCE_ROOT/extensions/deployment/package-runtime/runtime.Dockerfile" \
  "$TADAZZ_RUNTIME_IMAGE_CONTEXT"
```

The Dockerfile pins its Node base. The image contains no capability or customer
data. Address the result by its immutable `sha256:` ID. The roll-forward
helper verifies image labels, launch policy and, before stopping the live
runtime, the actual bytes of all three files through a stopped candidate.

## Inspect, pin and preflight the runtime replacement

Copy the final helper and `deploy-mcp-site.py` beside each other into the
owned operator directory. The copied bytes must match the qualified source
manifest. All plan, proof and artifact inputs must be canonical absolute paths
to regular root-owned files without writable group/other modes or hard links.
Use 0600 for operator copies and plans.

Inspect the current state without acquiring the release lock, creating a
container, or changing a production file:

```bash
python3 -B "$TADAZZ_OPERATOR_ROOT/roll-forward-package-runtime.py" --action inspect
```

Save its JSON output as `TADAZZ_RUNTIME_INSPECT_FILE` in the owned operator
directory. The observation exposes only IDs, revision, policy hash and
capability-file metadata; no capability value or application environment is
printed. Refresh it immediately before release planning.

Construct the plan from that inspection and the actual qualified artifacts.
`TADAZZ_RUNTIME_ARTIFACT_DIR` must contain the three files copied above;
`TADAZZ_RUNTIME_REPORT_DIR` must not exist yet.

```bash
python3 -B - "$TADAZZ_RUNTIME_INSPECT_FILE" "$TADAZZ_QUALIFIED_ROOT" \
  "$TADAZZ_RUNTIME_ARTIFACT_DIR" "$TADAZZ_RUNTIME_IMAGE_ID_FILE" \
  "$TADAZZ_RELEASE_SHA" "$TADAZZ_RUNTIME_REPORT_DIR" "$TADAZZ_RUNTIME_PLAN" <<'PY'
import hashlib, json, os, pathlib, sys
inspection, qualified, artifacts, image_file, revision, report_dir, plan_file = sys.argv[1:]
qualified, artifacts = pathlib.Path(qualified), pathlib.Path(artifacts)
observed = json.loads(pathlib.Path(inspection).read_bytes())
proof_bytes = (qualified / "matching-worker-proof.json").read_bytes()
proof = json.loads(proof_bytes)
manifest_bytes = (qualified / "source-manifest.json").read_bytes()
manifest = json.loads(manifest_bytes)
assert observed["action"] == "inspect" and observed["productionChanged"] is False
assert proof["ok"] is True and proof["revision"] == revision
assert manifest["revision"] == manifest["appRevision"] == revision
digest = lambda raw: hashlib.sha256(raw).hexdigest()
plan = {
    "format": "tadazz-package-runtime-roll-forward-v1",
    "revision": revision,
    "image": pathlib.Path(image_file).read_text().strip(),
    "worker_image": proof["image"],
    **{key: observed[key] for key in (
        "current_container", "current_image", "current_revision",
        "current_policy_sha256", "app_container", "app_image", "secret_stat")},
    "qualified_root": str(qualified), "artifact_dir": str(artifacts),
    "qualification_sha256": digest(proof_bytes),
    "source_manifest_sha256": digest(manifest_bytes),
    "runtime_manifest_sha256": digest((artifacts / "runtime-source-manifest.json").read_bytes()),
    "runtime_sha256": digest((artifacts / "runtime.mjs").read_bytes()),
    "bootstrap_sha256": digest((artifacts / "bootstrap.mjs").read_bytes()),
    "report_dir": report_dir, "health_seconds": 45,
}
with os.fdopen(os.open(plan_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "w") as stream:
    stream.write(json.dumps(plan, sort_keys=True, indent=2) + "\n")
    stream.flush()
    os.fsync(stream.fileno())
PY
python3 -B "$TADAZZ_OPERATOR_ROOT/roll-forward-package-runtime.py" \
  --action preflight --plan "$TADAZZ_RUNTIME_PLAN"
```

Preflight is read-only. It validates the proof, final source and operator bytes,
image pins, current container policy, application identity, capability metadata,
and localhost/public HTTP boundaries. Its result deliberately reports
`imageBytesVerified:false`: inspecting actual candidate artifact bytes is
the next deployment gate, completed while that candidate is still stopped.

## One owned transaction for admission, runtime, application and worker

Use `release-transaction.py` as the parent of the three canonical operators.
It holds one exclusive `/run/lock/tadazz-mcp-deploy.lock` from preflight through
compensation and final receipt writing. Each child receives the same open file
description through an explicit inherited FD. It validates the exact private
regular file, owner, inode, exclusive flock and parent ownership, then duplicates
that descriptor. Closing a child descriptor does not unlock the parent. There
is no skip-lock option. Standalone helper invocations still acquire the lock
themselves. Do not use the older `/var/lock/tadazz-release.lock` mechanism.

Copy all four final source files beside each other in a private root-owned
operator directory, with byte hashes matching the qualified source manifest:

- `release-transaction.py`
- `deploy-mcp-site.py`
- `roll-forward-package-runtime.py`
- `roll-forward-package-worker.py`

Finish source/native/CI qualification, image builds, stage smoke qualification
and the matching package worker/runtime proof before invoking this controller.
The parent validates those existing inputs before creating its admission flag.
The runtime helper also verifies the actual three artifact bytes in a stopped
candidate before stopping its live predecessor. Restored-candidate qualification
uses a genuine private snapshot taken by the application helper after admission
is held and the existing worker has settled; it cannot be replaced by an old or
synthetic receipt.

### Prepare the exact parent plan

Retain the freshly inspected runtime plan above and a worker plan pinned to the
same final revision, source-manifest hash, matching-worker-proof hash and worker
image. All three report directories must be fresh, distinct, canonical paths
with existing root-owned parents. Use root-owned 0600 plan files.

Create a private application-pins JSON file with these keys. They map directly
to the existing application operator arguments; the controller does not infer
a current container or replace a missing pin:

| Keys                                                                    | Required binding                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `image`, `image_sha256`                                                 | The same final immutable application image ID                                                                |
| `expected_container`, `expected_image`                                  | Fresh exact current application ID and rollback image; also equal the runtime plan's application observation |
| `expected_build_base_image`                                             | Actual immutable base qualified by the stage/proxy evidence                                                  |
| `expected_gateway`, `expected_running_count`                            | Fresh gateway ID and steady running count after an existing worker job settles                               |
| `release_dir`, `stage_manifest_sha256`                                  | Final qualified application stage and exact stage-manifest hash                                              |
| `expected_config_sha256`, `expected_jwk_x`, `client_id`, `redirect_uri` | Existing OAuth configuration proof, public JWK x, client ID and an array of exact callbacks                  |
| Optional `contact_email_to`, `managed_client_proxy_config_sha256`       | The reviewed explicit contact recipient and active managed proxy proof, when required                        |

No operator key, capability value, signing private key, complete Docker
environment or arbitrary command belongs in this plan. The config mount is
fixed to the existing canonical config root, and the package runtime origin
is fixed to `https://www.tadazz.com`.

The following preparation writes a new plan without changing production. The
controller independently validates its complete schema and every source/input
binding before doing any work:

```bash
python3 -B - "$TADAZZ_RUNTIME_PLAN" "$TADAZZ_WORKER_PLAN" \
  "$TADAZZ_APPLICATION_PINS" "$TADAZZ_TRANSACTION_REPORT_DIR" \
  "$TADAZZ_TRANSACTION_PLAN" <<'PY'
import hashlib, json, os, pathlib, sys
runtime_file, worker_file, app_file, report_dir, output = map(pathlib.Path, sys.argv[1:])
runtime_raw, worker_raw = runtime_file.read_bytes(), worker_file.read_bytes()
runtime, worker = json.loads(runtime_raw), json.loads(worker_raw)
application = json.loads(app_file.read_bytes())
manifest_file = pathlib.Path(runtime["qualified_root"]) / "source-manifest.json"
manifest_raw = manifest_file.read_bytes()
manifest = json.loads(manifest_raw)
sha = lambda raw: hashlib.sha256(raw).hexdigest()
revision = runtime["revision"]
assert worker["revision"] == manifest["revision"] == manifest["appRevision"] == revision
assert runtime["qualified_root"] == worker["qualified_root"]
assert runtime["source_manifest_sha256"] == worker["source_manifest_sha256"] == sha(manifest_raw)
assert runtime["qualification_sha256"] == worker["qualification_sha256"]
assert runtime["worker_image"] == worker["image"]
plan = {
    "format": "tadazz-release-transaction-v1", "revision": revision,
    "source_manifest": str(manifest_file), "source_manifest_sha256": sha(manifest_raw),
    "runtime_plan": str(runtime_file), "runtime_plan_sha256": sha(runtime_raw),
    "worker_plan": str(worker_file), "worker_plan_sha256": sha(worker_raw),
    "application": application, "report_dir": str(report_dir),
    "drain_seconds": 90, "settle_seconds": 600,
}
raw = (json.dumps(plan, sort_keys=True, indent=2) + "\n").encode()
fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
with os.fdopen(fd, "wb") as stream:
    stream.write(raw)
    stream.flush()
    os.fsync(stream.fileno())
print(json.dumps({"plan": str(output), "sha256": sha(raw)}))
PY
```

Review and retain the emitted plan hash as `TADAZZ_TRANSACTION_PLAN_SHA256`.
This is the one mutating invocation, to be made by the release owner only after
the final source qualification and the concrete plan are accepted:

```bash
python3 -B "$TADAZZ_OPERATOR_ROOT/release-transaction.py" \
  --plan "$TADAZZ_TRANSACTION_PLAN" \
  --plan-sha256 "$TADAZZ_TRANSACTION_PLAN_SHA256"
```

Do not also invoke the runtime, application or worker activation separately.
The child `--release-lock-fd` argument is an inherited-descriptor contract used
by this parent, not a way to supply an arbitrary unlocked descriptor.

### Executed phases and exact bindings

| Phase             | Required evidence and action                                                                                                                                                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preflight         | Bind final source, all four operator hashes, subordinate plan hashes, stage, qualified images, current runtime/app policy, worker configuration and fresh native status. Preserve the timer's original active/inactive state.                                                                                   |
| Owned drain       | Exclusively create `tadazz-release-drain.json` with a transaction ID and mode 0600. Verify inode and exact contents; poll the authenticated native registry until zero active rooms while admission is closed. A busy room is never force-closed.                                                               |
| Worker quiescence | Stop only `tadazz-package-builder.timer`, then wait for its existing service job to settle. Never stop or kill `tadazz-package-builder.service`. Recheck the exact steady running-container baseline.                                                                                                           |
| Runtime           | Invoke the canonical runtime helper under the inherited lock. Require its genuine successful receipt and fresh exact candidate ID/image/revision/policy, unchanged capability metadata and actual artifact-byte proof.                                                                                          |
| Restored backup   | Use that newly verified runtime identity with application `qualify-backup --qualify-candidate`. Require the actual private receipt and hash, exact old app/image, final candidate image/revision/config and successful restored-candidate policy probes. Refresh the old app's authorized restart timestamp.    |
| Application       | Pass only that actual restored-candidate receipt and hash to the canonical app deploy helper. Its pre-stop guard independently requires a fresh zero-room, draining response. Verify its replacement, retained old container and genuine persisted receipt.                                                     |
| Worker            | Invoke the qualified worker helper last. It sees an already inactive timer, performs a real worker invocation, requires success and preserves the timer's inactive state for the parent.                                                                                                                        |
| Resume            | Verify the recognized healthy app/runtime pair and exact known worker configuration. Restore the timer's original state. Independently verify/remove only this parent's admission flag and require a fresh `draining:false` response. New rooms after reopening are legitimate and may make the count positive. |

The native status reader obtains the operator key from the freshly inspected
application environment in memory and sends it only in the authenticated
loopback GET header. Proxies and redirects are disabled; exact response schema,
timestamp, body size, read deadlines and before/after container/image/config/
start-time identity remain mandatory. A legitimate reported revision of
`unknown` stays `unknown` and is bound only to that actual container environment;
it is never promoted to a qualified source revision.

Both application pre-stops still require exactly zero rooms and
`draining:true`. The parent's read-only observations before draining and after
resuming do not assert zero. Missing keys, stale status or an unsupported endpoint
block release; logs and absent activity events cannot establish zero rooms.

### Recovery and partial outcomes

Every helper remains responsible for its own bounded activation rollback. The
parent preserves each actual stdout result, original receipt path/hash and a
private phase journal. Its `finally` path attempts timer recovery and admission
recovery separately while holding the same canonical lock.

| Failure point                                     | Recovery and retained state                                                                                                                                                                                                                                 |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before owned drain                                | No activation. A foreign existing admission flag is not adopted or deleted; reconcile its actual owner.                                                                                                                                                     |
| Rooms do not drain                                | No helper runs and existing rooms keep running. Remove only this owned flag after verifying the same healthy app/runtime pair. The timer was never touched.                                                                                                 |
| Existing worker does not settle                   | No activation and no worker termination. Restore the original timer only after its job settles safely; independently resume owned admission when the recognized app/runtime pair is healthy.                                                                |
| Runtime activation                                | The runtime helper restores its exact prior container when possible. The parent recognizes only that pinned prior state or a genuinely verified new state. Unknown policy, capability, name or container ownership leaves the gate held for reconciliation. |
| Restored-backup qualification                     | Resume the exact previous application; a successfully verified new runtime may remain. Preserve all backup and qualification evidence.                                                                                                                      |
| Application activation                            | The app helper restores its exact prior container without restoring old customer data. A verified new runtime can remain with that previous app. An unrecognized partial replacement leaves admission held.                                                 |
| Worker activation                                 | The worker helper restores its exact owned old override when possible. A verified new app/runtime can remain; do not roll back application data to match a worker failure. Unknown override/unit/timer edits stay untouched and the timer stays paused.     |
| Receipt write fails after verified activation     | Stop later phases, retain the actual live outcome, and reconcile the missing receipt. Do not repeat the activation or revert a healthy runtime solely for reporting I/O.                                                                                    |
| Timer restoration fails                           | Record the failure and leave the timer paused when appropriate. This failure does not suppress a separately safe owned-admission resume.                                                                                                                    |
| Admission removal succeeds but confirmation fails | Record `admissionRemoved:true` and `admissionResumeVerified:false`. Do not recreate the flag after users may already have entered. Inspect the live state before any further action.                                                                        |

SIGTERM, SIGINT and SIGHUP request cancellation at the next safe helper boundary.
They do not kill the in-flight child or interrupt its rollback; children are
started in separate sessions with the lock FD explicitly inherited. Run the
controller through an owned execution channel whose lifetime covers compensation.
A forced process/cgroup kill, host failure or lost lock ownership requires
inspection of the private phase journal, exact containers, timer and owned flag.
Never delete a leftover flag merely by filename or restart a release blindly.

The final result is successful only when all four original child operations and
their receipts pass, the original timer state is restored, admission resume is
verified and the parent receipt is persisted. No path restores live customer
data from an earlier snapshot.

## Effective worker and application pins

Use `systemctl show` to inspect the service's effective `ExecStart`,
drop-ins, PID/state/result and timer state. The base unit's image may be
overridden and must not be used as the effective pin.

The read-only observation on 2026-12-08 at approximately 03:00 UTC found:

| Item                   | Observed value; refresh before activation                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| Worker source revision | `7aefc7fcdf0b298bba91dc68e69544c895f85c16`                                                              |
| Effective worker image | `sha256:373cd3af175681b053e6e68d1309991351d82c456d1ec656c500a120da1b7ee0`                               |
| Effective broker       | `/opt/tadazz-package-runtime/releases/7aefc7fcdf0b298bba91dc68e69544c895f85c16/package-build-worker.py` |
| Owned override         | `/etc/systemd/system/tadazz-package-builder.service.d/20-qualified-toolchain.conf`                      |
| Base service SHA256    | `7bfd2b44f2409588f162e278e2b3eb5a8671f61d81f1609ad29292608231559c`                                      |
| Timer SHA256           | `d64382e6a29a673708713944b6a0d56b8128f35ca7ba33a0c121b9271f24944d`                                      |
| Override SHA256        | `aee159995da655963b6f3512c418d888bdf36314d7bb689dbb6213120ce724f7`                                      |
| Current broker SHA256  | `b5cb4f5d9c252ca1638613f4c9e8ebe0f0f983d9c3d800ee37bbc145efb9492f`                                      |

The observed timer was active and the service idle with its last result
successful. These are historical observations, not a reusable live-state proof.
Use the existing `roll-forward-package-worker.py --plan <owned-plan>`
with fresh values for its `current_worker`, current image, current override
and worker hashes, base unit/timer hashes, final revision/image/proof/source
hashes, qualified root and fresh report directory. It pauses the timer, waits
for an existing build to finish, atomically changes only its owned override and
restores the timer after verifying a real successful new worker invocation.
Do not run the historical `upgrade-package-worker.py` script.

For the application, use `deploy-mcp-site.py` in its existing
`preflight`, `qualify-backup --qualify-candidate` and `deploy`
modes with the final stage manifest, immutable candidate image and genuine
restored-candidate receipt. Refresh current application/container/gateway pins
and preserve all active configuration flags. Pass
`--package-runtime-origin https://www.tadazz.com` and the newly verified
runtime container, image and independent revision through its three
`--expected-package-runtime-*` arguments. Do not substitute an older
application base for the actual inspected live image.

## Local regression checks

These tests use temporary synthetic files and stateful Docker substitutes; they
make no production, Docker, systemd or network changes:

```bash
python3 -B -m unittest discover -s extensions/deployment \
  -p test_release_transaction.py -v
python3 -B -m unittest discover -s extensions/deployment \
  -p test_roll_forward_package_runtime.py -v
python3 -B extensions/deployment/test-deploy-mcp-site-runtime.py
python3 -B extensions/deployment/test-release-room-gate.py
python3 -B extensions/deployment/deploy-mcp-site.py --self-test
```

Coverage includes read-only inspection/preflight, exact policy preservation,
stopped-candidate byte rejection before live stop, failed start/health rollback,
response loss in forward and compensating operations, incomplete compensation,
live/candidate configuration races, secret rotation, foreign-name conflicts,
source/image pin rejection and final receipt failures. Production qualification
and the final live user journey remain separate required release evidence.
