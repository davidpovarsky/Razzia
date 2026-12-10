"""Verify a changed native runtime against a pinned production snapshot.

This module only reads artifacts. It does not authorize or execute a release.
The caller still needs independent acceptance, fresh production admission,
coordinated release ownership, backup and rollback through the existing route.
"""

import argparse
import hashlib
import json
import re
import stat
from pathlib import Path


class RetentionError(ValueError):
    """The candidate does not preserve the bound runtime contract."""


def require(condition, message):
    if not condition:
        raise RetentionError(message)


def digest(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate JSON key: " + key)
        result[key] = value
    return result


def decode(data):
    return json.loads(data, object_pairs_hook=unique_object)


def pinned_json(path, expected):
    require(digest(expected), "Invalid input digest")
    require(stat.S_ISREG(path.lstat().st_mode), "Input must be a regular file")
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == expected, "Pinned input changed")
    value = decode(data)
    require(isinstance(value, dict), "Input must be a JSON object")
    return value


def entries(items, label, *, allow_empty=False, max_bytes=None):
    require(isinstance(items, list) and (allow_empty or bool(items)), label + " entries missing")
    result = {}
    for item in items:
        require(isinstance(item, dict) and set(item) == {"name", "sha256", "bytes"}, label + " entry schema")
        require(item["name"] in ("renderer.mjs", "renderer.css"), label + " entry name")
        require(digest(item["sha256"]), label + " entry digest")
        require(type(item["bytes"]) is int and item["bytes"] > 0, label + " entry size")
        require(max_bytes is None or item["bytes"] <= max_bytes, label + " entry exceeds backend size limit")
        identity = (item["name"], item["sha256"])
        require(identity not in result, label + " duplicate entry")
        result[identity] = item["bytes"]
    return result


def retained_registry(value, label):
    """Match application-preview-runtime.ts retainedRegistrySchema exactly."""
    require(isinstance(value, dict) and set(value) == {"version", "files"}, label + " registry schema")
    require(type(value["version"]) is int and value["version"] == 1, label + " registry version")
    require(isinstance(value["files"], list) and len(value["files"]) <= 64, label + " registry entry limit")
    return entries(value["files"], label, allow_empty=True, max_bytes=10_000_000)


def current_entries(items):
    normalized = entries(items, "Previous current")
    require(len(items) == 2 and {item["name"] for item in items} == {"renderer.mjs", "renderer.css"}, "Previous current pair incomplete")
    return normalized


def validate_transition(manifest, baseline):
    """Bind the registry transition to the observed base and changed files."""
    require(baseline["identityBefore"] == baseline["identityAfter"], "Baseline changed during observation")
    identity = baseline["identityBefore"].split("|")
    require(len(identity) == 4, "Unsupported baseline identity")
    require(json.loads(identity[0]) == manifest["baseContainer"], "Base container differs")
    require(json.loads(identity[1]) == manifest["baseImage"], "Base image differs")
    require(identity[2] == manifest["baseRevision"], "Base revision differs")
    require(baseline["inventorySha256"] == manifest["baseWebInventorySha256"], "Base inventory differs")
    require(manifest["retainOldAssets"] is True and manifest["removePaths"] == [], "Static preservation contract changed")

    expected = manifest["retainedRuntime"]
    require(type(expected["version"]) is int and expected["version"] == 1 and expected["priorRegistryPresent"] is True, "Unsupported retained registry")
    raw_prior = baseline["retainedRegistryBytes"].encode("utf-8")
    require(len(raw_prior) <= 32768, "Prior registry exceeds runtime limit")
    require(hashlib.sha256(raw_prior).hexdigest() == baseline["retainedRegistrySha256"] == expected["priorRegistrySha256"], "Prior registry binding differs")
    prior_registry = decode(raw_prior)
    prior = retained_registry(prior_registry, "Prior bytes")
    retained_registry(baseline["retainedRegistry"], "Observed prior")
    require(prior_registry == baseline["retainedRegistry"], "Prior registry bytes differ from observed object")
    require(retained_registry({"version": 1, "files": expected["priorFiles"]}, "Declared prior") == prior, "Prior entries changed")
    previous = current_entries(baseline["currentRuntime"])
    require(current_entries(expected["previousCurrentFiles"]) == previous, "Previous current binding differs")

    changed = {}
    for item in manifest["changed"]:
        require(item["path"] not in changed, "Duplicate changed path")
        changed[item["path"]] = item
    critical = manifest["criticalHashes"]
    new_current = []
    required = dict(prior)
    fields = (
        ("renderer.mjs", "rendererMjs", "currentRendererUnchanged", "nativeRendererByteParityWithBase"),
        ("renderer.css", "rendererCss", "currentCssUnchanged", "nativeCssByteParityWithBase"),
    )
    for name, critical_key, runtime_flag, manifest_flag in fields:
        new_hash = critical[critical_key]
        require(digest(new_hash), "Invalid current runtime digest")
        old = next(item for item in baseline["currentRuntime"] if item["name"] == name)
        unchanged = new_hash == old["sha256"]
        require(expected[runtime_flag] is unchanged and manifest[manifest_flag] is unchanged, "Runtime parity declaration differs")
        item = changed.get("tadazz-application-runtime/" + name)
        if item is None:
            require(unchanged, "Changed runtime file missing from overlay")
            size = old["bytes"]
        else:
            require(item["sha256"] == new_hash, "Current runtime overlay digest differs")
            size = item["bytes"]
            require(type(size) is int and size > 0, "Invalid current runtime size")
            require(not unchanged or size == old["bytes"], "Unchanged runtime size differs")
        new_current.append({"name": name, "sha256": new_hash, "bytes": size})
        if not unchanged:
            key = (name, old["sha256"])
            require(key not in required or required[key] == old["bytes"], "Previous runtime size conflicts")
            required[key] = old["bytes"]
    retained = retained_registry({"version": 1, "files": expected["files"]}, "Candidate retained")
    require(retained == required, "Retained registry must preserve exactly prior entries and replaced current files")
    require(digest(expected["registrySha256"]), "Invalid candidate registry digest")
    return new_current


def verify_directory(path):
    mode = path.lstat().st_mode
    require(stat.S_ISDIR(mode) and stat.S_IMODE(mode) == 0o755, "Runtime directory mode/type differs: " + str(path))


def verify_file(path, expected_hash, expected_size=None):
    mode = path.lstat().st_mode
    require(stat.S_ISREG(mode) and stat.S_IMODE(mode) == 0o644, "Runtime file mode/type differs: " + str(path))
    data = path.read_bytes()
    require(expected_size is None or len(data) == expected_size, "Runtime file size differs: " + str(path))
    require(hashlib.sha256(data).hexdigest() == expected_hash, "Runtime file bytes differ: " + str(path))
    return data


def verify_runtime_tree(manifest, baseline, runtime_root):
    """Check an already materialized runtime tree without modifying it."""
    new_current = validate_transition(manifest, baseline)
    expected = manifest["retainedRuntime"]
    verify_directory(runtime_root)
    verify_directory(runtime_root / "retained")
    raw = verify_file(runtime_root / "retained" / "manifest.json", expected["registrySha256"])
    require(len(raw) <= 32768, "Candidate registry exceeds runtime limit")
    registry = decode(raw)
    retained_registry(registry, "Candidate bytes")
    require(registry == {"version": 1, "files": expected["files"]}, "Candidate registry entries differ")
    public_paths = {}
    for item in new_current:
        verify_file(runtime_root / item["name"], item["sha256"], item["bytes"])
        public_paths["/api/extensions/preview/public-runtime/" + item["sha256"] + "/" + item["name"]] = item["sha256"]
    for item in expected["files"]:
        directory = runtime_root / "retained" / item["sha256"]
        verify_directory(directory)
        verify_file(directory / item["name"], item["sha256"], item["bytes"])
        public_paths["/api/extensions/preview/public-runtime/" + item["sha256"] + "/" + item["name"]] = item["sha256"]
    return {
        "scope": "runtime-transition-artifact-only",
        "revision": manifest["revision"],
        "baseRevision": manifest["baseRevision"],
        "artifactVerified": True,
        "currentFiles": len(new_current),
        "retainedFiles": len(expected["files"]),
        "publicRuntimeExpectations": public_paths,
        "releaseReady": False,
        "productionWrites": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--manifest-sha256", required=True)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--baseline-sha256", required=True)
    parser.add_argument("--runtime-root", type=Path, required=True)
    args = parser.parse_args()
    manifest = pinned_json(args.manifest, args.manifest_sha256)
    baseline = pinned_json(args.baseline, args.baseline_sha256)
    require(manifest["baselineSnapshotSha256"] == args.baseline_sha256, "Manifest snapshot pin differs")
    print(json.dumps(verify_runtime_tree(manifest, baseline, args.runtime_root), sort_keys=True))


if __name__ == "__main__":
    main()
