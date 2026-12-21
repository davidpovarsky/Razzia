"""Render the same validated Quality Lab report without external scripts/assets."""
from html import escape


def render_history(history):
    """Render only separately verified history, outside the scenario filter."""
    if history is None:
        return ""
    e = lambda value: escape(str(value if value is not None else "Unverified"), quote=True)
    untimed = sum(entry["observedAt"] is None for entry in history["entries"])
    rows = []
    for entry in history["entries"]:
        artifact = entry["artifact"]
        rows.append(
            f'<tr><td>{e(entry["title"])}</td><td>{e(entry["outcome"])}</td>'
            f'<td><code>{e(entry["source"])}</code><br>{e(entry["observedAt"])}</td>'
            f'<td>{e(entry["scope"])}</td><td><code>{e(artifact["path"])}</code>'
            f'<br><small>{e(artifact["sha256"])}</small></td></tr>'
        )
    return (
        '<section id="evidence-history"><h2>Prior and component evidence</h2>'
        f'<p>{len(rows)} original receipt hashes independently verified. '
        'These records retain their exact version and scope; they do not automatically '
        'qualify the current candidate.</p>'
        f'<p>Historical observation time is unverified for {untimed} receipts.</p>'
        '<div class="scroll"><table><thead><tr>'
        '<th>Evidence</th><th>Outcome</th><th>Version and time</th>'
        '<th>Scope and limits</th><th>Original receipt</th></tr></thead><tbody>'
        + "".join(rows) + '</tbody></table></div></section>'
    )


def render(report, history=None):
    def e(value):
        return escape(str(value if value is not None else "Unverified"), quote=True)
    coverage = report.get("coverage", {})
    candidate = report.get("candidate", {})
    summary = " / ".join(
        f"{coverage.get(key, 0)} {label}" for key, label in [
            ("inventory", "inventory"), ("executed", "executed"),
            ("passed", "passed"), ("failed", "failed"),
            ("blocked", "blocked"), ("notRun", "not run"),
        ]
    )
    blockers = "".join(f"<li>{e(value)}</li>" for value in report.get("blockers", []))
    if report.get("validationError"):
        blockers += f"<li>{e(report['validationError'])}</li>"
    rows = []
    for row in report.get("scenarios", []):
        artifact = row.get("artifact")
        original = (f"<code>{e(artifact['path'])}</code><br><small>{e(artifact['sha256'])}</small>"
                    if artifact else "No verified artifact")
        rows.append(
            f'<tr data-status="{e(row["status"])}" data-lane="{e(row["lane"])}">'
            f'<td><strong>{e(row["id"])}</strong><br>{e(row["lane"])} · {e(row["severity"])}</td>'
            f'<td><span class="badge {e(row["status"])}">{e(row["status"])}</span>'
            f'<br><small>Reported: {e(row["reportedStatus"])}</small></td>'
            f'<td>{e(row["expected"])}<hr>{e(row["actual"])}</td>'
            f'<td>{e(row["evidenceType"])}<br><small>Required: {e(row["requiredEvidenceType"])}</small>'
            f'<br><time>{e(row["observedAt"])}</time></td><td>{original}</td></tr>'
        )
    return """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tadazz Quality Lab · Evidence and coverage</title>
<style>
:root{font-family:system-ui,sans-serif;color:#1f2633;background:#f4f5f8}
body{margin:0}main{max-width:1500px;padding:28px;margin:auto}h1{margin:0 0 12px}
header{background:#202430;color:white;border-radius:18px;padding:26px}
header p{margin:10px 0}section{background:white;border:1px solid #dbe0e8;border-radius:14px;padding:20px;margin:18px 0}
.verdict{font-size:22px;font-weight:750;color:#f5f46c}.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
code,small{overflow-wrap:anywhere}code{font-size:12px}label{display:inline-flex;gap:10px;align-items:center;margin:8px 16px 8px 0}
select,input{font:inherit;border:1px solid #8992a3;border-radius:999px;padding:8px 14px}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:940px;text-align:left;font-size:14px}
th,td{padding:13px;border-bottom:1px solid #dbe0e8;vertical-align:top}th{background:#f0f2f6}
td:nth-child(3){min-width:260px}.badge{display:inline-block;border-radius:99px;padding:4px 10px;font-weight:700;background:#e5e8ee}
.PASS{background:#d1f2e0;color:#124a2c}.FAIL,.BLOCKED{background:#ffe0e0;color:#821616}
.NOT_RUN,.NOT_APPLICABLE{background:#fff0bf;color:#624500}hr{border:0;border-top:1px solid #e0e4eb}
li{margin:7px 0}footer{font-size:13px;color:#485363}
@media(max-width:700px){main{padding:12px}header,section{padding:16px}}
</style></head><body><main>
""" + f"""<header><h1>Tadazz Quality Lab</h1>
<div class="verdict">{e(report.get('verdict', 'NO_GO'))}</div>
<p>{e(summary)}</p>
<p>Critical evidence: {e(coverage.get('criticalPassed',0))} / {e(coverage.get('criticalRequired',0))}
 · Inventory complete: {e(report.get('inventoryComplete',False))}</p></header>
{render_history(history)}
<section class="facts"><div><strong>Candidate commit</strong><br><code>{e(candidate.get('commit'))}</code></div>
<div><strong>Image</strong><br><code>{e(candidate.get('imageDigest'))}</code></div>
<div><strong>Configuration</strong><br><code>{e(candidate.get('configDigest'))}</code></div>
<div><strong>Environment and time</strong><br>{e(report.get('environment'))}<br>{e(report.get('generatedAt'))}</div></section>
<section><h2>Release blockers</h2><ul>{blockers or '<li>No blockers in the supplied evidence. This is not a universal bug-free claim.</li>'}</ul></section>
<section><h2>Scenario evidence</h2>
<label>Status <select id="status"><option value="">All statuses</option><option>PASS</option><option>FAIL</option><option>BLOCKED</option><option>NOT_RUN</option><option>NOT_APPLICABLE</option></select></label>
<label>Find <input id="search" type="search" placeholder="Scenario, requirement or lane"></label>
<p id="shown" aria-live="polite"></p><div class="scroll"><table><thead><tr><th>Scenario</th><th>Verified status</th><th>Expected / actual</th><th>Evidence type / time</th><th>Original artifact</th></tr></thead><tbody>{''.join(rows)}</tbody></table></div></section>
<footer>This report validates recorded evidence. Browser, sandbox, production canary, real PSTN and physical-device results remain separate.
A source/unit pass does not establish production success. Missing or invalid evidence is visible above.
No credentials, customer payloads, network calls or external analytics are embedded.</footer>
""" + """</main><script>
const statusSelect=document.querySelector('#status'), search=document.querySelector('#search');
function filterRows(){let visible=0;const rows=[...document.querySelectorAll('tbody tr[data-status]')];for(const row of rows){row.hidden=Boolean(statusSelect.value&&row.dataset.status!==statusSelect.value)||!row.textContent.toLowerCase().includes(search.value.toLowerCase());if(!row.hidden)visible++;}document.querySelector('#shown').textContent=visible+' / '+rows.length+' scenarios shown';}
statusSelect.addEventListener('change',filterRows);search.addEventListener('input',filterRows);filterRows();
</script></body></html>
"""
