#!/usr/bin/env python3
"""Convert an independently verified DB-IP country CSV into a local read-only index.

Only public country ranges are handled; no customer address is read or uploaded.
Input: https://db-ip.com/db/download/ip-to-country-lite (CC BY 4.0).
"""
import argparse
import csv
import gzip
import hashlib
import io
import ipaddress
import json
import os
from pathlib import Path
import re
import sqlite3


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--csv-sha1", required=True)
    parser.add_argument("--release", required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"[a-f0-9]{40}", args.csv_sha1) or not re.fullmatch(r"\d{4}-\d{2}", args.release):
        raise SystemExit("Invalid expected source identity")
    if args.destination.exists():
        raise SystemExit("Destination exists; build a new index then atomically replace it")
    raw = args.source.read_bytes()
    if len(raw) > 20_000_000:
        raise SystemExit("Compressed input exceeds limit")
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
        data = stream.read(100_000_001)
    if len(data) > 100_000_000 or hashlib.sha1(data).hexdigest() != args.csv_sha1:
        raise SystemExit("Source identity or size differs")
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(args.destination)
    try:
        db.executescript("""
        PRAGMA journal_mode=OFF;
        CREATE TABLE geoip_ranges(family INTEGER NOT NULL,ip_start BLOB NOT NULL,ip_end BLOB NOT NULL,country TEXT NOT NULL,PRIMARY KEY(family,ip_start)) WITHOUT ROWID;
        CREATE TABLE geoip_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        """)
        count = 0
        prior = {}
        batch = []
        for row in csv.reader(io.StringIO(data.decode("utf-8"))):
            if len(row) != 3 or not re.fullmatch(r"[A-Z]{2}", row[2]):
                raise ValueError("Invalid country row")
            first, last = ipaddress.ip_address(row[0]), ipaddress.ip_address(row[1])
            if first.version != last.version or first > last or (first.version in prior and first <= prior[first.version]):
                raise ValueError("Unordered or overlapping range")
            prior[first.version] = last
            batch.append((first.version, first.packed, last.packed, row[2]))
            count += 1
            if len(batch) >= 5000:
                db.executemany("INSERT INTO geoip_ranges VALUES(?,?,?,?)", batch)
                batch.clear()
        db.executemany("INSERT INTO geoip_ranges VALUES(?,?,?,?)", batch)
        meta = {"format": "tadazz-country-v1", "provider": "DB-IP Lite", "release": args.release,
                "license": "CC BY 4.0", "attribution": "IP Geolocation by DB-IP — https://db-ip.com",
                "csv_sha1": args.csv_sha1, "source_sha256": hashlib.sha256(raw).hexdigest(), "rows": str(count)}
        db.executemany("INSERT INTO geoip_meta VALUES(?,?)", meta.items())
        db.commit()
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Country database integrity failed")
    finally:
        db.close()
    os.chmod(args.destination, 0o644)
    print(json.dumps({"path": str(args.destination), "rows": count, "bytes": args.destination.stat().st_size,
                      "sha256": hashlib.sha256(args.destination.read_bytes()).hexdigest(), "source": meta}))


if __name__ == "__main__":
    main()
