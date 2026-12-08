"""Exact admission for two added managed-client previews; original 153 unchanged."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path, PurePosixPath

spec = importlib.util.spec_from_file_location("routing", Path(__file__).with_name("ci-e2e-routing.py"))
routing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routing)

LANE = {
    "name": "managed-client-previews",
    "projects": ["chromium", "webkit"],
    "cases": [
        {"file": "managed-client-native-preview.spec.ts",
         "title": "assigned client rehearses a built-in native game with private audio, then pauses and reconnects its live room"},
        {"file": "managed-client-preview.spec.ts",
         "title": "assigned client rehearses the canonical installed game with native private media, then opens its real room"},
    ],
    "existingGuardedCases": [],
}


def verify_result(report, evidence_root):
    value = routing.verify_result(LANE, report)
    root = evidence_root.resolve(strict=True)
    artifacts = []
    for project, filename, title, test in routing.report_cases(report):
        assert len(test["results"]) == 1, "Retries cannot qualify the preview lane"
        result = test["results"][0]
        assert result["retry"] == 0 and result["errors"] == []
        traces = [a for a in result.get("attachments", []) if a["name"] == "trace"]
        assert len(traces) == 1, "Original trace required for each real preview"
        path = PurePosixPath(traces[0]["path"])
        assert path.is_relative_to("/evidence") and ".." not in path.parts
        local = (root / path.relative_to("/evidence")).resolve(strict=True)
        assert local.is_relative_to(root) and local.is_file()
        data = local.read_bytes()
        assert data, "Empty original trace"
        artifacts.append({"project": project, "file": filename,
                          "path": str(local.relative_to(root)),
                          "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
    return {**value, "productionAcceptance": False, "original153LedgerChanged": False,
            "artifacts": artifacts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("selectors", "verify-list", "verify-result"))
    parser.add_argument("input", type=Path, nargs="?")
    parser.add_argument("--evidence-root", type=Path)
    args = parser.parse_args()
    if args.command == "selectors":
        for case in LANE["cases"]:
            print("(^|/)" + case["file"].replace(".", r"\.") + "$")
        return
    assert args.input, "Original discovery or result required"
    if args.command == "verify-list":
        value = routing.verify_list(LANE, args.input.read_text())
    else:
        assert args.evidence_root, "Explicit isolated evidence root required"
        value = verify_result(json.loads(args.input.read_text()), args.evidence_root)
    print(json.dumps(value, indent=2))


if __name__ == "__main__":
    main()
