from pathlib import Path
import hashlib
import json
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
version = root / "1.0.0"
provenance = json.loads((version / "original-artwork.provenance.json").read_text())
section = (root / "original-source/section.html").read_bytes()
css = (root / "original-source/concepts.css").read_bytes()
assert hashlib.sha256(section).hexdigest() == provenance["source"]["sha256"]
assert hashlib.sha256(css).hexdigest() == provenance["originalCss"]["sha256"]
source_svgs = re.findall(r"<svg\b[\s\S]*?</svg>", section.decode())
module = (version / "theme/src/original-artwork.tsx").read_text()
assert hashlib.sha256(module.encode()).hexdigest() == provenance["sourceModuleSha256"]
jsx_svgs = re.findall(r"<svg\b[\s\S]*?</svg>", module)
assert len(source_svgs) == len(jsx_svgs) == len(provenance["svgSources"]) == 10

def canonical(element):
    attrs = {}
    for key, value in element.attrib.items():
        if key in ("class", "className", "focusable"):
            continue
        if not key.startswith(("aria-", "data-")):
            key = re.sub(r"-([a-z])", lambda m: m.group(1).upper(), key)
        attrs[key] = value
    return (element.tag, sorted(attrs.items()), (element.text or "").strip(), [canonical(child) for child in element])

for index, (original, jsx, spec) in enumerate(zip(source_svgs, jsx_svgs, provenance["svgSources"])):
    assert hashlib.sha256(original.encode()).hexdigest() == spec["sha256"], index
    assert canonical(ET.fromstring(original)) == canonical(ET.fromstring(jsx)), index
    assert 'focusable="false"' in jsx

entry = (version / "theme/src/entry.tsx").read_text()
assert "@tadazz/theme-sdk" in entry
for forbidden in ("setInterval(", "setTimeout(", "new WebSocket(", "new Audio(", "document.cookie", "localStorage"):
    assert forbidden not in entry, forbidden
for path in (version / "theme/src").iterdir():
    assert path.stat().st_size < 1_000_000, path
assert not (root / "qa/accepted.json").exists(), "Source verification is not visual acceptance"
manifest = json.loads((version / "manifest.json").read_text())
assert all("posterPath" not in content for content in manifest["contents"])
for declared in manifest["files"]:
    path = version / declared["path"]
    assert path.is_file(), path
    blob = path.read_bytes()
    assert len(blob) == declared["bytes"], path
    assert hashlib.sha256(blob).hexdigest() == declared["sha256"], path
theme = json.loads((version / "theme/theme.json").read_text())
asset_ids = {asset["id"] for asset in theme["assets"]}
assert theme["posterAssetId"] in asset_ids
for asset in theme["assets"]:
    blob = (version / "theme" / asset["url"]).read_bytes()
    assert len(blob) == asset["bytes"]
    assert hashlib.sha256(blob).hexdigest() == asset["sha256"]
print(json.dumps({"status": "PASS", "sourceSvgCount": 10, "exactGeometry": True, "visualAcceptance": "NOT_RUN", "originalCoverAcceptance": "NOT_ACCEPTED"}))
