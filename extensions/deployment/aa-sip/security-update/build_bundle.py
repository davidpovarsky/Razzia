#!/usr/bin/python3
"""Build a small deterministic, credential-free update bundle from pinned Git objects."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import prepare

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
GIT = ["git", "-c", "safe.directory=" + str(ROOT)]
PAYLOAD = {
    "gateway": "extensions/src/telephony/aa-sip-gateway/tadazz-aa-fastagi.py",
    "firewall": "extensions/deployment/aa-sip/firewall",
}
CLASSIC = "extensions/src/telephony/aa-sip-gateway/tadazz-aa-sip.agi"
TOOLS = ("prepare.py", "operator-functions.bash", "OPERATIONS.md", "test_prepare.py", "test_drain.py", "gateway-ready.py", "test_gateway_ready.py", "readiness-20261204.json")


def git_file(revision, path):
    return subprocess.check_output([*GIT, "show", revision + ":" + path], cwd=ROOT)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    destination = args.output_dir
    archive = destination.with_suffix(".tar.gz")
    if destination.exists() or archive.exists():
        parser.error("Use new bundle and archive paths")
    relative = [str((HERE / name).relative_to(ROOT)) for name in TOOLS]
    subprocess.run([*GIT, "ls-files", "--error-unmatch", "--", *relative],
                   cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    subprocess.run([*GIT, "diff", "--quiet", "HEAD", "--", *relative], cwd=ROOT, check=True)
    packaging = subprocess.check_output([*GIT, "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    files = {}
    manifest = {"schema": 1, "sourceCommit": prepare.SOURCE, "baselineCommit": prepare.BASE,
                "packagingCommit": packaging, "payload": {}, "credentialsIncluded": False,
                "activationPerformed": False}
    for name, path in PAYLOAD.items():
        content = git_file(prepare.SOURCE, path)
        files["payload/" + name] = content
        manifest["payload"][name] = {
            "sourcePath": path, "target": prepare.TARGETS[name],
            "sha256": prepare.digest(content),
            "beforeSha256": prepare.digest(git_file(prepare.BASE, path)),
        }
    classic = git_file(prepare.SOURCE, CLASSIC)
    if classic != git_file(prepare.BASE, CLASSIC):
        raise ValueError("Classic AGI dependency changed unexpectedly")
    manifest["classicSha256"] = prepare.digest(classic)
    for name in TOOLS:
        files[name] = (HERE / name).read_bytes()
    for stem in ("security-20261203", "security-fastagi-auth-20261203"):
        for suffix in (".md", ".evidence.json"):
            name = stem + suffix
            files["evidence/" + name] = git_file(prepare.SOURCE, "extensions/deployment/aa-sip/" + name)
    for name in ("firewall-tests.log", "firewall-tests-verified.log", "render-config-tests.log",
                 "fastagi-auth-tests.log", "preparation-tests.log", "drain-helper-tests.log", "readiness-helper-tests.log"):
        files["evidence/" + name] = (ROOT / "security-sip-evidence" / name).read_bytes()
    files["manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    files["SHA256SUMS"] = "".join(prepare.digest(data) + "  " + name + "\n"
                                  for name, data in sorted(files.items())).encode()
    destination.mkdir(mode=0o755)
    for name, data in sorted(files.items()):
        path = destination / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    with archive.open("xb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", filename="", mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w") as output:
            for name, data in sorted(files.items()):
                entry = tarfile.TarInfo(destination.name + "/" + name)
                entry.size = len(data)
                entry.mode = 0o644
                entry.mtime = 0
                output.addfile(entry, io.BytesIO(data))
    print(json.dumps({"archive": str(archive), "sha256": prepare.digest(archive.read_bytes()),
                      "bytes": archive.stat().st_size, "files": len(files),
                      "sourceCommit": prepare.SOURCE, "packagingCommit": packaging}))


if __name__ == "__main__":
    main()
