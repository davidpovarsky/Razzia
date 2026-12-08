"""Explicit, content-pinned SDK caches for canonical Linux qualification.

The historical mode remains unchanged when no cache arguments are supplied.
Fresh cache inputs are all-or-none and never fall back to a historical cache.
"""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess

INPUT_PATHS = (
    "extensions/src/mcp-app/package.json",
    "extensions/src/mcp-app/pnpm-lock.yaml",
)
DIGEST = r"[a-f0-9]{64}"
CACHE_PATH = r"/home/ubuntu/tadazz-qa-sdk-[a-z0-9][a-z0-9-]{0,95}/cache"


def add_cache_arguments(parser):
    parser.add_argument("--sdk-cache-manifest", type=pathlib.Path)
    parser.add_argument("--sdk-cache-sha256")
    parser.add_argument("--sdk-cache-path")
    parser.add_argument("--qa-container")
    parser.add_argument("--qa-evidence-root")


def split_cache_arguments(argv, *, base_image=False):
    parser = argparse.ArgumentParser(add_help=False)
    add_cache_arguments(parser)
    if base_image:
        parser.add_argument("--base-image")
    return parser.parse_known_args(argv)



def cache_forward_arguments(args):
    if args.sdk_cache_manifest is None:
        return []
    return ["--sdk-cache-manifest", str(args.sdk_cache_manifest),
            "--sdk-cache-sha256", args.sdk_cache_sha256,
            "--sdk-cache-path", args.sdk_cache_path] + (
                ["--qa-container", args.qa_container, "--qa-evidence-root", args.qa_evidence_root]
                if args.qa_container is not None else [])


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate cache manifest key")
        result[key] = value
    return result


def cache_identity(config):
    if config is None:
        return None
    manifest = config["manifest"]
    return {
        "format": manifest["format"],
        "environmentKind": manifest["environmentKind"],
        "manifestSha256": config["manifestSha256"],
        "cachePath": config["path"],
        "qaContainer": config["qaContainer"],
        "evidenceRoot": config["evidenceRoot"],
        "qaImage": manifest["qaImage"],
        "treeSha256": manifest["treeSha256"],
        "entryCount": manifest["entryCount"],
        "fileBytes": manifest["fileBytes"],
        "sdkVersions": manifest["sdkVersions"],
        "inputHashes": manifest["inputHashes"],
        "dependencySourceSha": manifest["sourceSha"],
        "nodeVersion": manifest["nodeVersion"],
        "pnpmVersion": manifest["pnpmVersion"],
    }


def load_cache_config(args, root, source_sha):
    values = (args.sdk_cache_manifest, args.sdk_cache_sha256, args.sdk_cache_path)
    qa_container = getattr(args, "qa_container", None)
    evidence_root = getattr(args, "qa_evidence_root", None)
    if all(value is None for value in values):
        if qa_container is not None or evidence_root is not None:
            raise ValueError("Explicit QA routing requires explicit SDK cache inputs")
        return None
    if any(value is None for value in values):
        raise ValueError("Explicit SDK cache requires manifest, SHA256 and path together")
    if not re.fullmatch(DIGEST, args.sdk_cache_sha256):
        raise ValueError("SDK cache manifest SHA256 must be exact lower-case hexadecimal")
    if not re.fullmatch(CACHE_PATH, args.sdk_cache_path):
        raise ValueError("SDK cache must be a dedicated absolute task cache path")
    if (qa_container is None) != (evidence_root is None):
        raise ValueError("QA container and evidence root must be supplied together")
    if qa_container is not None:
        if not re.fullmatch(r"tadazz-qa-source-[a-z0-9][a-z0-9-]{0,95}", qa_container):
            raise ValueError("QA container must use a dedicated source-cache name")
        if evidence_root != "/home/ubuntu/" + qa_container + "/evidence":
            raise ValueError("QA evidence must be the matching new dedicated root")
    else:
        qa_container = "tadazz-phase2-20261116"
        evidence_root = "/home/ubuntu/tadazz-phase2-20261116/evidence"
    path = args.sdk_cache_manifest
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 16 * 1024**2:
        raise ValueError("SDK cache manifest must be a bounded plain file")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != args.sdk_cache_sha256:
        raise ValueError("SDK cache manifest bytes differ from supplied pin")
    manifest = json.loads(raw, object_pairs_hook=_unique_object)
    assert manifest["format"] == "tadazz-sdk-cache-v1"
    assert manifest["environmentKind"] == "fresh-frozen-lock"
    assert manifest["platform"] == "linux" and manifest["architecture"] == "arm64"
    assert re.fullmatch(r"sha256:" + DIGEST, manifest["qaImage"])
    assert re.fullmatch(r"[a-f0-9]{40}", manifest["sourceSha"])
    assert manifest["frozenLockfile"] is True
    assert manifest["lifecycleScriptsExecuted"] is False and manifest["pnpmHooksExecuted"] is False
    assert manifest["sdkVersions"] == {"server": "2.4.0", "client": "2.4.0", "core": "2.4.0"}
    assert re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", manifest["nodeVersion"])
    assert re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", manifest["pnpmVersion"])
    entries = manifest["entries"]
    assert isinstance(entries, dict) and 0 < len(entries) <= 40000
    assert type(manifest["entryCount"]) is int and manifest["entryCount"] == len(entries)
    assert type(manifest["fileBytes"]) is int and 0 < manifest["fileBytes"] <= 512 * 1024**2
    links = 0
    for relative, value in entries.items():
        name = pathlib.PurePosixPath(relative)
        assert relative and str(name) == relative and not name.is_absolute()
        assert ".." not in name.parts and "\\" not in relative and "\0" not in relative
        assert isinstance(value, str)
        if value.startswith("link:"):
            target = value[5:]
            assert target and not pathlib.PurePosixPath(target).is_absolute()
            assert "\\" not in target and "\0" not in target
            parts = list(name.parent.parts)
            for part in pathlib.PurePosixPath(target).parts:
                if part == "..":
                    assert parts, "SDK link escapes cache"
                    parts.pop()
                elif part != ".":
                    parts.append(part)
            links += 1
        else:
            assert re.fullmatch(DIGEST, value)
    assert type(manifest["symlinkCount"]) is int and manifest["symlinkCount"] == links
    assert hashlib.sha256(json.dumps(entries, sort_keys=True).encode()).hexdigest() == manifest["treeSha256"]
    assert set(manifest["inputHashes"]) == set(INPUT_PATHS)
    assert re.fullmatch(r"[a-f0-9]{40}", source_sha)
    for relative in INPUT_PATHS:
        raw = subprocess.check_output(["git", "show", source_sha + ":" + relative], cwd=root, timeout=30)
        expected = manifest["inputHashes"][relative]
        assert re.fullmatch(DIGEST, expected) and hashlib.sha256(raw).hexdigest() == expected, "SDK lock/manifest differs from qualified source"
        assert entries[pathlib.PurePosixPath(relative).name] == expected
    helper_bytes = subprocess.check_output(
        ["git", "show", source_sha + ":extensions/qa/_sdk_cache.py"], cwd=root, timeout=30)
    assert pathlib.Path(__file__).read_bytes() == helper_bytes, "SDK cache controller differs from qualified source"
    return {"path": args.sdk_cache_path, "manifestSha256": args.sdk_cache_sha256,
            "qaContainer": qa_container, "evidenceRoot": evidence_root, "manifest": manifest}


def check_source_cache(config, source_packet):
    if config is None:
        assert "sdkCache" not in source_packet, "Source uses an explicit cache; supply its exact inputs"
    else:
        assert source_packet.get("sdkCache") == cache_identity(config), "Source and SDK cache provenance differ"


def check_cache_receipt(config, receipt):
    if config is not None:
        assert receipt.get("sdkCache") == cache_identity(config), "Receipt is not bound to requested SDK cache"
        assert receipt.get("sdkCacheHashesVerifiedBeforeAfter") is True, "SDK cache changed during qualification"


REMOTE_CACHE = r'''
import os,stat
def _sdk_identity(config):
    manifest=config["manifest"]
    return {"format":manifest["format"],"environmentKind":manifest["environmentKind"],"manifestSha256":config["manifestSha256"],"cachePath":config["path"],"qaContainer":config["qaContainer"],"evidenceRoot":config["evidenceRoot"],"qaImage":manifest["qaImage"],"treeSha256":manifest["treeSha256"],"entryCount":manifest["entryCount"],"fileBytes":manifest["fileBytes"],"sdkVersions":manifest["sdkVersions"],"inputHashes":manifest["inputHashes"],"dependencySourceSha":manifest["sourceSha"],"nodeVersion":manifest["nodeVersion"],"pnpmVersion":manifest["pnpmVersion"]}
def _verify_sdk_cache(config):
    manifest=config["manifest"]
    image=json.loads(subprocess.check_output(["docker","image","inspect",manifest["qaImage"]],timeout=20))[0]
    assert image["Id"]==manifest["qaImage"] and image["Os"]=="linux" and image["Architecture"]=="arm64", "SDK QA image differs"
    root=pathlib.Path(config["path"])
    assert root.is_dir() and not root.is_symlink() and root.resolve()==root, "SDK cache root is not a real directory"
    entries={};file_bytes=0;links=0
    for here,dirs,files in os.walk(root,followlinks=False):
        for name in sorted(dirs+files):
            path=pathlib.Path(here)/name;relative=path.relative_to(root).as_posix();before=path.lstat()
            if stat.S_ISLNK(before.st_mode):
                target=os.readlink(path)
                assert not pathlib.PurePosixPath(target).is_absolute() and path.resolve(strict=True).is_relative_to(root), "SDK link escapes cache"
                entries[relative]="link:"+target;links+=1
            elif stat.S_ISREG(before.st_mode):
                assert before.st_nlink==1, "SDK cache contains shared hardlink"
                assert before.st_size<=128*1024**2 and file_bytes+before.st_size<=512*1024**2, "SDK file exceeds bounds"
                raw=path.read_bytes();after=path.stat()
                assert (before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns), "SDK file changed while hashing"
                entries[relative]=hashlib.sha256(raw).hexdigest();file_bytes+=len(raw)
            else:
                assert stat.S_ISDIR(before.st_mode), "SDK cache contains special entry"
            assert len(entries)<=40000 and file_bytes<=512*1024**2, "SDK cache exceeds bounds"
    assert entries==manifest["entries"] and len(entries)==manifest["entryCount"], "SDK cache files or links changed"
    assert file_bytes==manifest["fileBytes"] and links==manifest["symlinkCount"]
    assert hashlib.sha256(json.dumps(entries,sort_keys=True).encode()).hexdigest()==manifest["treeSha256"]
    versions={}
    for name in ("server","client","core"):
        path=root/"node_modules/@modelcontextprotocol"/name/"package.json"
        assert path.resolve(strict=True).is_relative_to(root)
        versions[name]=json.loads(path.read_text())["version"]
    assert versions==manifest["sdkVersions"]=={"server":"2.4.0","client":"2.4.0","core":"2.4.0"}
    return _sdk_identity(config)
_SDK_CACHE_BEFORE=_verify_sdk_cache(c["sdkCache"]) if c.get("sdkCache") else None
def sdk_cache_container(facts):
    if c.get("sdkCache"):
        assert facts["Name"]=="/"+c["sdkCache"]["qaContainer"], "QA container identity differs"
        assert facts["Image"]==c["sdkCache"]["manifest"]["qaImage"], "QA container image differs from SDK environment"
        evidence=pathlib.Path(c["sdkCache"]["evidenceRoot"])
        assert evidence.is_dir() and not evidence.is_symlink() and evidence.resolve()==evidence, "QA evidence root is not a real private directory"
        mounts=[m for m in facts["Mounts"] if m["Destination"]=="/evidence"]
        assert len(mounts)==1 and mounts[0]["Type"]=="bind" and mounts[0]["Source"]==str(evidence) and mounts[0]["RW"], "QA evidence mount differs"
        matches=[m for m in facts["Mounts"] if m["Destination"]=="/tmp/phase3-999ed90c/deps"]
        assert len(matches)==1 and matches[0]["Type"]=="bind" and matches[0]["Source"]==c["sdkCache"]["path"] and not matches[0]["RW"], "QA SDK mount differs from explicit read-only cache"
def sdk_cache_receipt(receipt):
    if _SDK_CACHE_BEFORE is not None:
        assert _verify_sdk_cache(c["sdkCache"])==_SDK_CACHE_BEFORE, "SDK provenance changed during qualification"
        receipt["sdkCache"]=_SDK_CACHE_BEFORE
        receipt.setdefault("sdkCacheHashesVerifiedBeforeAfter",True)
    return receipt
'''


def render_cache_remote(code, config):
    markers = [marker for marker in ("c=CONFIG", "c = CONFIG") if marker in code]
    assert len(markers) == 1 and code.count(markers[0]) == 1
    return code.replace(markers[0], "c=" + repr(config) + "\n" + REMOTE_CACHE)

def preflight_cache(config):
    """Check the explicit cache and its isolated host before creating evidence."""
    if config is None:
        return
    code = """import hashlib,json,pathlib,subprocess
c=CONFIG
facts=json.loads(subprocess.check_output(["docker","inspect",c["sdkCache"]["qaContainer"]],timeout=20))[0]
sdk_cache_container(facts)
assert facts["State"]["Running"] and facts["HostConfig"]["NetworkMode"]=="none"
assert not facts["HostConfig"].get("PortBindings")
assert facts["HostConfig"]["Memory"]>0
assert facts["HostConfig"].get("NanoCpus",0)>0 or facts["HostConfig"].get("CpuQuota",0)>0
print(json.dumps(_SDK_CACHE_BEFORE))
"""
    ssh = ["ssh", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
           "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "tadazz-prod"]
    result = subprocess.run(
        [*ssh, "sudo -n python3 -"], input=render_cache_remote(code, {"sdkCache": config}),
        capture_output=True, text=True, encoding="utf8", timeout=90)
    if result.returncode:
        raise RuntimeError("SDK cache preflight failed before evidence writes: " + result.stderr[-2000:])
    assert json.loads(result.stdout) == cache_identity(config), "SDK preflight receipt differs"
