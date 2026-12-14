#!/usr/bin/env python3
"""Admit one refresh-only image and publish fixed original renderer evidence.

The existing ci_ready_made_return.py owns generation, verification, runtime
isolation and both physical closures. This adapter never invokes its browser
operation, modifies its predicates, or adopts the resulting manifest.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import importlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import sys
from datetime import datetime, timezone

ROOT = Path(__file__).absolute().parents[2]
BASE = "38311d4db6d9fd3dc1276f1f61f0aafb3398767f"
BASE_TREE = "8fe5ad7350514590f5983d955e686801475d498f"
BRANCH = "recovery/tadazz-renderer-refresh-type2-20261214-45bfb9f5"
REPOSITORY = "davidpovarsky/Razzia"
CONTROLS = (
    ".github/workflows/renderer-refresh-reviewed-source.yml",
    "scripts/qa/hosted_renderer_refresh.py",
    "scripts/qa/renderer-refresh-ci.Dockerfile",
    "scripts/qa/renderer-refresh-ci.Dockerfile.dockerignore",
)
MIB = 1024 * 1024
STATE = ROOT / "work/quality-lab/renderer-refresh-reviewed-source"
EVIDENCE = ROOT / "work/quality-lab/ready-made-return/refresh"
PUBLIC = STATE / "public"
MANIFEST = "extensions/src/core/show-library/application-preview-build.json"
NODE_VERSION = "v26.15.0"
NODE_IMAGE = "node:26.15.0-bookworm"
NODE_SHA256 = "8d6c23efd53826dd23137d83c44b504c0909357067947bfc3245513ad42027c6"
LOCK_SHA256 = "e09b441ab585c0785b060e63b7b722af5ac65d7542837886f4df23f1351038de"
PUBLIC_TOTAL = 256 * MIB
PUBLIC_PAYLOAD_LIMIT = 240 * MIB
PUBLIC_MEMBER_LIMIT = 64
PINNED = {
    "scripts/qa/ci_ready_made_return.py": {
        "bytes": 29817,
        "sha256": "4e0dfcd52d8997c17053ea73d677a1cb8e5ec75d5dd72beba910999868fcb6dc",
        "gitBlob": "e16edd1a6eee9986e91236ae4788a60f23e8265a"
    },
    "scripts/qa/ready-made-return-ci.mjs": {
        "bytes": 10831,
        "sha256": "6428f66e89b2bc03134a47a30a49b1491b8474cecd0fc323b5e43bba98c58789",
        "gitBlob": "41ea27eb9f94386b63470217ac7a4a0a529be0a5"
    },
    "extensions/qa/build-application-preview.mjs": {
        "bytes": 11455,
        "sha256": "8da9da32fc46b76ca1c2287915f220199604eb636555790d580ad66c268e1b3a",
        "gitBlob": "9f0f2bbb40e2219828d27648c614670df359bae5"
    },
    "scripts/qa/capture_application_preview.py": {
        "bytes": 46816,
        "sha256": "0e7d9d800ab42309fbc0325b46c9e5fd888032ba8342873174717803bddfe8b8",
        "gitBlob": "6466307234c6d4a4ede03baaf06c1fa44335e896"
    },
    "scripts/qa/ci_managed_previews.py": {
        "bytes": 9508,
        "sha256": "3725ab9667df50fd9a12e1afcc1e118de3a0b87dc92b30de5809e8afafdb8acc",
        "gitBlob": "57c240ce3d8b34dbd7c8ff1b620b0ae009e815ef"
    },
    "scripts/qa/ci_operator_packages.py": {
        "bytes": 45838,
        "sha256": "1c1af15d0ae587a868ebdd15e21512c48cf5e5345612ca1ded76ac8a55959fd8",
        "gitBlob": "097a8a54336e4ef612a4ee4563de733e77e8aa33"
    },
    "scripts/qa/operator_container_resources.py": {
        "bytes": 63262,
        "sha256": "10a085d75f7a08e12bcaa6aa15264d7cecdf6dd19077a1daa45572a4dda25b04",
        "gitBlob": "7568fb1b54ac0cfab550bb673d57f1cbda1474d9"
    },
    "scripts/qa/quality_managed_preview_ci.py": {
        "bytes": 3025,
        "sha256": "1fe303d5b48a7055a08ac8558af9eb248e8c8d6461359eff3b2471c75baf5e4c",
        "gitBlob": "737a98ecfe92a15425f240e9b3ed1eda76741900"
    },
    "scripts/qa/ci-e2e-routing.py": {
        "bytes": 13903,
        "sha256": "dbebda74ab12926cd6ba88465917a09c502a0c4a3269774950ee9292b4f7fd84",
        "gitBlob": "cc82ebba201f03d1a7ce291c97bb516f844ca64b"
    },
    "scripts/qa/quality_lab.py": {
        "bytes": 15474,
        "sha256": "986128a6953f13eba17a695375433b42f400ffb282f0859559cf97447f6a3e69",
        "gitBlob": "042b168e134eb2e389d95879bc13e8b4fb94c20d"
    },
    "scripts/qa/quality_original_assets.py": {
        "bytes": 3429,
        "sha256": "57584eba8d89bf3ed4570fd617d7502964d62ff98399650a2ef49a0f7b7e07b9",
        "gitBlob": "e7d1f22b6a339a563855583e996399b427c89650"
    },
    "pnpm-lock.yaml": {
        "bytes": 242460,
        "sha256": "e09b441ab585c0785b060e63b7b722af5ac65d7542837886f4df23f1351038de",
        "gitBlob": "51863a40725a652d4abcd6023d14bed469e44380"
    },
    "pnpm-workspace.yaml": {
        "bytes": 407,
        "sha256": "a7a9125e9b0bd614032e1c0df1b9dafc754788ac9bb6c6d3b84c10751626565a",
        "gitBlob": "83767511b81966538c73f4721d45d6a080e35f0c"
    },
    "scripts/qa/renderer-refresh-ci.Dockerfile": {
        "bytes": 1869,
        "sha256": "7283481b723d78f829335154bbac5daedf67af2b00586cb84178eae0e8cc0619",
        "gitBlob": "b4d56258c94b33562b0819e582103bf83084e5a3"
    },
    "scripts/qa/renderer-refresh-ci.Dockerfile.dockerignore": {
        "bytes": 314,
        "sha256": "265ddae1c349748a46bbfeda864f72903260ad7c589dd1882f2945d1bb0fa450",
        "gitBlob": "6d2d4ece8d17fee1218c28bc8066b89deede1f51"
    }
}

# These unchanged inputs are bound to the exact parent tree, not a newer branch.
CONTEXT = (
    "AGENTS.md", "package.json", "extensions/package.json",
    "extensions/src/mcp-app/package.json", "packages/common/package.json",
    "packages/web/package.json", "packages/socket/package.json",
    "packages/e2e/package.json", "extensions/tsconfig.json",
    "packages/web/tsconfig.json", "tsconfig.json", MANIFEST,
    "extensions/src/core/show-library/application-library.ts",
    "extensions/site.playwright.config.ts",
    "extensions/src/site/tests/browser/ready-made-games-return.spec.ts",
    "scripts/qa/ready-made-return-ci.Dockerfile.dockerignore",
)
STAGES = ("canonical-asset", "image-pull", "base-inspect", "image-build", "image-inspect")

# Fixed refresh-only collection. In particular, workspace/ and browser evidence
# are never traversed, copied, exported, or used as a fallback.
REFRESH_LIMITS = {
    "receipt.json": 16 * MIB,
    "public-manifest-source.json": 128 * 1024,
    "committed-manifest.json": 8192,
    "worker-result.json": MIB,
    "source-before.json": 32 * MIB,
    "image.json": MIB,
    "init-host.json": MIB,
    "create-intent.json": 65536,
    "created.json": 65536,
    "init-binding.json": 2 * MIB,
    "runtime-boundary.json": MIB,
    "admission.json": 65536,
    "container.log": 16 * MIB,
    "container.stderr.log": 65536,
    "renderer-generate-stdout.log": 8 * MIB,
    "renderer-generate-stderr.log": 8 * MIB,
    "renderer-generate-command.json": 65536,
    "renderer-verify-stdout.log": 8 * MIB,
    "renderer-verify-stderr.log": 8 * MIB,
    "renderer-verify-command.json": 65536,
    "container-resources/samples.jsonl": 16 * MIB,
    "container-resources/summary.json": MIB,
}
BUNDLE_LIMITS = {
    "application-preview-build.json": 2 * MIB,
    "artifact.json": 8 * MIB, "registry.json": 8 * MIB,
    "verification.json": 2 * MIB, "renderer.mjs": 16 * MIB,
    "renderer.css": 16 * MIB,
}


def require(condition, code):
    if not condition:
        raise RuntimeError(code)


def now():
    return datetime.now(timezone.utc).isoformat()


def pin(data):
    return {
        "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
        "gitBlob": hashlib.sha1(
            b"blob " + str(len(data)).encode("ascii") + b"\0" + data
        ).hexdigest(),
    }


def event():
    require(sys.flags.optimize == 0, "assertion-optimization-forbidden")
    require(os.getuid() != 0 and platform.system() == "Linux"
            and platform.machine() == "x86_64", "ordinary-linux-x64-only")
    expected = {
        "GITHUB_ACTIONS": "true", "GITHUB_REPOSITORY": REPOSITORY,
        "GITHUB_EVENT_NAME": "push", "GITHUB_REF": "refs/heads/" + BRANCH,
        "GITHUB_RUN_ATTEMPT": "1", "RUNNER_ENVIRONMENT": "github-hosted",
        "RUNNER_OS": "Linux", "RUNNER_ARCH": "X64",
    }
    require(all(os.environ.get(key) == value for key, value in expected.items()),
            "exact-original-hosted-push-required")
    candidate = os.environ.get("GITHUB_SHA", "")
    run = os.environ.get("GITHUB_RUN_ID", "")
    require(re.fullmatch(r"[0-9a-f]{40}", candidate) is not None
            and re.fullmatch(r"[1-9][0-9]{0,19}", run) is not None,
            "event-identity-format")
    require(os.environ.get("CANDIDATE_SHA") == candidate
            and Path(os.environ.get("GITHUB_WORKSPACE", "")).absolute() == ROOT,
            "candidate-workspace-binding")
    return {"candidate": candidate, "base": BASE, "baseTree": BASE_TREE,
            "branch": BRANCH, "runId": run, "attempt": 1,
            "uid": os.getuid(), "gid": os.getgid()}


def original():
    # Verify the one imported utility before importing its definitions.
    path = ROOT / "scripts/qa/capture_application_preview.py"
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        before = os.fstat(descriptor)
        require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1
                and before.st_size == PINNED[str(path.relative_to(ROOT))]["bytes"],
                "original-utility-shape")
        with os.fdopen(descriptor, "rb", closefd=False) as stream:
            data = stream.read(before.st_size + 1)
        after = os.fstat(descriptor)
        require((before.st_dev, before.st_ino, before.st_size,
                 before.st_mtime_ns, before.st_ctime_ns)
                == (after.st_dev, after.st_ino, after.st_size,
                    after.st_mtime_ns, after.st_ctime_ns)
                and pin(data) == PINNED[str(path.relative_to(ROOT))],
                "original-utility-pin")
    finally:
        os.close(descriptor)
    return importlib.import_module("capture_application_preview")


def raw(original_module, root, relative, limit, *, owned=False):
    # The unchanged reader uses descriptor-relative NOFOLLOW and NONBLOCK.
    with original_module.open_regular(root, relative) as (stream, info):
        require(info.st_nlink == 1 and 0 <= info.st_size <= limit, "fixed-file-bound")
        if owned:
            require(info.st_uid == os.getuid() and info.st_gid == os.getgid()
                    and stat.S_IMODE(info.st_mode) == 0o600,
                    "owned-output-file-identity")
        value = stream.read(limit + 1)
        require(len(value) == info.st_size, "fixed-file-size-changed")
        return value, {
            "dev": info.st_dev, "ino": info.st_ino, "mode": oct(stat.S_IMODE(info.st_mode)),
            "uid": info.st_uid, "gid": info.st_gid, "nlink": info.st_nlink,
            "mtimeNs": str(info.st_mtime_ns), "ctimeNs": str(info.st_ctime_ns),
        }


def write(original_module, path, data):
    require(type(data) is bytes, "output-bytes-required")
    with original_module.exclusive_file(path) as stream:
        require(stream.write(data) == len(data), "exclusive-write-incomplete")
        stream.flush()
        os.fsync(stream.fileno())
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o600
            and info.st_uid == os.getuid() and info.st_gid == os.getgid()
            and info.st_nlink == 1, "exclusive-output-mode")
    return pin(data)


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=True, indent=2) + "\n").encode("ascii")


def mkdir(original_module, path):
    original_module.private_directory(path)
    info = path.lstat()
    require(stat.S_ISDIR(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o700
            and info.st_uid == os.getuid() and info.st_gid == os.getgid(),
            "new-directory-identity")


def owned_directory(path):
    info = path.lstat()
    require(stat.S_ISDIR(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o700
            and info.st_uid == os.getuid() and info.st_gid == os.getgid(),
            "existing-owned-directory-identity")


def input_rows(module, snapshot):
    rows = []
    for path in sorted(set(PINNED) | set(CONTEXT) | set(CONTROLS)):
        committed = {key: value for key, value in snapshot.blob(path).items() if key != "data"}
        data, physical = raw(module, ROOT, path, 16 * MIB)
        observed = pin(data)
        require(observed == committed, "committed-input-content-mismatch")
        require(snapshot.tree[path][0] == "100644", "input-mode-mismatch")
        if path in PINNED:
            require(observed == PINNED[path], "fixed-source-pin-mismatch")
        rows.append({"path": path, **observed, "physical": physical})
    return rows


def admit_source(module, snapshot, identity):
    require(snapshot.git(["rev-list", "--parents", "-n", "1", identity["candidate"]])
            .decode("ascii").split() == [identity["candidate"], BASE],
            "sole-reviewed-parent-required")
    require(snapshot.git(["rev-parse", BASE + "^{tree}"]).decode("ascii").strip()
            == BASE_TREE, "reviewed-parent-tree-required")
    changes = snapshot.git(
        ["diff-tree", "--no-commit-id", "--name-status", "-r", "-z",
         BASE, identity["candidate"]], 65536,
    ).split(b"\0")
    require(changes[-1:] == [b""], "change-list-terminator")
    changes = changes[:-1]
    require(len(changes) == 2 * len(CONTROLS), "exact-four-control-additions")
    pairs = [(changes[index].decode("ascii"), changes[index + 1].decode("utf-8"))
             for index in range(0, len(changes), 2)]
    require(sorted(pairs) == sorted(("A", path) for path in CONTROLS),
            "unreviewed-parent-source-change")
    snapshot.git(["diff", "--quiet", "--no-ext-diff", "--no-textconv",
                  identity["candidate"]])
    return input_rows(module, snapshot)


def run_command(module, executor, report, name, argv, *, timeout, limit, env):
    require(name in STAGES, "fixed-image-stage-only")
    row = {"name": name, "argv": argv, "cwd": str(ROOT),
           "timeoutSeconds": timeout, "stdoutLimit": limit, "stderrLimit": 65536}
    report["stages"].append(row)
    result = None
    start = len(executor.command_receipts)
    try:
        result = executor.command(argv, timeout=timeout, limit=limit, cwd=ROOT,
                                  env=env, target=STATE / (name + "-stdout.log"))
        require(result.code == 0, "image-preparation-command-zero-required")
        return result
    finally:
        row["originalCommandReceipts"] = executor.command_receipts[start:]
        if result is not None:
            stderr = result.error
            row["stderrComplete"] = True
        else:
            receipt = executor.command_receipts[-1] if len(executor.command_receipts) > start else {}
            encoded = receipt.get("retainedStderrBase64")
            stderr = base64.b64decode(encoded, validate=True) if type(encoded) is str else b""
            row["stderrComplete"] = receipt.get("stderrRetainedCompletely") is True
        row["stderr"] = write(module, STATE / (name + "-stderr.log"), stderr)
        write(module, STATE / (name + "-command.json"), json_bytes(row))


def prepare():
    identity = event()
    module = original()
    os.umask(0o077)
    # The fresh hosted checkout has no tracked work/ tree. Never repair/reuse one.
    for path in (ROOT / "work", ROOT / "work/quality-lab",
                 ROOT / "work/quality-lab/ready-made-return", STATE,
                 STATE / "home", STATE / "tmp", STATE / "docker-config"):
        mkdir(module, path)
    report = {
        "schema": "hosted-renderer-refresh-preparation-v1", **identity,
        "startedAt": now(), "status": "FAIL", "stages": [],
        "browserExecuted": False, "refreshAdopted": False, "productionAcceptance": False,
        "imageBuildIsToolAcquisitionOnly": True,
        "imageBuildDaemonResourceClosureClaimed": False,
    }
    executor = module.Executor()
    snapshot = None
    completed = False
    try:
        snapshot = module.GitSnapshot(ROOT, identity["candidate"], executor)
        report["sourceBefore"] = admit_source(module, snapshot, identity)
        manifest = snapshot.blob(MANIFEST, retain=True)["data"]
        require(0 < len(manifest) <= 8192, "committed-manifest-bound")
        report["committedManifest"] = write(module, STATE / "before-manifest.json", manifest)
        available = None
        with open("/proc/meminfo", encoding="ascii") as stream:
            for line in stream:
                if line.startswith("MemAvailable:"):
                    available = int(line.split()[1]) * 1024
                    break
        free = shutil.disk_usage(ROOT).free
        require(type(available) is int and available >= 4 * 1024**3 + 64 * MIB
                and free >= 4 * 1024**3 + 64 * MIB, "fresh-image-resource-admission")
        report["freshResources"] = {"memoryAvailable": available, "diskFree": free,
                                    "reserve": 64 * MIB}
        env = {
            "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "HOME": str(STATE / "home"), "TMPDIR": str(STATE / "tmp"),
            "DOCKER_CONFIG": str(STATE / "docker-config"), "DOCKER_BUILDKIT": "1",
            "LANG": "C.UTF-8", "CI": "true", "PYTHONDONTWRITEBYTECODE": "1",
            "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0",
        }
        run_command(module, executor, report, "canonical-asset",
                    [sys.executable, "-B", "scripts/qa/quality_original_assets.py",
                     "--output", "work/quality-lab/ready-made-source-assets.json"],
                    timeout=30, limit=MIB, env=env)
        asset, _ = raw(module, ROOT / "work/quality-lab",
                       "ready-made-source-assets.json", MIB, owned=True)
        asset_record = module.strict_json(asset)
        require(asset_record["status"] == "PASS"
                and asset_record["sourceCommit"] == identity["candidate"],
                "original-canonical-asset-admission")
        report["canonicalAsset"] = pin(asset)
        run_command(module, executor, report, "image-pull", ["docker", "pull", NODE_IMAGE],
                    timeout=180, limit=16 * MIB, env=env)
        base_format = '{"Id":{{json .Id}},"RepoDigests":{{json .RepoDigests}},"Architecture":{{json .Architecture}},"Os":{{json .Os}}}'
        run_command(module, executor, report, "base-inspect",
                    ["docker", "image", "inspect", "--format", base_format, NODE_IMAGE],
                    timeout=30, limit=MIB, env=env)
        base_data, _ = raw(module, STATE, "base-inspect-stdout.log", MIB, owned=True)
        base = module.strict_json(base_data)
        require(base["Architecture"] == "amd64" and base["Os"] == "linux"
                and re.fullmatch(r"sha256:[0-9a-f]{64}", base["Id"]) is not None,
                "exact-base-image-platform")
        digests = base.get("RepoDigests")
        require(type(digests) is list and len(digests) == 1
                and type(digests[0]) is str
                and re.fullmatch(r"(?:node|docker\.io/library/node)@sha256:[0-9a-f]{64}",
                                 digests[0]) is not None,
                "one-immutable-node-repodigest")
        report["baseImage"] = base
        run_command(module, executor, report, "image-build", [
            "docker", "build", "--no-cache", "--pull=false", "--progress=plain",
            "--file", CONTROLS[2], "--build-arg", "TQL_NODE_IMAGE=" + digests[0],
            "--build-arg", "TQL_CANDIDATE_SHA=" + identity["candidate"],
            "--iidfile", str(STATE / "image.id"), ".",
        ], timeout=600, limit=16 * MIB, env=env)
        image_data, image_physical = raw(module, STATE, "image.id", 128, owned=True)
        image_id = image_data.decode("ascii").strip()
        require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id) is not None,
                "exact-built-image-id")
        image_format = '{"Id":{{json .Id}},"Labels":{{json .Config.Labels}},"Architecture":{{json .Architecture}},"Os":{{json .Os}}}'
        run_command(module, executor, report, "image-inspect",
                    ["docker", "image", "inspect", "--format", image_format, image_id],
                    timeout=30, limit=MIB, env=env)
        image_raw, _ = raw(module, STATE, "image-inspect-stdout.log", MIB, owned=True)
        image = module.strict_json(image_raw)
        require(image["Id"] == image_id and image["Architecture"] == "amd64"
                and image["Os"] == "linux"
                and image["Labels"].get("org.opencontainers.image.revision") == identity["candidate"],
                "built-image-candidate-binding")
        report["image"] = image
        report["imageIdFile"] = {**pin(image_data), "physical": image_physical}
        require(snapshot.finish([row["path"] for row in report["sourceBefore"]])
                == identity["candidate"], "image-preparation-source-finish")
        snapshot.git(["diff", "--quiet", "--no-ext-diff", "--no-textconv",
                      identity["candidate"]])
        report["sourceAfter"] = input_rows(module, snapshot)
        require(report["sourceAfter"] == report["sourceBefore"], "image-source-bookend")
        completed = True
    except Exception as error:
        report["errorType"] = type(error).__name__
        report["error"] = str(error)[:300]
    finally:
        if snapshot is not None:
            try:
                snapshot.close()
                report["sourceObserverClosure"] = snapshot.batch_cleanup
                require(snapshot.batch_cleanup["complete"] is True, "source-observer-closure")
            except Exception as error:
                completed = False
                report["sourceObserverClosureErrorType"] = type(error).__name__
        report["commands"] = executor.command_receipts
        report["finishedAt"] = now()
        report["status"] = "IMAGE_READY" if completed else "FAIL"
        encoded = json_bytes(report)
        require(len(encoded) <= 8 * MIB, "preparation-receipt-bound")
        write(module, STATE / "PREPARATION.json", encoded)
    print(json.dumps({key: report[key] for key in
                      ("schema", "candidate", "base", "status", "browserExecuted",
                       "refreshAdopted", "productionAcceptance")}))
    return 0 if completed else 1


def qualify(module, identity, captured):
    preparation = module.strict_json(captured["preparation"])
    require(preparation["status"] == "IMAGE_READY"
            and preparation["candidate"] == identity["candidate"]
            and preparation["base"] == BASE and preparation["baseTree"] == BASE_TREE
            and preparation["sourceBefore"] == preparation["sourceAfter"]
            and preparation["sourceObserverClosure"]["complete"] is True,
            "qualified-image-preparation-required")
    receipt = module.strict_json(captured["refresh/receipt.json"])
    require(receipt["candidate"] == identity["candidate"] and receipt["operation"] == "refresh"
            and receipt["status"] == "REFRESH_COMPLETE_NOT_ADOPTED"
            and receipt["image"] == preparation["image"]["Id"]
            and receipt["browserExecuted"] is False and receipt["refreshAdopted"] is False
            and receipt["productionAcceptance"] is False
            and receipt["naturalContainerExit"] is True and receipt["containerRemoved"] is True
            and receipt["sourceObserverClosure"]["complete"] is True,
            "original-refresh-final-gate")
    closures = receipt.get("physicalClosure")
    require(type(closures) is list and len(closures) == 2, "original-two-closures-required")
    for closure in closures:
        require(closure["containerAbsent"] is True and closure["cgroupAbsent"] is True
                and [row["role"] for row in closure["knownIdentities"]] == ["init", "node"]
                and all(row.get("absent") is True or row.get("identityReused") is True
                        for row in closure["knownIdentities"]), "original-physical-closure")
    observer = receipt["resourceEvidence"]
    require(observer["observerStarted"] is True and observer["observerJoined"] is True
            and observer["shutdownIncomplete"] is False
            and observer["observerAliveAtReturn"] is False, "original-resource-observer-closure")
    require(receipt["previewProvenance"]["qualification"] == "generation-evidence-only"
            and receipt["repeatVerification"]["independentRepeatMatched"] is True,
            "original-provenance-repeat-required")
    worker = module.strict_json(captured["refresh/worker-result.json"])
    require(worker["candidate"] == identity["candidate"] and worker["operation"] == "refresh"
            and worker["status"] == "REFRESH_PRODUCED_NOT_ADOPTED"
            and worker["otherProcesses"] == [] and worker["productionAcceptance"] is False,
            "original-worker-refresh-only")
    commands = worker["commands"]
    require(type(commands) is list and len(commands) == 2, "exact-two-producer-commands")
    builder = "extensions/qa/build-application-preview.mjs"
    for command, name, extra in zip(commands, ("renderer-generate", "renderer-verify"),
                                     ([], ["--verify-manifest"]), strict=True):
        require(command == {"name": name, "argv": ["/usr/local/bin/node", builder, *extra],
                            "cwd": "", "exit": 0, "signal": None, "errorCode": None},
                "original-producer-command-outcome")
        require(module.strict_json(captured["refresh/" + name + "-command.json"]) == command,
                "command-receipt-equality")
    generated = {name: captured["refresh/generated/" + name] for name in BUNDLE_LIMITS}
    verified = {name: captured["refresh/verified/" + name] for name in BUNDLE_LIMITS}
    for label, values in (("generation", generated), ("verified", verified)):
        require(worker[label] == {name: {"bytes": len(data), "sha256": pin(data)["sha256"]}
                                  for name, data in values.items()}, "complete-bundle-worker-pins")
    # Import unchanged definitions only after all admitted source pins were checked.
    original_controller = importlib.import_module("ci_ready_made_return")
    repeated = original_controller.verify_refresh(generated, verified)
    old = captured["refresh/committed-manifest.json"]
    require(old == captured["before-manifest"]
            and pin(old)["sha256"] == receipt["committedManifestSha256"],
            "committed-parent-manifest-custody")
    proposed = verified["application-preview-build.json"]
    require(pin(proposed)["sha256"] == receipt["proposedManifest"]["sha256"],
            "proposed-manifest-custody")
    expected_carrier, _ = original_controller.manifest_source_record(
        old, proposed, identity["candidate"], receipt["image"], receipt["manifestGitMode"])
    require(module.strict_json(captured["refresh/public-manifest-source.json"]) == expected_carrier,
            "original-complete-public-source-carrier")
    source = module.strict_json(captured["refresh/source-before.json"])["rows"]
    require(type(source) is list and 0 < len(source) <= 100000
            and all(row["path"] not in CONTROLS for row in source),
            "new-control-excluded-from-image")
    artifact = module.strict_json(generated["artifact.json"])
    require(artifact["toolchain"]["node"] == NODE_VERSION
            and artifact["toolchain"]["lockfileSha256"] == LOCK_SHA256
            and artifact["toolchain"]["buildScriptSha256"]
            == PINNED[builder]["sha256"]
            and all(row["path"] not in CONTROLS for row in artifact["source"]),
            "original-exact-source-toolchain")
    return {
        "qualified": True, "status": "GENERATION_ONLY_NOT_ADOPTED",
        "sourceBase": BASE, "strictRepeatMatched": repeated["independentRepeatMatched"],
        "candidate": identity["candidate"], "image": receipt["image"],
        "beforeManifest": pin(old), "afterManifest": pin(proposed),
        "publicSource": pin(captured["refresh/public-manifest-source.json"]),
        "bundleMembers": {stage: {name: pin(data) for name, data in values.items()}
                          for stage, values in (("generated", generated), ("verified", verified))},
        "physicalClosure": closures, "newControlsAbsentFromImageAndArtifact": True,
        "browserExecuted": False, "refreshAdopted": False, "productionAcceptance": False,
    }


def public_inventory(module, limits, total_limit):
    """Count and hash actual retained bytes, including incomplete copy writes."""
    rows = {}
    total = 0
    with os.scandir(PUBLIC) as entries:
        for entry in entries:
            require(len(rows) < PUBLIC_MEMBER_LIMIT and entry.name in limits,
                    "unexpected-public-member")
            data, physical = raw(module, PUBLIC, entry.name, limits[entry.name], owned=True)
            total += len(data)
            require(total <= total_limit, "actual-public-byte-bound")
            rows[entry.name] = {**pin(data), "physical": physical}
    return rows, total


def collect():
    identity = event()
    module = original()
    os.umask(0o077)
    owned_directory(STATE)
    mkdir(module, PUBLIC)
    entries = [
        ("preparation", STATE, "PREPARATION.json", 8 * MIB),
        ("before-manifest", STATE, "before-manifest.json", 8192),
        ("image-id", STATE, "image.id", 128),
        ("canonical-source-asset", ROOT / "work/quality-lab",
         "ready-made-source-assets.json", MIB),
    ]
    for stage in STAGES:
        entries.extend([
            ("preparation/" + stage + "-stdout.log", STATE, stage + "-stdout.log", 16 * MIB),
            ("preparation/" + stage + "-stderr.log", STATE, stage + "-stderr.log", 65536),
            ("preparation/" + stage + "-command.json", STATE, stage + "-command.json", MIB),
        ])
    entries.extend(("refresh/" + path, EVIDENCE, path, limit)
                   for path, limit in REFRESH_LIMITS.items())
    entries.extend(("refresh/" + stage + "/" + name, EVIDENCE, stage + "/" + name, limit)
                   for stage in ("generated", "verified") for name, limit in BUNDLE_LIMITS.items())
    require(len(entries) + 3 <= PUBLIC_MEMBER_LIMIT, "fixed-public-member-count")
    captured = {}
    rows = []
    errors = []
    total = 0
    planned = {}
    attempted = {}
    for ordinal, (label, root, relative, limit) in enumerate(entries):
        filename = f"{ordinal:02d}-" + label.replace("/", "__")
        filename += (Path(relative).suffix or ".bin") if "." not in filename else ""
        require(re.fullmatch(r"[a-zA-Z0-9_.-]{1,180}", filename) is not None,
                "flat-public-member-name")
        planned[filename] = {"sourceLabel": label, "limit": limit}
        try:
            data, physical = raw(module, root, relative, limit, owned=True)
            require(total + len(data) <= PUBLIC_PAYLOAD_LIMIT, "public-payload-bound")
            attempted[filename] = {"sourcePin": pin(data), "sourcePhysical": physical}
            observed = write(module, PUBLIC / filename, data)
            captured[label] = data
            total += len(data)
            rows.append({"path": filename, "sourceLabel": label, **observed,
                         "sourcePhysical": physical})
        except Exception as error:
            errors.append({"sourceLabel": label, "errorType": type(error).__name__})
    successful = {row["path"]: row for row in rows}
    actual, total = public_inventory(
        module, {name: row["limit"] for name, row in planned.items()}, PUBLIC_PAYLOAD_LIMIT)
    rows = []
    for name in sorted(actual):
        observed = actual[name]
        complete = successful.get(name)
        exact = complete is not None and all(
            observed[key] == complete[key] for key in ("bytes", "sha256", "gitBlob"))
        status = "COMPLETE_SOURCE_COPY" if exact else "INCOMPLETE_WRITE_OUTCOME_RETAINED"
        if not exact:
            errors.append({"sourceLabel": planned[name]["sourceLabel"],
                           "errorType": status})
        rows.append({"path": name, "sourceLabel": planned[name]["sourceLabel"],
                     **observed, "copyStatus": status, "attemptedSource": attempted.get(name)})
    for name in successful.keys() - actual.keys():
        errors.append({"sourceLabel": planned[name]["sourceLabel"],
                       "errorType": "COMPLETED_COPY_MISSING"})
    result = {
        "schema": "hosted-renderer-refresh-public-result-v1", **identity,
        "status": "FAIL", "qualified": False, "collectedBytes": total,
        "collectedMembers": len(rows), "collectionErrors": errors,
        "browserExecuted": False, "refreshAdopted": False, "productionAcceptance": False,
        "imageBuildDaemonResourceClosureClaimed": False,
    }
    snapshot = None
    executor = module.Executor()
    try:
        snapshot = module.GitSnapshot(ROOT, identity["candidate"], executor)
        result["sourceReadback"] = admit_source(module, snapshot, identity)
        require(not errors, "complete-fixed-public-custody-required")
        result["qualification"] = qualify(module, identity, captured)
        preparation = module.strict_json(captured["preparation"])
        require(result["sourceReadback"] == preparation["sourceBefore"],
                "final-source-physical-bookend")
        snapshot.git(["diff", "--quiet", "--no-ext-diff", "--no-textconv",
                      identity["candidate"]])
        result["qualified"] = True
        result["status"] = "GENERATION_ONLY_NOT_ADOPTED"
    except Exception as error:
        result["qualificationErrorType"] = type(error).__name__
        result["qualificationError"] = str(error)[:300]
    finally:
        if snapshot is not None:
            try:
                snapshot.close()
                result["collectorSourceObserverClosure"] = snapshot.batch_cleanup
                require(snapshot.batch_cleanup["complete"] is True, "collector-source-closure")
            except Exception as error:
                result["qualified"] = False
                result["status"] = "FAIL"
                result["collectorSourceObserverErrorType"] = type(error).__name__
        result["collectorCommands"] = executor.command_receipts
    index = {"schema": "hosted-renderer-refresh-public-index-v1", **identity,
             "rows": rows, "memberCount": len(rows), "bytes": total,
             "fixedAllowlistOnly": True, "workspaceOrBrowserArtifactRead": False,
             "actualRetainedMembersIndexed": True,
             "metadataMembersOutsideRows": ["INDEX.json", "INDEX.sha256", "RESULT.json"]}
    index_bytes = json_bytes(index)
    require(len(index_bytes) <= MIB, "public-index-bound")
    write(module, PUBLIC / "INDEX.json", index_bytes)
    write(module, PUBLIC / "INDEX.sha256", (pin(index_bytes)["sha256"] + "  INDEX.json\n").encode("ascii"))
    result["index"] = pin(index_bytes)
    result_bytes = json_bytes(result)
    require(len(result_bytes) <= 8 * MIB, "public-result-bound")
    require(total + len(index_bytes) + len(result_bytes) + 79 <= PUBLIC_TOTAL,
            "complete-public-artifact-bound")
    write(module, PUBLIC / "RESULT.json", result_bytes)
    expected = {row["path"]: {key: row[key] for key in ("bytes", "sha256", "gitBlob")}
                for row in rows}
    expected.update({
        "INDEX.json": pin(index_bytes),
        "INDEX.sha256": pin((pin(index_bytes)["sha256"] + "  INDEX.json\n").encode("ascii")),
        "RESULT.json": pin(result_bytes),
    })
    final, _ = public_inventory(
        module, {name: value["bytes"] for name, value in expected.items()}, PUBLIC_TOTAL)
    require(set(final) == set(expected) and all(
        all(final[name][key] == value[key] for key in ("bytes", "sha256", "gitBlob"))
        for name, value in expected.items()), "final-public-index-or-byte-mismatch")
    print(json.dumps({key: result[key] for key in
                      ("schema", "candidate", "base", "status", "qualified", "collectedBytes",
                       "collectedMembers", "browserExecuted", "refreshAdopted", "productionAcceptance")}))
    # Preserve a complete failure artifact. The final independent gate fails it.
    return 0


def gate():
    identity = event()
    module = original()
    owned_directory(STATE)
    owned_directory(PUBLIC)
    encoded, _ = raw(module, PUBLIC, "RESULT.json", 8 * MIB, owned=True)
    result = module.strict_json(encoded)
    require(result["candidate"] == identity["candidate"]
            and result["base"] == BASE and result["qualified"] is True
            and result["status"] == "GENERATION_ONLY_NOT_ADOPTED"
            and result["browserExecuted"] is False and result["refreshAdopted"] is False
            and result["productionAcceptance"] is False, "generation-only-final-gate")
    print(json.dumps({"status": result["status"], "candidate": identity["candidate"],
                      "sourceBase": BASE, "manifestAdopted": False, "browserExecuted": False}))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("prepare", "collect", "gate"))
    phase = parser.parse_args().phase
    return {"prepare": prepare, "collect": collect, "gate": gate}[phase]()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(json.dumps({"schema": "hosted-renderer-refresh-adapter-stop-v1",
                          "status": "FAIL", "errorType": type(error).__name__}))
        raise SystemExit(1)
