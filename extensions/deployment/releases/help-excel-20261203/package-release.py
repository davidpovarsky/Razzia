"""Prepare an exact Tadazz help/Excel overlay. Never connects to or changes production."""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parent
sys.dont_write_bytecode = True


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def load_operator():
    sys.path.insert(0, str(ROOT))
    spec = importlib.util.spec_from_file_location("help_excel_operator", ROOT / "deploy-integrated.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def verify_inputs(items, source_root, label):
    need(isinstance(items, list) and bool(items), label + " source receipt missing")
    for item in items:
        name = item.get("path")
        need(isinstance(name, str) and name and not Path(name).is_absolute() and "\0" not in name,
             label + " source path invalid")
        # Host receipts retain realpaths for shared dependency symlinks, so ../
        # can legitimately identify the established dependency checkout.
        source = (source_root / name).resolve(strict=True)
        need(source.is_file() and source.stat().st_size == item.get("bytes") and
             digest(source) == item.get("sha256"), label + " source changed: " + name)


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--site-dir", type=Path, required=True)
    parser.add_argument("--socket-dir", type=Path, required=True)
    parser.add_argument("--widget-dir", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--output-dir", type=Path, default=ROOT)
    parser.add_argument("--pin-file", type=Path, default=ROOT / "PRODUCTION_PIN.json")
    parser.add_argument("--verify-only", action="store_true")
    return parser.parse_args()


def main():
    args = parse_args()
    operator = load_operator()
    os.umask(0o077)
    source_root = args.source_root.resolve(strict=True)
    site = args.site_dir.resolve(strict=True)
    socket = args.socket_dir.resolve(strict=True)
    widget = args.widget_dir.resolve(strict=True)
    need(re.fullmatch("[a-f0-9]{40}", args.revision), "Revision must be a complete Git SHA")
    git = ["git", "-c", "safe.directory=" + str(source_root), "-C", str(source_root)]
    head = subprocess.check_output(git + ["rev-parse", "HEAD"], text=True).strip()
    need(head == args.revision, "Source HEAD differs from the release revision")
    dirty = subprocess.check_output(git + ["status", "--porcelain", "--untracked-files=no"], text=True)
    need(not dirty.strip(), "Tracked source changed after the frozen release commit")
    pin = json.loads(args.pin_file.read_bytes())
    base_container = pin["liveContainer"]
    base_image = pin["liveImage"]
    need(re.fullmatch("[a-f0-9]{64}", base_container), "Invalid inspected container pin")
    need(re.fullmatch("sha256:[a-f0-9]{64}", base_image), "Invalid inspected image pin")

    selected = {}

    def add(name, path):
        need(operator.file_allowed(name) and name not in selected, "Rejected or duplicate artifact: " + name)
        need(path.is_file() and not path.is_symlink() and path.stat().st_size > 0,
             "Missing, empty or symlink artifact: " + name)
        selected[name] = path

    add("web/index.html", site / "index.html")
    asset_root = site / "assets"
    need(asset_root.is_dir(), "Built site assets directory missing")
    for path in sorted(asset_root.rglob("*")):
        if path.is_file():
            add("web/" + path.relative_to(site).as_posix(), path)
    for name in ["renderer.mjs", "renderer.css"]:
        add("web/tadazz-application-runtime/" + name, site / "tadazz-application-runtime" / name)
    add(operator.EXAMPLE_ASSET["path"], site / PurePosixPath(operator.EXAMPLE_ASSET["path"]).relative_to("web"))
    for name in ["index.cjs", "artifact.json"]:
        add("socket/" + name, socket / name)
    for name in ["full-show.html", "full-show.js", "full-show.css",
                 "full-show-artifact.json", "full-show-entry-inputs.json"]:
        add("mcp/" + name, widget / name)
    need(operator.REQUIRED <= set(selected), "Required artifact is missing")

    host = json.loads((socket / "artifact.json").read_bytes())
    widget_receipt = json.loads((widget / "full-show-artifact.json").read_bytes())
    need(host.get("format") == "tadazz-native-host-artifact" and host.get("version") == 1,
         "Unexpected native host receipt")
    need(host.get("sha256") == digest(socket / "index.cjs") and
         host.get("bytes") == (socket / "index.cjs").stat().st_size, "Native host bytes differ")
    need(host.get("fullShowManifestSha256") == digest(widget / "full-show-artifact.json"),
         "Native host was built against a different full-show widget")
    need(widget_receipt.get("resourceUri") == "ui://tadazz/full-show/v3.html" and
         widget_receipt.get("origin") == "https://tadazz.com" and
         widget_receipt.get("sha256") == digest(widget / "full-show.html"),
         "Full-show admission or HTML bytes differ")
    verify_inputs(widget_receipt.get("physicalSources"), source_root, "Widget")
    verify_inputs(host.get("files"), source_root, "Native host")
    files = [{"path": name, "bytes": path.stat().st_size, "sha256": digest(path)}
             for name, path in sorted(selected.items())]
    expected = {item["path"]: item for item in files}
    operator.verify_example_asset(expected[operator.EXAMPLE_ASSET["path"]])
    preview = {"available": True, "files": [
        {"name": name, "bytes": expected["web/tadazz-application-runtime/" + name]["bytes"],
         "sha256": expected["web/tadazz-application-runtime/" + name]["sha256"]}
        for name in ["renderer.mjs", "renderer.css"]
    ]}
    summary = {"revision": args.revision, "baseContainer": base_container, "baseImage": base_image,
               "files": len(files), "uncompressedBytes": sum(item["bytes"] for item in files),
               "widgetSourceFiles": len(widget_receipt["physicalSources"]),
               "hostSourceFiles": len(host["files"]), "productionChanged": False}
    if args.verify_only:
        print(json.dumps({**summary, "verifiedOnly": True}))
        return

    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    archive = output / "integrated-release.tgz"
    manifest_path = output / "release.json"
    need(not archive.exists() and not manifest_path.exists(), "Release artifacts already exist; never overwrite")
    try:
        with archive.open("xb") as raw:
            with gzip.GzipFile(fileobj=raw, filename="", mode="wb", mtime=0) as compressed:
                with tarfile.open(fileobj=compressed, mode="w") as tar:
                    for item in files:
                        info = tarfile.TarInfo(item["path"])
                        info.size = item["bytes"]
                        info.mode = 0o644 if item["path"].startswith("web/") else 0o600
                        info.mtime = 0
                        with selected[item["path"]].open("rb") as stream:
                            tar.addfile(info, stream)
        with tarfile.open(archive, "r:gz") as tar:
            members = tar.getmembers()
            need({item.name for item in members} == set(expected) and len(members) == len(files),
                 "Archive membership differs")
            for member in members:
                need(member.isfile() and member.size == expected[member.name]["bytes"],
                     "Archive file metadata differs")
                checksum = hashlib.sha256()
                with tar.extractfile(member) as stream:
                    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                        checksum.update(chunk)
                need(checksum.hexdigest() == expected[member.name]["sha256"],
                     "Artifact changed while packaging: " + member.name)
    except Exception:
        if archive.exists():
            archive.unlink()
        raise
    release = {
        "format": "tadazz-integrated-release-v1", "revision": args.revision,
        "baseContainer": base_container, "baseImage": base_image,
        "bundle": {"name": archive.name, "bytes": archive.stat().st_size, "sha256": digest(archive)},
        "files": files, "applicationPreviewManifest": preview,
        "operatorSha256": {name: digest(ROOT / name) for name in ["deploy-integrated.py", "deploy_base.py"]},
        "sourceInputsVerified": {"widget": len(widget_receipt["physicalSources"]), "host": len(host["files"])},
    }
    with manifest_path.open("x") as stream:
        stream.write(json.dumps(release, indent=2) + "\n")
    print(json.dumps({**summary, "archive": str(archive), "bundle": release["bundle"],
                      "manifest": str(manifest_path), "manifestSha256": digest(manifest_path),
                      "stagingPerformed": False, "deploymentPerformed": False}))


if __name__ == "__main__":
    main()
