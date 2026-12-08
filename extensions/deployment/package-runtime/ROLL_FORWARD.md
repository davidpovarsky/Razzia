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
  --base-image "$TADAZZ_BASE_IMAGE"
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
`tadazz-codex-<final-sha12>-<8hex>` and its exact canonical source directory
`/home/ubuntu/tadazz-phase2-20261116/evidence/<source-run>/source`.

Run the reviewed controller as root in the approved qualification resource
window. The following variables are required, each filled from the final
source/native-build evidence, not from an old preparation JSON:

```bash
python3 -B "$TADAZZ_QUALIFIER" \
  --candidate-sha "$TADAZZ_RELEASE_SHA" \
  --source-run "$TADAZZ_SOURCE_RUN" \
  --source-root "$TADAZZ_SOURCE_ROOT" \
  --source-tree-sha256 "$TADAZZ_SOURCE_TREE_SHA256" \
  --input-manifest "$TADAZZ_INPUT_MANIFEST" \
  --input-manifest-sha256 "$TADAZZ_INPUT_MANIFEST_SHA256" \
  --native-build-receipt "$TADAZZ_NATIVE_RECEIPT" \
  --native-build-receipt-sha256 "$TADAZZ_NATIVE_RECEIPT_SHA256" \
  --driver "$TADAZZ_WORKER_DRIVER" \
  --driver-sha256 "$TADAZZ_WORKER_DRIVER_SHA256"
```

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

## Owned room admission gate across the release

Before the runtime, restored-backup qualification, application or worker
activation, one release owner must hold native room admission closed across the
whole transaction. Existing rooms continue running; a drain does not make them
safe to stop until the native registry reports exactly zero.

Use the existing reviewed `OwnedDrainFlag` primitive from
`scripts/activity/deploy-activity.py`, as the activity upgrade operator does.
It creates `CONFIG_PATH/tadazz-release-drain.json` exclusively, with mode 0600,
a transaction identity and no symlink following; it verifies inode and exact
contents before removing only its own flag. Bind its source hash, transaction
identity, actual config mount and current application container/image IDs in
the private release plan. If a flag already exists, reconcile its owner; do not
adopt or delete it.

All canonical mutating helpers use `/run/lock/tadazz-mcp-deploy.lock`.
The release owner must coordinate those lock acquisitions and verify its
unchanged admission flag before each activation and after each helper returns.
Do not hold a second independent descriptor to the same lock while invoking a
helper that acquires it itself. The old `/var/lock/tadazz-release.lock` is a
different lock and is not a substitute. A single release owner and the
exclusively owned native flag cover the intervals between helper invocations;
each helper still rechecks its own exact mutable state under the canonical lock.

`deploy-mcp-site.py` reads only the existing authenticated loopback
`GET /api/internal/activity-release` endpoint. It obtains the operator key
from the freshly inspected application environment in memory and sends it only
as the request header. Never copy that key into command arguments, environment
overrides, reports, receipts or log output. The probe disables proxies and
redirects, bounds the body and socket reads, validates the exact response
schema and timestamp, and pins the container, image, configuration and start
time before and after the request. The reported revision is checked against
that exact container's `TADAZZ_RELEASE_REVISION`; a legitimate `unknown`
remains `unknown` in evidence and does not qualify a source revision.

Both `qualify-backup` and `deploy` require a fresh zero count and
`draining:true` immediately before their first Docker stop. Missing keys,
unavailable or stale status, changed identity, active rooms or unheld admission
stop the operation before any application stop. Generic startup messages, a
quiet log and absent room events never establish zero active rooms. Preflight
can report an unheld zero-room observation, but this does not authorize a stop
and does not assert ownership of the admission flag.

The release owner must use this sequence:

1. Verify the current exact container and mounted config, create its owned
   native admission flag, and obtain a fresh authenticated zero-room proof.
   If rooms remain, keep them running and defer activation; do not force-close
   a room. A missing operator key or endpoint is a release blocker to resolve
   through a separately reviewed bootstrap, never a reason to infer zero.
2. Keep the same owned flag through runtime activation, restored-backup and
   candidate-boot qualification, application cutover and worker activation.
   Recheck ownership and fresh native zero-room evidence before each helper;
   the two application pre-stops independently enforce their own evidence.
3. On success, verify the intended application is healthy, remove only this
   transaction's flag through `OwnedDrainFlag.remove()`, and confirm a fresh
   authenticated response reports `draining:false`.
4. On any failure, finish or reconcile the affected helper's rollback, verify
   which exact application is healthy, and execute the same compensating
   admission resume in the owner's `finally` path. Preserve receipts of the
   actual activation and resume outcomes. If ownership changed or application
   identity/health is unresolved, retain the flag, record that admission remains
   closed and reconcile the conflict; never remove another owner's gate.

This ownership/resume plan is required release evidence. The read-only room
probe does not create, adopt or remove the flag and reports
`checkStopRaceEliminated:false` because it does not own the release-wide
transaction.

## Activation sequence and recovery

After the release owner holds and verifies the admission gate above, confirm
the restorable application backup required by the existing application
operator. The runtime helper uses the same canonical lock but does not itself
own or resume native admission.

1. Run the runtime helper with the freshly reviewed exact plan.
2. Re-inspect the new runtime ID, image and revision. Use those exact pins for
   application/MCP preflight, restored-backup qualification and deployment.
3. Roll forward the package worker last, using its newly qualified image and the
   fresh effective systemd state. This prevents new SDK bundles being produced
   before their runtime and application host are active.

```bash
python3 -B "$TADAZZ_OPERATOR_ROOT/roll-forward-package-runtime.py" \
  --action deploy --plan "$TADAZZ_RUNTIME_PLAN"
```

Require `success:true`, `phase:verified`,
`imageBytesVerified:true`, `previousContainerRetained:true`,
`capabilityFileUnchanged:true` and `receiptPersisted:true`.
The helper clones the exact current runtime configuration and host policy,
updates only the image/source labels plus its operation marker, verifies the
stopped candidate's bytes, and repeats preflight before stopping the old
runtime. It retains the previous container under its unique rollback name.

Any activation or health failure attempts to restore the exact previous
container. Lost Docker responses are reconciled through fresh identity,
policy, name and state inspections, including compensating operations.
Unrecognized ownership, policy changes, secret rotation or an occupied canonical
name produce `reconciliationRequired:true`; the helper never overwrites
the conflicting resource. Preserve the report and inspect before taking further
action. There is no broad container deletion or customer-data restore.

If only final receipt persistence fails, stdout retains the actual live outcome
and IDs with `receiptPersisted:false` and a sanitized error code. The CLI
exits nonzero. Preserve that stdout and reconcile the receipt; do not rerun
deployment or revert a healthy runtime solely because reporting failed.

The helper's rollback is part of its failed activation transaction. It does not
provide a separate post-success rollback command. A later application failure
must be handled by the application operator's exact rollback; the new runtime
can remain while the previous application is restored. If a later runtime
reversion is needed, inspect both exact containers and use a separately reviewed
recovery plan. Never guess an old image or rewrite installed immutable pins.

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
