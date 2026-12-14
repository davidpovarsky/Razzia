# Universal engine-level theme sequences

Base: c68222dabc5013e9a80b273ef8042c64bfa2a0d8 (integration/tadazz-responsive-release-20261207).

An optional version-pinned round assignment on any timeline item starts a theme segment. A card assignment overrides that segment for one card. Explicit default restores the game's default appearance; omission inherits. An assignment can carry an exact published composition pin. The portable resolver has no bundled-theme allowlist and does not grant execution authority. At room/preview admission, existing owner/workspace rules resolve every exact referenced definition and composition; unknown, uninstalled or changed pins fail closed. Package previews combine independently validated receipts, selecting the runtime URL by theme ID and version. Native, imported declarative, installed sandbox and published composition selections share the same model. A sandbox continues to use its declared platform fallback slots. Future themes must satisfy the existing renderer/package contracts; no per-theme sequencing code is required.

Verification on GCP, December 7–8, 2026:

- Final engine/authoring/preview regression suite: 254/254 in 23 files (includes the previous 185-test breadth, new universal sequence tests, published composition role projection, JSON/XLSX round trips, and legacy poster regression).
- Socket package security: 7/7. Real account-scoped installed package fixtures switch Classic -> installed A -> installed B -> Classic, reverse seek, preserve room ID/PIN, and reject unrelated media and incorrect build identities. This is a server integration test, not a browser iframe playback test.
- Managed-client API suites: 26/26.
- Web editor model regression suite: 40/40.
- Previously failing historical catalogue assertions corrected: check historical immutable identities rather than a fixed total catalogue size. Family Mixup's original hash is independently reconstructed from its seven previously redacted provenance fields; its current sanitized manifest has a separately pinned hash. No production theme assets or historical baseline fixtures changed.
- Compiled application renderer and manifest verification passed. Chromium native preview: 16/16 frame checks across one mounted show (desktop manager and Hebrew portrait player); no JavaScript errors. See browser-results.json.

Reproduce from repository root with locked dependencies:

```bash
node extensions/qa/build-application-preview.mjs --verify-manifest
node extensions/qa/multi-theme-rounds/browser-check.mjs
```

The browser fixture verifies native preview, not two imported iframe themes rendered in a full production room. Interactive editor and live multi-client/telephone end-to-end acceptance and production deployment remain separate release gates. No production changes were made from this branch.
