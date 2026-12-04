# Published theme selection recovery — 4 December 2026

This fixture mounts the production `PublishedCompositionSelect`, its production session helper, real select control and real publication validation. All accounts, workspace UUIDs and API responses are synthetic on localhost. No customer data, authentication authority, persisted game, actual publication admission, or production API is exercised.

## Defect reproduced

Start selecting account A's published theme, keep its GET pending, then switch to account B without remounting the select. Account B's catalogue loads, but selecting B's theme returns early because `pending` still belongs to A. The canceled request intentionally does not call `setPending(false)` from its `finally` callback. The UI remains “Loading themes…” and never requests B's publication.

The account/availability effect now clears this obsolete pending gate when it clears the catalogue and error state. Existing request aborts, account identity checks, digest validation and immutable publication pins are retained.

## Actual browser evidence

- `evidence/before.json`: reproduced blocked selection. The publication GET for A exists; no publication GET for B is sent; no selection callback fires.
- `evidence/after.json`: B's publication GET is sent; exactly B's validated pin reaches the callback; loading clears; releasing A's stale response does not add another selection.
- JavaScript errors: zero in both runs.
- `evidence/source-manifest.json` records the tested production file hashes.

Commands from repository root:

```sh
QA_BASELINE=1 node extensions/qa/theme-selection-recovery-20261204/browser-check.mjs
node extensions/qa/theme-selection-recovery-20261204/browser-check.mjs
```

The first command reproduces the defect only against the pre-fix component. The current fixed source is expected to fail its baseline assertion. Chromium uses the authorized existing executable at `/opt/credit-monitor/browser/chrome`; the harness uses existing pinned dependencies.
