#!/usr/bin/env python3
"""Combine isolated SIP QA receipts without caller, game, token or SDP data."""

import argparse
import csv
from datetime import UTC, datetime
import json
from pathlib import Path
import re


SIP_ROWS = {
    "0": "invite",
    "4": "invite200",
    "5": "ack",
    "7": "bye",
    "8": "bye200",
}


def sip_detail(directory, reconnect=False):
    suffix = "-reconnect" if reconnect else ""
    result = {}
    log = directory / f"sipp{suffix}.log"
    if log.is_file():
        for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
            peak = re.search(r"Peak was (\d+) calls", line)
            if peak:
                result["sippReportedPeak"] = int(peak[1])
            message = re.match(
                r"^([04578]) : .*?(?:-+>|<-+)\s+(?:[BE]-RTD\d+\s+)?(\d+)\s+(\d+)\s*(\d+)?",
                line,
            )
            if message:
                result[SIP_ROWS[message[1]]] = {
                    "seen": int(message[2]),
                    "retransmits": int(message[3]),
                    "timeouts": int(message[4] or 0),
                }
    stats = directory / f"sipp-stats{suffix}.csv"
    if stats.is_file():
        with stats.open(encoding="ascii") as source:
            rows = list(csv.DictReader(source, delimiter=";"))
        if rows:
            histogram = {
                key.split("_", 1)[1]: max(int(row.get(key, "0") or 0) for row in rows)
                for key in rows[0] if key and key.startswith("ResponseTimeRepartition1_")
            }
            if sum(histogram.values()) > 0:
                result["inviteTo200HistogramMs"] = histogram
            result["duration"] = rows[-1]["ElapsedTime(C)"]
            for name, value in (
                ("startedUtc", rows[0]["StartTime"]),
                ("endedUtc", rows[-1]["CurrentTime"]),
            ):
                result[name] = datetime.fromtimestamp(
                    float(value.split("\t")[-1]), tz=UTC,
                ).isoformat(timespec="seconds")
    return result


def included_receipt(directory):
    receipt_path = directory / "receipt.json"
    if not receipt_path.is_file():
        return {"run": directory.name, "status": "incomplete"}
    run = json.loads(receipt_path.read_text(encoding="utf-8"))
    for label in ("backend", "backendAfterFirstBatch"):
        for room in run.get(label, {}).get("rooms", []):
            room.pop("code", None)
    run["run"] = directory.name
    run["signaling"] = sip_detail(directory)
    if "sipSuccessful" in run:
        run["unfinishedAtStop"] = max(0, run["scheduledCalls"] - run["sipSuccessful"] - run["sipFailed"])
    if "reconnect" in run:
        run["reconnect"]["signaling"] = sip_detail(directory, reconnect=True)
    return run


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs", nargs="+", type=Path)
    args = parser.parse_args()
    print(json.dumps([included_receipt(path) for path in args.runs], indent=2))


if __name__ == "__main__":
    main()
