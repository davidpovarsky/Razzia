#!/usr/bin/env python3
"""Build a reviewable source inventory; discovery is never test acceptance."""
import argparse
import collections
import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess


def git(root, *args):
    return subprocess.check_output(["git", *args], cwd=root, text=True)


def inventory(root):
    tracked = git(root, "ls-files", "-s").splitlines()
    files = []
    findings = collections.defaultdict(list)
    patterns = {
        "http_routes": re.compile(r"\.(get|post|put|patch|delete|options|all|route)\s*\(\s*[\"']([^\"']+)[\"']"),
        "browser_routes": re.compile(r"createFileRoute\s*\(\s*[\"']([^\"']+)[\"']"),
        "ui_actions": re.compile(r"\b(data-testid|aria-label|onClick|onSubmit|onChange)\s*=\s*(?:[\"']([^\"']+)[\"']|\{([^\n]{1,140})\})"),
        "feature_flags": re.compile(r"\b((?:TADAZZ|TADA|VITE_TADAZZ)_[A-Z0-9_]+)\b"),
        "socket_event_literals": re.compile(r"[\"']((?:game|player|manager|spectator|extensions):[A-Za-z][A-Za-z0-9_-]*)[\"']"),
        "background_jobs": re.compile(r"\b(setInterval|setTimeout|cron|scheduleJob)\s*\("),
    }
    for row in tracked:
        info, name = row.split("\t", 1)
        mode, blob, stage = info.split()
        # Exclude historical copies, fixtures and tests from the product denominator.
        if not name.startswith(("packages/common/src/", "packages/socket/src/", "packages/web/src/", "extensions/src/")):
            continue
        if any(part in {"test", "tests", "fixtures", "node_modules", "dist"} for part in Path(name).parts):
            continue
        if ".test." in name or ".spec." in name or not name.endswith((".ts", ".tsx", ".json", ".css")):
            continue
        path = root / name
        text = path.read_text(errors="replace") if path.exists() else git(root, "show", "HEAD:" + name)
        digest = hashlib.sha256(text.encode()).hexdigest()
        files.append({"path": name, "blob": blob, "sha256": digest, "classification": "DISCOVERED_REQUIRES_REVIEW"})
        if not name.endswith((".ts", ".tsx")):
            continue
        for kind, pattern in patterns.items():
            for match in pattern.finditer(text):
                values = [value for value in match.groups() if value]
                findings[kind].append({"source": name, "line": text.count("\n", 0, match.start()) + 1,
                    "values": values, "classification": "NOT_RUN", "sourceSha256": digest})
    def unique(kind):
        return sorted(set(item["values"][0] for item in findings[kind]))
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    return {
        "schemaVersion": 1, "generatedAt": now, "commit": git(root, "rev-parse", "HEAD").strip(),
        "tree": git(root, "rev-parse", "HEAD^{tree}").strip(), "inventoryComplete": False,
        "method": "Tracked product source only; source-literal extraction. Relative router paths retain their owner file; not all are public URLs. Dynamic render states, computed actions and runtime-only integrations require manual review.",
        "classificationMeaning": "DISCOVERED and NOT_RUN never imply tested or accepted. No coverage inferred from test counts.",
        "sourceFiles": files, "surfaces": dict(findings),
        "dimensions": {
            "roles": ["anonymous", "account-owner", "managed-client", "manager", "spectator", "player", "phone-player", "administrator"],
            "locales": ["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"],
            "questionTypes": ["single", "multi", "estimation"], "modes": ["quiz", "survey"],
            "media": ["image", "video", "audio"], "participantTiers": [20, 50, 100, 250],
            "joinModes": ["web", "phone", "hybrid"],
            "publishedGames": ["great-guessoff", "story", "family-mixup", "perfect-pair", "birthday-spotlight", "through-the-years", "the-big-12", "classroom", "number-quest", "time-travellers", "around-the-world"],
            "featureFlags": unique("feature_flags"), "socketEvents": unique("socket_event_literals"),
        },
        "counts": {"productSourceFiles": len(files), **{key: len(value) for key, value in findings.items()}},
        "reviewGaps": ["Computed routes and nested route prefixes", "Dynamic controls and all empty/loading/error branches", "Production feature/provider configuration", "Original artwork and physical-device acceptance", "Full requirement-to-surface reconciliation"],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = inventory(args.root.resolve())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"output": str(args.output), "commit": result["commit"], "counts": result["counts"], "inventoryComplete": False}))


if __name__ == "__main__":
    main()
