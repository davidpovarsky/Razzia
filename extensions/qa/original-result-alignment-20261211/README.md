# Original result-row alignment — original evidence gallery

**The raw runtime gate remains FAIL (exit 1).** All ten native cases produced their sixteen after screenshots. Visual inspection found aligned percentages, readable answers and reachable footers. Three WebKit CSP stylesheet errors remain in the raw report; the visual assessment and that failed runtime gate are separate.

Product [PR52](https://github.com/davidpovarsky/Razzia/pull/52) has exact base 872f97669a15c5b53248226137b67bca46412812 and narrow head cb91f2c0c26331c2ee01861e1ef4336f01b4de10. Actual captured source is af03d01af358eaeb4ad24c9ecd92dc2d40aec168. Every changed product file at cb91 is byte-identical to af03, and all other 872 bytes are preserved. This separate evidence branch adds only QA files; it changes no product branch and adds no duplicate PR.

## Matched Hebrew 1024 × 768 views

Both pairs have identical locale, title, question, answers, phase and question counters. Before CSS hashes equal the independently sealed pre-alignment CSS. Historical sequencing metadata can differ.

### Staff / Out of Office

Before source 41fd7c88: wrapped answers place 55% above its neighboring 15%.

![Staff before](before/staff-party-he-ipad-results.png)

After af03: both result baselines align, preserving the original artwork, fonts and colors.

![Staff after](after/staff-party-chromium-he-ipad-results.png)

### Time Travellers

Before source afcacc73: unequal answer lengths move percentages to different vertical positions.

![Time before](before/time-travellers-he-ipad-results.png)

After af03: both answer rows have measured 0px baseline differences and a readable footer.

![Time after](after/time-travellers-chromium-he-ipad-results.png)

## Actual validation

Official target-only Time and Staff compilation passed in 20.951s. JavaScript and all art/assets were unchanged against the sealed baseline; only the expected CSS changed.

The actual SDK ThemeSandboxHost and sandbox renderer ran each row below for both packages:

| Browser | Locale / viewport | Scene |
|---|---|---|
| Chromium | EN 1365 × 768 | Question |
| Chromium | EN 1365 × 768 | Results |
| Chromium | HE 1024 × 768 | Long question and answers, results |
| Chromium | HE 390 × 844 | Long question and answers, results |
| WebKit | HE 1024 × 768 | Long question and answers, results |

Capture ended naturally in 27.07s, peak summed owned-child RSS 822198272 bytes, with no resource stop or forced cleanup. Ten cases produced sixteen PNGs, including actual document-scroll evidence reaching phone footers. All sixteen after images and both before images were personally opened.

The original PNG manifest was written before inspection; its PENDING field is intentionally unchanged. The later [visual review](receipts/VISUAL_REVIEW.json) records completed inspection. All unchanged originals are hashed in [GALLERY_MANIFEST.json](GALLERY_MANIFEST.json).

## Raw CSP failure remains visible

[The raw report](receipts/RAW_NATIVE_REPORT.json) retains three refused inline stylesheet console errors. [The source diagnosis](receipts/CSP_STATIC_DIAGNOSIS.json) identifies installed Playwright 1.64 WebKit screenshot synchronization inserting an un-nonced temporary body{} style. Chromium does not enable this hook. The three errors match the three WebKit screenshots; native CSS hashes match their declared policies.

This is strong source-based attribution. The recorded console events have no violation stack or source line, so they do not independently prove runtime origin. No CSP was relaxed, no error was suppressed, and no retry replaced exit1.

## Reproducible review

Verify original evidence bytes from this gallery directory:

~~~bash
python3 - <<'PY'
from pathlib import Path
import hashlib, json
root = Path(".")
for row in json.loads((root / "GALLERY_MANIFEST.json").read_text())["files"]:
    data = (root / row["path"]).read_bytes()
    assert len(data) == row["bytes"]
    assert hashlib.sha256(data).hexdigest() == row["sha256"], row["path"]
print("All original evidence hashes match")
PY
~~~

Review the four-file product delta:

~~~bash
git diff 872f97669a15c5b53248226137b67bca46412812..cb91f2c0c26331c2ee01861e1ef4336f01b4de10
~~~

The [composition receipt](receipts/NARROW_872_PUBLICATION.json) records file equality and explicit HTTPS readback. [The handoff](receipts/PERCENTAGE_HANDOFF.json), canonical plan/receipt and capture resource receipt identify the exact original runner, fixture, pins, bounded commands and artifacts. A new runtime uses a fresh owned job/output directory and coordinated slot; original jobs and evidence remain immutable.

Canonical and capture closure receipts contain two external probes. No new runtime ran while this gallery was packaged. No compiled JavaScript, art bundle or large source tree is included.

## Acceptance boundary

These are labelled synthetic paused/reduced-motion RuntimeSnapshots in the real SDK/sandbox renderer. They do not establish package install/select/save/reopen, public admission, physical iPad/touch behavior, production deployment or complete animation behavior. Original art and customer content were unchanged.
