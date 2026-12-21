"""Fail-closed Tadazz acceptance and evidence-backed coverage reporting.

The validator does not execute product scenarios and never promotes a process
exit, a provider simulation or a missing record to product acceptance.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone, timedelta
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import sys

STATUSES = {"PASS", "FAIL", "BLOCKED", "NOT_RUN", "NOT_APPLICABLE"}
SEVERITIES = {"P0", "P1", "P2", "P3"}
DEFECT_STATUSES = {"OPEN", "FIXED_PENDING_RETEST", "CLOSED"}
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")


class EvidenceError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise EvidenceError(message)


def text(value, field):
    require(isinstance(value, str) and bool(value.strip()), f"{field}: nonempty text required")
    return value


def utc(value, field):
    text(value, field)
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise EvidenceError(f"{field}: invalid timestamp") from error
    require(parsed.tzinfo is not None and parsed.utcoffset() == timedelta(0),
            f"{field}: UTC timestamp required")
    return parsed


def candidate(value, field="candidate"):
    require(isinstance(value, dict), f"{field}: object required")
    require(bool(SHA.fullmatch(str(value.get("commit", "")))), f"{field}: full commit required")
    image, config = value.get("imageDigest"), value.get("configDigest")
    require(image is None or isinstance(image, str) and
            image.startswith("sha256:") and bool(DIGEST.fullmatch(image[7:])),
            f"{field}: invalid image digest")
    require(config is None or bool(DIGEST.fullmatch(str(config))),
            f"{field}: invalid config digest")
    return {key: value.get(key) for key in ("commit", "imageDigest", "configDigest")}


def registry_cases(registry):
    require(isinstance(registry, dict) and registry.get("schemaVersion") == 1,
            "Unsupported scenario registry schema")
    require(type(registry.get("inventoryComplete")) is bool, "inventoryComplete must be explicit")
    rows = registry.get("scenarios")
    require(isinstance(rows, list) and rows, "Scenario inventory is empty")
    result = {}
    for row in rows:
        require(isinstance(row, dict), "Scenario must be an object")
        identity = text(row.get("id"), "scenario.id")
        require(identity not in result, f"Duplicate scenario: {identity}")
        for field in ("lane", "requirement", "requiredEvidenceType", "expected"):
            text(row.get(field), f"{identity}.{field}")
        require(row.get("severity") in SEVERITIES, f"{identity}: invalid severity")
        require(type(row.get("mandatory")) is bool, f"{identity}: mandatory must be explicit")
        hours = row.get("maxAgeHours", 24)
        require(type(hours) in (int, float) and 0 < hours <= 720,
                f"{identity}: maxAgeHours must be in (0,720]")
        result[identity] = row
    return result


def verify_artifact(value, evidence_root):
    require(isinstance(value, dict), "Original artifact is missing")
    name = text(value.get("path"), "artifact.path")
    require("\\" not in name and ":" not in name, "Artifact path must be relative POSIX")
    relative = PurePosixPath(name)
    require(not relative.is_absolute() and ".." not in relative.parts,
            "Artifact path escapes evidence root")
    require(bool(DIGEST.fullmatch(str(value.get("sha256", "")))), "Artifact digest is missing")
    root = Path(evidence_root).resolve()
    path = root.joinpath(*relative.parts)
    # Evidence must not change identity through a link or escape a private root.
    cursor = root
    for part in relative.parts:
        cursor = cursor / part
        require(not cursor.is_symlink(), "Artifact path contains a symlink")
    require(path.is_file() and path.resolve().is_relative_to(root), "Artifact does not exist")
    require(path.stat().st_size > 0, "Original artifact is empty")
    with path.open("rb") as handle:
        actual = hashlib.file_digest(handle, "sha256").hexdigest()
    require(actual == value["sha256"], "Artifact readback digest mismatch")
    return {"path": name, "sha256": actual, "bytes": path.stat().st_size}


def verified_history(value, evidence_root):
    """Verify historical receipts without admitting them as candidate scenarios."""
    require(isinstance(value, dict) and value.get("schemaVersion") == 1,
            "Unsupported evidence history schema")
    require(value.get("qualifiesCurrentCandidate") is False,
            "History cannot qualify the current candidate")
    entries = value.get("entries")
    require(isinstance(entries, list), "History entries must be explicit")
    seen = set()
    verified = []
    for entry in entries:
        require(isinstance(entry, dict), "History entry must be an object")
        identity = text(entry.get("id"), "history.id")
        require(identity not in seen, f"Duplicate history receipt: {identity}")
        seen.add(identity)
        for field in ("title", "outcome", "source", "scope"):
            text(entry.get(field), f"{identity}.{field}")
        require("observedAt" in entry, f"{identity}: observation time must be explicit")
        if entry["observedAt"] is not None:
            utc(entry["observedAt"], f"{identity}.observedAt")
        require(entry.get("qualifiesCurrentCandidate") is False,
                f"{identity}: history cannot qualify the current candidate")
        original = verify_artifact(entry.get("artifact"), evidence_root)
        verified.append({**entry, "artifact": original})
    return {**value, "entries": verified}


def evaluate(registry, run, evidence_root, expected_commit=None, now=None):
    """Return a complete honest report; schema/provenance failures are NO-GO."""
    now = now or datetime.now(timezone.utc)
    cases = registry_cases(registry)
    require(isinstance(run, dict) and run.get("schemaVersion") == 1, "Unsupported run schema")
    identity = candidate(run.get("candidate"))
    if expected_commit is not None:
        require(identity["commit"] == expected_commit, "Run belongs to a different candidate")
    text(run.get("environment"), "environment")
    generated = utc(run.get("generatedAt"), "generatedAt")
    require(generated <= now + timedelta(minutes=5), "Run generation is in the future")
    raw = run.get("results")
    require(isinstance(raw, list), "results must be explicit")
    observed = {}
    for result in raw:
        require(isinstance(result, dict), "Result must be an object")
        sid = result.get("scenarioId")
        require(sid in cases, f"Unknown result scenario: {sid}")
        require(sid not in observed, f"Duplicate result scenario: {sid}")
        require(result.get("status") in STATUSES, f"{sid}: invalid result status")
        text(result.get("actual"), f"{sid}.actual")
        observed[sid] = result
    defects = run.get("defects")
    require(isinstance(defects, list), "defects must be explicit")
    defect_ids = set()
    blockers = []
    required_lanes = {f"TQL-{i:02d}" for i in range(18)}
    missing_lanes = required_lanes - {row["lane"] for row in cases.values()}
    if missing_lanes:
        blockers.append("Missing Quality Lab lanes: " + ", ".join(sorted(missing_lanes)))
    if not registry["inventoryComplete"]:
        blockers.append("Product inventory is not fully classified")
    if not identity["imageDigest"] or not identity["configDigest"]:
        blockers.append("Exact candidate image/config identity is unverified")
    for defect in defects:
        require(isinstance(defect, dict), "Defect must be an object")
        did = text(defect.get("id"), "defect.id")
        require(did not in defect_ids, f"Duplicate defect: {did}")
        defect_ids.add(did)
        require(defect.get("severity") in SEVERITIES, f"{did}: invalid severity")
        require(defect.get("status") in DEFECT_STATUSES, f"{did}: invalid defect status")
        require(isinstance(defect.get("scenarioIds"), list) and
                all(sid in cases for sid in defect["scenarioIds"]), f"{did}: invalid scenario links")
        if defect["severity"] in {"P0", "P1"} and defect["status"] != "CLOSED":
            blockers.append(f"{did}: unresolved {defect['severity']} ({defect['status']})")

    rows = []
    for sid, scenario in cases.items():
        result = observed.get(sid, {"status": "NOT_RUN", "actual": "No result was supplied"})
        status = result["status"]
        errors = []
        artifact = None
        if result.get("candidate") is not None:
            try:
                require(candidate(result["candidate"], sid) == identity, "Result candidate differs")
            except EvidenceError as error:
                errors.append(str(error))
        if status == "PASS":
            try:
                require(result.get("evidenceType") == scenario["requiredEvidenceType"],
                        "Wrong evidence type; simulations cannot qualify live scenarios")
                at = utc(result.get("observedAt"), f"{sid}.observedAt")
                require(at <= now + timedelta(minutes=5) and at <= generated + timedelta(minutes=5),
                        "Observation timestamp is in the future")
                require(now - at <= timedelta(hours=scenario.get("maxAgeHours", 24)),
                        "Evidence is stale for this scenario")
                artifact = verify_artifact(result.get("artifact"), evidence_root)
            except EvidenceError as error:
                errors.append(str(error))
        elif status == "FAIL" and result.get("artifact") is not None:
            try:
                artifact = verify_artifact(result["artifact"], evidence_root)
            except EvidenceError as error:
                errors.append(str(error))
        elif status == "NOT_APPLICABLE":
            exception = result.get("exception")
            if scenario["mandatory"] or scenario["severity"] in {"P0", "P1"}:
                errors.append("Mandatory/critical scenario cannot be waived as not applicable")
            elif not isinstance(exception, dict) or not all(
                isinstance(exception.get(k), str) and exception[k].strip()
                for k in ("approvedBy", "approvalReference", "reason")
            ):
                errors.append("Noncritical exception has no explicit approval provenance")
        effective = "BLOCKED" if errors else status
        if errors:
            blockers.extend(f"{sid}: {error}" for error in errors)
        if (scenario["mandatory"] or scenario["severity"] in {"P0", "P1"}) and effective != "PASS":
            blockers.append(f"{sid}: required evidence is {effective}")
        elif effective in {"FAIL", "BLOCKED", "NOT_RUN"}:
            exception = result.get("exception")
            if not isinstance(exception, dict) or not all(
                isinstance(exception.get(k), str) and exception[k].strip()
                for k in ("approvedBy", "approvalReference", "reason")
            ):
                blockers.append(f"{sid}: noncritical gap lacks owner-approved exception")
        rows.append({
            "id": sid, "lane": scenario["lane"], "severity": scenario["severity"],
            "mandatory": scenario["mandatory"], "requirement": scenario["requirement"],
            "expected": scenario["expected"], "actual": result["actual"],
            "reportedStatus": status, "status": effective,
            "requiredEvidenceType": scenario["requiredEvidenceType"],
            "evidenceType": result.get("evidenceType"), "observedAt": result.get("observedAt"),
            "artifact": artifact, "validationErrors": errors,
        })
    counts = Counter(row["status"] for row in rows)
    critical = [row for row in rows if row["mandatory"] or row["severity"] in {"P0", "P1"}]
    return {
        "schemaVersion": 1, "verdict": "GO" if not blockers else "NO_GO",
        "generatedAt": now.isoformat(), "runGeneratedAt": run["generatedAt"],
        "candidate": identity, "environment": run["environment"],
        "inventoryComplete": registry["inventoryComplete"],
        "coverage": {
            "inventory": len(rows), "executed": sum(counts[s] for s in ("PASS", "FAIL")),
            "passed": counts["PASS"], "failed": counts["FAIL"],
            "blocked": counts["BLOCKED"], "notRun": counts["NOT_RUN"],
            "notApplicable": counts["NOT_APPLICABLE"],
            "criticalRequired": len(critical),
            "criticalPassed": sum(row["status"] == "PASS" for row in critical),
        },
        "blockers": list(dict.fromkeys(blockers)), "scenarios": rows, "defects": defects,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("report", "gate", "validate-registry"))
    parser.add_argument("--registry", type=Path, required=True)
    parser.add_argument("--run", type=Path)
    parser.add_argument("--evidence-root", type=Path, default=Path("."))
    parser.add_argument("--commit")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--dashboard", type=Path)
    parser.add_argument("--history", type=Path)
    args = parser.parse_args()
    checked_history = None
    try:
        if args.command == "gate":
            require(args.commit is not None and bool(SHA.fullmatch(args.commit)), "gate requires --commit with the expected revision")
        registry = json.loads(args.registry.read_text())
        if args.command == "validate-registry":
            rows = registry_cases(registry)
            report = {"schemaValid": True, "scenarios": len(rows),
                      "inventoryComplete": registry["inventoryComplete"], "releaseAccepted": False}
        else:
            require(args.run is not None, "--run is required")
            report = evaluate(registry, json.loads(args.run.read_text()),
                              args.evidence_root, args.commit)
            if args.history:
                history_bytes = args.history.read_bytes()
                checked_history = verified_history(json.loads(history_bytes), args.evidence_root)
                report["evidenceHistory"] = {
                    "verifiedReceipts": len(checked_history["entries"]),
                    "unverifiedObservationTimes": sum(entry["observedAt"] is None
                                                       for entry in checked_history["entries"]),
                    "inputSha256": hashlib.sha256(history_bytes).hexdigest(),
                    "qualifiesCurrentCandidate": False,
                }
    except (EvidenceError, ValueError, OSError) as error:
        report = {"verdict": "NO_GO", "validationError": str(error), "releaseAccepted": False}
    output = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(output)
    if args.dashboard:
        from quality_lab_dashboard import render
        args.dashboard.parent.mkdir(parents=True, exist_ok=True)
        args.dashboard.write_text(render(report, checked_history))
    print(output, end="")
    if report.get("validationError") or args.command == "gate" and report.get("verdict") != "GO":
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
