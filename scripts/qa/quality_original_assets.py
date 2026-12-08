"""Verify the original background omitted by a sparse checkout before a build.

This is a one-asset preflight, not a complete platform artwork inventory or a
visual/production acceptance gate. The expected bytes come from the tracked
canonical PNG, not from a generated replacement or a successful Vite build.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CANONICAL_ASSETS = ({
    "path": "extensions/assets/tadazz-question-background.png",
    "bytes": 1610338,
    "sha256": "fb3dba4bc8587abf8e10165f02191c649610923f4c6bc8625218065965c3a31c",
    "gitBlob": "de0b2f73f4af797c4d3a0a6bca5170cd6c4206fc",
    "consumer": "extensions/src/presentation/tadazz-backdrop.tsx",
},)


def inspect_asset(repo: Path, expected: dict) -> dict:
    path = repo / expected["path"]
    result = {"expected": dict(expected), "status": "FAIL"}
    if not path.exists():
        return {**result, "reason": "missing_file"}
    if path.is_symlink() or not path.is_file():
        return {**result, "reason": "not_regular_file"}
    try:
        data = path.read_bytes()
    except OSError as error:
        return {**result, "reason": "read_error", "errorType": type(error).__name__}
    observed = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    result["observed"] = observed
    if observed["bytes"] != expected["bytes"]:
        return {**result, "reason": "unexpected_byte_length"}
    if observed["sha256"] != expected["sha256"]:
        return {**result, "reason": "sha256_mismatch"}
    return {**result, "status": "PASS", "reason": "canonical_bytes_match"}


def inspect_assets(repo: Path) -> dict:
    revision = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=repo, check=False,
        capture_output=True, text=True,
    )
    results = [inspect_asset(repo, asset) for asset in CANONICAL_ASSETS]
    passed = all(result["status"] == "PASS" for result in results)
    return {
        "schemaVersion": 1,
        "gate": "original-background-preflight",
        "observedAt": datetime.now(timezone.utc).isoformat(),
        "sourceCommit": revision.stdout.strip() if revision.returncode == 0 else None,
        "status": "PASS" if passed else "FAIL",
        "registeredAssets": len(results),
        "platformAssetInventoryComplete": False,
        "visualParityAccepted": False,
        "productionAcceptance": False,
        "coverageLimitation": (
            "Only the listed canonical background bytes are verified. "
            "Other artwork, fonts, media, renderer output and deployed responses "
            "require their own inventory and acceptance evidence."
        ),
        "assets": results,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=REPO_ROOT)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    report = inspect_assets(args.repo.resolve())
    rendered = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
