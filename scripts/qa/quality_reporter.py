#!/usr/bin/env python3
"""Bounded Tadazz QA email coordinator; preview is read-only, send is explicit.

Uses the existing production relay with a new run/config/ledger. This process
observes the exact root self-report and never writes a Development Heartbeat.
"""
import argparse
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shlex
import signal
import subprocess
import sys
import threading
import time
import uuid
from zoneinfo import ZoneInfo


RECIPIENT = "davidpovarski1@gmail.com"
SENDER = "accounts@send.goldypov.com"
PROJECT_ID = "4859b77aa4fbf7b87f5b75a8e95db1a5"
INTERVAL = 1800
WINDOW = 26 * 3600
GRACE = 300
HB_MAX_AGE = 600
QA_MAX_AGE = 1800
MAX_BYTES = 8 * 1024 * 1024
STATE_ROOT = Path("/var/lib/tadazz-quality-reports")
RELAY = "/opt/fleet-maintenance-26h/fleet26h-20261204T1425Z/mail_sender.py"
RELAY_SHA256 = "40b3e7b7c8f68dd60abaff7c477041cc319bf729edc43f194e27bc34b1dea0e8"
STATUSES = {"PASS", "FAIL", "BLOCKED", "NOT_RUN", "NOT_APPLICABLE"}
STATE_LABELS = {
    "working": "הסוכן הראשי דיווח שהוא עובד",
    "waiting": "הסוכן הראשי דיווח שהוא ממתין",
    "blocked": "הסוכן הראשי דיווח שהוא חסום",
    "stopped": "הסוכן הראשי דיווח שעבודתו הופסקה",
    "done": "הסוכן הראשי דיווח שסיים את עבודתו",
}


class ReporterError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise ReporterError(message)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def digest(value):
    return hashlib.sha256(encoded(value)).hexdigest()


def epoch(value):
    require(isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and value > 0, "invalid_timestamp")
    return float(value)


def iso_epoch(value):
    require(isinstance(value, str), "missing_timestamp")
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        require(dt.tzinfo is not None, "timestamp_has_no_timezone")
        return epoch(dt.timestamp())
    except (ValueError, OverflowError) as error:
        raise ReporterError("invalid_timestamp") from error


def stamp(value):
    return datetime.fromtimestamp(value, timezone.utc).isoformat()


def local_stamp(value):
    return datetime.fromtimestamp(value, ZoneInfo("Asia/Hebron")).strftime("%Y-%m-%d %H:%M:%S %Z")


def bounded_text(value, limit=500):
    if not isinstance(value, str):
        return "לא זמין"
    return " ".join("".join(c for c in value if ord(c) >= 32 and ord(c) != 127).split())[:limit]


def read_json(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    require(len(raw) <= MAX_BYTES, "snapshot_too_large")
    return json.loads(raw), hashlib.sha256(raw).hexdigest()


def validate_config(config):
    require(isinstance(config, dict), "invalid_config")
    expected = {"schemaVersion", "run_id", "to", "from", "start_epoch", "end_epoch",
                "heartbeat_path", "quality_report_path", "identity"}
    require(set(config) == expected and config["schemaVersion"] == 1, "invalid_config_schema")
    require(re.fullmatch(r"tql-report-[A-Za-z0-9_-]{8,80}", str(config["run_id"])) is not None,
            "fresh_tql_run_id_required")
    require(config["to"] == RECIPIENT and config["from"] == SENDER, "unauthorized_recipient_or_sender")
    start, end = epoch(config["start_epoch"]), epoch(config["end_epoch"])
    require(end - start == WINDOW, "fixed_26_hour_window_required")
    for field in ("heartbeat_path", "quality_report_path"):
        path = Path(config[field])
        require(path.is_absolute() and ".." not in path.parts, "absolute_snapshot_path_required")
    identity = config["identity"]
    require(isinstance(identity, dict) and set(identity) == {
        "project", "project_id", "conversation_id", "run", "agent_id", "agent_kind"}, "invalid_root_identity")
    require(identity["project"] == "Tadazz" and identity["project_id"] == PROJECT_ID
            and identity["agent_kind"] == "chatgpt", "invalid_tadazz_identity")
    for key, prefix in (("conversation_id", "conv-"), ("run", "chat-"), ("agent_id", "agent-")):
        require(isinstance(identity[key], str)
                and re.fullmatch(re.escape(prefix) + r"[A-Za-z0-9_-]{8,100}", identity[key]) is not None,
                "explicit_root_identity_required")
    return config


def relay_config(config):
    return {key: config[key] for key in ("run_id", "to", "start_epoch", "end_epoch")}


def heartbeat_observation(config, now):
    result = {"status": "UNKNOWN", "fresh": False, "completed": False, "path": config["heartbeat_path"]}
    try:
        data, sha = read_json(result["path"])
        result["sha256"] = sha
        require(data.get("schema_version") == 3, "unsupported_heartbeat_schema")
        collected = epoch(data.get("collected_at"))
        identity = config["identity"]
        projects = [p for p in data.get("projects", []) if p.get("project_id") == identity["project_id"]]
        require(len(projects) == 1, "root_project_missing_or_ambiguous")
        matches = [row for row in projects[0].get("agent_sessions", [])
                   if all(row.get(key) == value for key, value in identity.items())]
        require(len(matches) == 1, "exact_root_report_missing_or_ambiguous")
        row = matches[0]
        at = epoch(row.get("at"))
        require(row.get("state") in STATE_LABELS, "unknown_root_state")
        require(collected <= now + 5 and at <= min(now + 5, collected + 5), "future_heartbeat")
        fresh = now - collected <= HB_MAX_AGE and now - at <= HB_MAX_AGE
        result.update(status="FRESH" if fresh else "STALE", fresh=fresh,
                      completed=fresh and row["state"] == "done", state=row["state"],
                      reportedAt=stamp(at), collectedAt=stamp(collected),
                      ageSeconds=max(0, int(now - at)), collectorAgeSeconds=max(0, int(now - collected)),
                      stage=bounded_text(row.get("stage")), evidence=bounded_text(row.get("evidence"), 800))
    except (OSError, ValueError, TypeError, AttributeError, ReporterError) as error:
        result["error"] = str(error) if isinstance(error, ReporterError) else type(error).__name__
    return result


def quality_observation(config, now):
    result = {"status": "UNKNOWN", "effectiveVerdict": "UNKNOWN", "path": config["quality_report_path"]}
    try:
        report, sha = read_json(result["path"])
        result["sha256"] = sha
        require(report.get("schemaVersion") == 1, "unsupported_quality_schema")
        generated, observed = iso_epoch(report.get("generatedAt")), iso_epoch(report.get("runGeneratedAt"))
        require(generated <= now + 5 and observed <= generated + 5, "future_quality_report")
        identity = report.get("candidate")
        require(isinstance(identity, dict) and re.fullmatch(r"[0-9a-f]{40}", str(identity.get("commit"))),
                "missing_candidate_commit")
        for key, pattern in (("imageDigest", r"sha256:[0-9a-f]{64}"), ("configDigest", r"[0-9a-f]{64}")):
            require(identity.get(key) is None or re.fullmatch(pattern, str(identity[key])), "invalid_candidate_digest")
        rows = report.get("scenarios")
        require(isinstance(rows, list) and len(rows) > 0, "missing_scenario_denominator")
        require(all(isinstance(row, dict) and isinstance(row.get("id"), str)
                    and row.get("status") in STATUSES and isinstance(row.get("mandatory"), bool)
                    and row.get("severity") in {"P0", "P1", "P2", "P3"} for row in rows), "invalid_scenarios")
        require(len({row["id"] for row in rows}) == len(rows), "duplicate_scenario")
        counts = Counter(row["status"] for row in rows)
        critical = [row for row in rows if row["mandatory"] or row["severity"] in {"P0", "P1"}]
        coverage = {"inventory": len(rows), "executed": counts["PASS"] + counts["FAIL"],
                    "passed": counts["PASS"], "failed": counts["FAIL"], "blocked": counts["BLOCKED"],
                    "notRun": counts["NOT_RUN"], "notApplicable": counts["NOT_APPLICABLE"],
                    "criticalRequired": len(critical), "criticalPassed": sum(r["status"] == "PASS" for r in critical)}
        supplied = report.get("coverage")
        require(isinstance(supplied, dict) and all(type(supplied.get(k)) is int and supplied[k] == v
                                                for k, v in coverage.items()), "coverage_denominator_mismatch")
        blockers = report.get("blockers")
        require(isinstance(blockers, list) and all(isinstance(item, str) for item in blockers), "missing_blocker_ledger")
        defects = report.get("defects")
        require(isinstance(defects, list) and all(isinstance(d, dict) and d.get("severity") in {"P0", "P1", "P2", "P3"}
                    and d.get("status") in {"OPEN", "FIXED_PENDING_RETEST", "CLOSED"}
                    for d in defects), "missing_defect_ledger")
        verdict = report.get("verdict")
        require(verdict in {"GO", "NO_GO"}, "invalid_verdict")
        if verdict == "GO":
            require(not blockers and report.get("inventoryComplete") is True
                    and identity.get("imageDigest") and identity.get("configDigest")
                    and coverage["criticalRequired"] == coverage["criticalPassed"]
                    and {f"TQL-{i:02d}" for i in range(18)} <= {row.get("lane") for row in rows}
                    and not any(d["severity"] in {"P0", "P1"} and d["status"] != "CLOSED" for d in defects),
                    "inconsistent_green_verdict")
        fresh = now - generated <= QA_MAX_AGE and now - observed <= QA_MAX_AGE
        result.update(status="FRESH" if fresh else "STALE", effectiveVerdict=verdict if fresh else "UNKNOWN",
                      reportedVerdict=verdict, generatedAt=stamp(generated), runGeneratedAt=stamp(observed),
                      ageSeconds=max(0, int(now - min(generated, observed))), candidate=identity,
                      environment=bounded_text(report.get("environment")), coverage=coverage,
                      blockers=[bounded_text(item, 350) for item in blockers[:8]], blockerCount=len(blockers),
                      openCriticalDefects=sum(d["severity"] in {"P0", "P1"} and d["status"] != "CLOSED" for d in defects))
    except (OSError, ValueError, TypeError, AttributeError, ReporterError) as error:
        result["error"] = str(error) if isinstance(error, ReporterError) else type(error).__name__
    return result


def observe(config, now):
    return {"capturedAt": stamp(now), "heartbeat": heartbeat_observation(config, now),
            "quality": quality_observation(config, now)}


def render(config, slot, due, now, observations):
    hb, qa = observations["heartbeat"], observations["quality"]
    label = "סיום חלון הדיווח" if slot == "final" else "סיום עבודת הסוכן הראשי" if slot == "alert-completed" else "דיווח התקדמות"
    subject = f"Tadazz Quality Lab — {label} — {local_stamp(now)}"
    lines = ["דיווח איכות אוטומטי בעברית", f"ריצה: {config['run_id']} | משבצת: {slot}",
             f"מועד מתוכנן: {local_stamp(due)} | תמונת מצב נאספה: {local_stamp(now)}",
             f"חלון הדיווח: {local_stamp(config['start_epoch'])} עד {local_stamp(config['end_epoch'])}", ""]
    if now - due > 60:
        lines += [f"הדיווח נוצר באיחור של {int(now - due)} שניות. הוא מתאר את זמן האיסוף, ואינו משחזר מצב היסטורי.", ""]
    delivery = observations.get("previousDelivery", {})
    if delivery.get("missed") or delivery.get("unconfirmed"):
        lines += [f"משבצות קודמות שלא נוצר בהן דיווח: {delivery.get('missed', 0)}; "
                  f"משלוחים קודמים ללא אישור קבלה: {delivery.get('unconfirmed', 0)}. "
                  "הפרטים נשמרו ביומן הדיוור; אין כאן הוכחה לרציפות משלוח.", ""]
    lines += ["מצב העבודה לפי Development Heartbeat:"]
    if hb["fresh"]:
        lines += [STATE_LABELS[hb["state"]] + f"; גיל הדיווח העצמי {hb['ageSeconds']} שניות.",
                  "שלב מדווח: " + hb["stage"], "ראיה שעליה דיווח הסוכן: " + hb["evidence"]]
    else:
        lines += ["לא ניתן לקבוע שהסוכן הראשי פעיל כעת: אין דיווח עצמי עדכני ומאומת לזהות המדויקת."]
        if hb.get("reportedAt"):
            lines += [f"הדיווח האחרון נשמר מ־{hb['reportedAt']}; מצב מדווח קודם: {hb['state']}; גיל {hb['ageSeconds']} שניות.",
                      "שלב קודם, שאינו אישור לפעילות כעת: " + hb["stage"]]
        else:
            lines += ["סיבת אי־הוודאות: " + hb.get("error", "unknown")]
    lines += ["פעולת מנגנון הדיוור לבדה אינה מעידה שהצ'אט או עבודת הבדיקות פעילים.", "", "מצב האיכות לפי קובץ הדוח:"]
    if qa["status"] == "FRESH":
        lines += [f"השער בדוח: {qa['effectiveVerdict']}; גיל תמונת הריצה {qa['ageSeconds']} שניות."]
    elif qa["status"] == "STALE":
        lines += [f"UNKNOWN — הדוח מיושן ({qa['ageSeconds']} שניות). פסק הדין ההיסטורי {qa['reportedVerdict']} אינו קביעה עדכנית."]
    else:
        lines += ["UNKNOWN — הדוח חסר או אינו תקין; אין תוצאת קבלה מאומתת.", "סיבה: " + qa.get("error", "unknown")]
    if qa.get("coverage"):
        identity, counts = qa["candidate"], qa["coverage"]
        if qa["status"] == "STALE":
            lines += ["הנתונים הבאים שייכים לדוח ההיסטורי המיושן:"]
        lines += ["גרסת המקור בדוח: " + identity["commit"], "סביבה מדווחת: " + qa["environment"],
                  "Image: " + (identity.get("imageDigest") or "לא אומת"),
                  "Config: " + (identity.get("configDigest") or "לא אומת"),
                  f"מתוך {counts['inventory']} תרחישים רשומים: {counts['passed']} עברו, {counts['failed']} נכשלו, "
                  f"{counts['blocked']} חסומים, {counts['notRun']} טרם הורצו, {counts['notApplicable']} הוגדרו לא ישימים.",
                  f"תרחישי חובה/קריטיים שעברו: {counts['criticalPassed']}/{counts['criticalRequired']}.",
                  f"ממצאי P0/P1 פתוחים בדוח: {qa['openCriticalDefects']}; סיבות חסימה: {qa['blockerCount']}."]
        lines.extend("• " + blocker for blocker in qa["blockers"])
        if qa["blockerCount"] > len(qa["blockers"]):
            lines += ["יתר סיבות החסימה מפורטות בקובץ הדוח המלא."]
    lines += ["", "ספירת הצלחות אינה מוכיחה היעדר תקלות. המדווח קורא ראיות ואינו מבצע בדיקות או מאשר פריסה.",
              "דוח האיכות המקורי: " + qa["path"], "SHA-256 של קובץ הדוח: " + qa.get("sha256", "לא זמין"),
              "SHA-256 של תמונת Heartbeat: " + hb.get("sha256", "לא זמין"),
              "משימת העל: https://app.asana.com/0/1219846276680200/1221203579710515"]
    if slot == "alert-completed":
        lines += ["", "הדיוור התקופתי מסתיים בעקבות דיווח הסיום של הסוכן הראשי; מצב השער והחסמים לעיל נשארים בתוקף."]
    elif slot == "final":
        lines += ["", "חלון 26 השעות הסתיים. מנגנון הדיווח נעצר; אין בכך קביעה שכל עבודת האיכות הושלמה."]
    return {"slot": slot, "subject": subject, "text": "\n".join(lines)}


def payload_sha(request):
    return digest({"from": SENDER, "to": [RECIPIENT], "subject": request["subject"], "text": request["text"]})


def atomic_json(path, value):
    temp = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(encoded(value) + b"\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if temp.exists():
            temp.unlink()


def validate_receipt(receipt, request):
    require(isinstance(receipt, dict) and receipt.get("ok") is True
            and receipt.get("status") in {"accepted", "already_accepted"}
            and receipt.get("slot") == request["slot"] and receipt.get("to") == RECIPIENT
            and receipt.get("from") == SENDER and isinstance(receipt.get("message_id"), str)
            and 0 < len(receipt["message_id"]) <= 200, "invalid_relay_receipt")
    if "payload_sha256" in receipt:
        require(receipt["payload_sha256"] == payload_sha(request), "relay_payload_mismatch")


def production_transport(config, request):
    """Existing verified relay; data travels only on stdin, credentials stay there."""
    remote_config = str(STATE_ROOT / config["run_id"] / "mail_config.json")
    launcher = ("import hashlib,json,pathlib,runpy,sys\n"
                f"p=pathlib.Path({RELAY!r})\n"
                f"if hashlib.sha256(p.read_bytes()).hexdigest()!={RELAY_SHA256!r}:\n"
                " raise RuntimeError('relay_changed')\n"
                f"if json.loads(pathlib.Path({remote_config!r}).read_text())!={relay_config(config)!r}:\n"
                " raise RuntimeError('relay_config_conflict')\n"
                f"sys.argv=[str(p),'--config',{remote_config!r}]\n"
                "runpy.run_path(str(p),run_name='__main__')")
    remote = "sudo -n /usr/bin/python3 -c " + shlex.quote(launcher)
    argv = ["sudo", "-n", "-u", "d_povarsky", "-H", "ssh", "-T", "-oBatchMode=yes",
            "-oStrictHostKeyChecking=yes", "-oConnectTimeout=8", "-oServerAliveInterval=5",
            "-oServerAliveCountMax=1", "fleet-tadazz", remote]
    try:
        result = subprocess.run(argv, input=encoded(request), capture_output=True, timeout=38, check=False)
        require(result.returncode == 0 and len(result.stdout) <= 10000, "relay_call_failed")
        receipt = json.loads(result.stdout)
        validate_receipt(receipt, request)
        return receipt
    except (OSError, subprocess.TimeoutExpired, ValueError) as error:
        raise ReporterError("relay_transport_" + type(error).__name__) from error


class Reporter:
    def __init__(self, config, state_dir, transport):
        self.config = validate_config(config)
        self.directory = Path(state_dir)
        require(self.directory.is_absolute() and self.directory.name == config["run_id"]
                and "fleet-maintenance-26h" not in str(self.directory), "fresh_state_directory_required")
        require(not any(path.is_symlink() for path in (self.directory, *self.directory.parents)), "symlink_state_directory")
        self.transport = transport
        self.path = self.directory / "reporter-ledger.json"

    @contextmanager
    def locked(self):
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        lock_path = self.directory / "reporter.lock"
        require(not lock_path.is_symlink() and not self.path.is_symlink(), "symlink_state_file")
        fd = os.open(lock_path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "a+") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as error:
                raise ReporterError("reporter_busy") from error
            yield

    def load(self, now):
        if not self.path.exists():
            require(abs(now - self.config["start_epoch"]) <= GRACE, "new_run_start_is_not_fresh")
            return {"schemaVersion": 1, "run_id": self.config["run_id"], "config_sha256": digest(self.config),
                    "created_at": now, "slots": {}, "completion": None, "stopped": None}
        state, _ = read_json(self.path)
        require(state.get("schemaVersion") == 1 and state.get("run_id") == self.config["run_id"]
                and state.get("config_sha256") == digest(self.config), "immutable_run_config_conflict")
        require(now + 5 >= state.get("last_tick_epoch", now), "clock_moved_backwards")
        for slot, row in state["slots"].items():
            if row.get("request"):
                require(row["request"].get("slot") == slot and payload_sha(row["request"]) == row.get("payload_sha256"),
                        "immutable_message_slot_conflict")
                if row.get("status") == "accepted":
                    validate_receipt(row["receipt"], row["request"])
        return state

    def save(self, state):
        atomic_json(self.path, state)

    def schedule(self):
        start = self.config["start_epoch"]
        return [("opening", start)] + [(f"report-{i:02d}", start + i * INTERVAL) for i in range(1, 52)] + [("final", start + WINDOW)]

    def tick(self, now):
        epoch(now)
        with self.locked():
            state = self.load(now)
            if state["stopped"]:
                return {"status": "stopped", "reason": state["stopped"], "run_id": self.config["run_id"]}
            state["last_tick_epoch"] = now
            if now < self.config["start_epoch"]:
                self.save(state)
                return {"status": "not_due"}
            if now > self.config["end_epoch"] + GRACE:
                state["stopped"] = "window_ended_delivery_unverified"
                self.save(state)
                return {"status": "stopped", "reason": state["stopped"]}
            observation = observe(self.config, now)
            if not state["completion"] and observation["heartbeat"]["completed"] and now < self.config["end_epoch"]:
                state["completion"] = {"observed_at": now, "reported_at": observation["heartbeat"]["reportedAt"]}
            if now >= self.config["end_epoch"]:
                slot, due = "final", self.config["end_epoch"]
            elif state["completion"]:
                slot, due = "alert-completed", state["completion"]["observed_at"]
            else:
                slot, due = max((item for item in self.schedule() if item[1] <= now), key=lambda item: item[1])
            for older, older_due in self.schedule():
                if older != slot and older_due <= now:
                    prior = state["slots"].get(older)
                    if prior is None:
                        state["slots"][older] = {"status": "missed", "due": older_due,
                            "reason": "No historical snapshot was recorded; no catch-up email is invented"}
                    elif prior["status"] == "pending":
                        prior["status"] = "delivery_unconfirmed"
            for older, prior in state["slots"].items():
                if older != slot and prior["status"] == "pending":
                    prior["status"] = "delivery_unconfirmed"
            entry = state["slots"].get(slot)
            if entry is None:
                observation["previousDelivery"] = {
                    "missed": sum(row["status"] == "missed" for row in state["slots"].values()),
                    "unconfirmed": sum(row["status"] == "delivery_unconfirmed" for row in state["slots"].values()),
                }
                request = render(self.config, slot, due, now, observation)
                entry = {"status": "pending", "due": due, "created_at": now, "request": request,
                         "payload_sha256": payload_sha(request), "observations": observation, "attempts": 0}
                state["slots"][slot] = entry
            if entry["status"] == "accepted":
                self.save(state)
                return {"status": "already_accepted", "slot": slot}
            retry_interval = 60 if slot == "final" else 300
            if entry["attempts"] >= 6 or now < entry.get("last_attempt_epoch", 0) + retry_interval:
                self.save(state)
                return {"status": "retry_deferred", "slot": slot}
            entry["attempts"] += 1
            entry["last_attempt_epoch"] = now
            self.save(state)  # Persist immutable payload before any potentially accepted send.
            try:
                receipt = self.transport(self.config, entry["request"])
                validate_receipt(receipt, entry["request"])
            except (OSError, ValueError, ReporterError, subprocess.TimeoutExpired) as error:
                entry["last_error"] = str(error) if isinstance(error, ReporterError) else type(error).__name__
                self.save(state)
                return {"status": "delivery_unconfirmed", "slot": slot, "error": entry["last_error"]}
            entry.update(status="accepted", receipt=receipt, accepted_epoch=now)
            if slot in {"final", "alert-completed"}:
                state["stopped"] = "window_ended" if slot == "final" else "root_reported_done"
            self.save(state)
            return {"status": "accepted", "slot": slot, "message_id": receipt["message_id"],
                    "stopped": state["stopped"], "meaning": "provider_accepted_not_proof_of_inbox_delivery"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("action", choices=("preview", "mail-config", "tick", "run"), default="preview", nargs="?")
    parser.add_argument("--send", action="store_true", help="Explicitly invoke the existing production relay")
    args = parser.parse_args()
    try:
        config, _ = read_json(args.config)
        validate_config(config)
        if args.action == "mail-config":
            print(json.dumps(relay_config(config), ensure_ascii=False, indent=2))
            return 0
        if args.action == "preview":
            now = time.time()
            print(json.dumps(render(config, "preview", now, now, observe(config, now)), ensure_ascii=False, indent=2))
            return 0
        require(args.send, "sending_requires_explicit_send_flag")
        reporter = Reporter(config, STATE_ROOT / config["run_id"], production_transport)
        stop = threading.Event()
        for signum in (signal.SIGTERM, signal.SIGINT):
            signal.signal(signum, lambda *_: stop.set())
        while not stop.is_set():
            result = reporter.tick(time.time())
            print(json.dumps(result, ensure_ascii=False), flush=True)
            if args.action == "tick" or result.get("status") == "stopped" or result.get("stopped"):
                return 0
            stop.wait(30)
        return 0
    except (ReporterError, OSError, ValueError, TypeError) as error:
        print(json.dumps({"ok": False, "error": str(error) if isinstance(error, ReporterError) else type(error).__name__}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
