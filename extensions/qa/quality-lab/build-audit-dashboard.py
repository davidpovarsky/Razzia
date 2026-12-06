"""Build a strict acceptance snapshot and a separately labelled evidence history."""
import argparse
from datetime import datetime, timezone
import hashlib
from html import escape
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/qa"))
from quality_lab import evaluate, verify_artifact
from quality_lab_dashboard import render

def read(relative):
    return json.loads((ROOT / relative).read_text())

def write(relative, value):
    path = ROOT / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--registry", default="docs/quality-lab/acceptance-registry.json")
    parser.add_argument("--run", default="docs/quality-lab/quality-run.json")
    parser.add_argument("--history", default="docs/quality-lab/evidence-history.json")
    args = parser.parse_args()
    report = evaluate(read(args.registry), read(args.run), ROOT)
    history = read(args.history)
    assert history["schemaVersion"] == 1
    assert history["qualifiesCurrentCandidate"] is False
    seen = set()
    cards = []
    for row in history["entries"]:
        assert row["id"] not in seen
        seen.add(row["id"])
        artifact = verify_artifact(row["artifact"], ROOT)
        assert row["qualifiesCurrentCandidate"] is False
        cards.append(
            "<tr><td>" + escape(row["title"]) + "</td><td>" + escape(row["outcome"])
            + "</td><td><code>" + escape(row["source"]) + "</code><br>"
            + escape(row.get("observedAt") or "Exact execution time is in the original receipt")
            + "</td><td>" + escape(row["scope"]) + "</td><td><code>"
            + escape(artifact["path"]) + "</code><br><small>"
            + escape(artifact["sha256"]) + "</small></td></tr>"
        )
    note = (
        '<section id="evidence-history"><h2>Original evidence history</h2>'
        '<p>These receipts retain their own versions, environments and outcomes. '
        'They do not grant acceptance to a later candidate. Counts from different '
        'runs overlap and must not be added together.</p>'
        '<p>Latest recorded working source: <code>' + escape(history["workingSource"])
        + '</code>. The acceptance snapshot below is explicitly bound to its candidate.</p>'
        '<div class="scroll"><table><thead><tr><th>Work</th><th>Original outcome</th>'
        '<th>Version and time</th><th>Exact scope and limits</th><th>Verified receipt</th>'
        '</tr></thead><tbody>' + "".join(cards) + '</tbody></table></div></section>'
    )
    html = render(report)
    assert html.count("</header>") == 1
    html = html.replace("</header>", "</header>" + note, 1)
    write("docs/quality-lab/quality-report.json", report)
    (ROOT / "docs/quality-lab/quality-dashboard.html").write_text(html)
    print(json.dumps({
        "verdict": report["verdict"], "candidate": report["candidate"],
        "coverage": report["coverage"], "historyReceiptsVerified": len(cards),
        "historyQualifiesCurrentCandidate": False
    }))

if __name__ == "__main__":
    main()
