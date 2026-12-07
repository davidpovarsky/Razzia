# Multi-theme rounds QA

Base: c68222dabc5013e9a80b273ef8042c64bfa2a0d8 (integration/tadazz-responsive-release-20261207).

Model: an optional version-pinned round assignment on any timeline item begins a new theme segment. A card assignment overrides the segment for that card only. "default" returns to the current game default; omission inherits. Existing games and workbook versions remain compatible. The score engine, room identifiers, participant transport, and telephony are unchanged. Built-in native themes only; sandbox packages and explicit composition pins cannot be mixed without separate multi-package admission.

Verification on GCP 2026-12-07 UTC:
- Focused extension suite: 47/47, including coordinator transitions, accumulated leaderboard data, forward/back seeking, manager/player snapshot, native/JSON/XLSX persistence, and trimmed editor preview.
- Web editor regression suite: 40/40, including alternate-theme element styling, undo/redo and question mutation.
- Wider extension theme/application suite: 182/185 passed; three identical baseline failures independently reproduced on an untouched detached checkout of the base commit. Two assert obsolete registry counts (27 expected, 36 actual); one asserts a legacy Family Mixup 1.0.0 manifest hash. No registry definitions or old acceptance hashes were changed to conceal them.
- Extension and web TypeScript checks: pass.
- Native application renderer build + independent --verify-manifest: pass.
- Chromium: 16 frame checks on one mounted native application show, manager desktop and player portrait/HE, no JavaScript errors and no missing assets other than favicon.ico. See browser-results.json for exact frame sequence and screenshot SHA256.

Reproduce from repository root after installing locked dependencies:
  node extensions/qa/build-application-preview.mjs --verify-manifest
  node extensions/qa/multi-theme-rounds/browser-check.mjs

The browser fixture uses the built native application preview, not a production game room. Release acceptance still requires integrated web editor control interaction, actual live multi-client room playback and join/phone continuity. Do not advertise production availability from this branch alone.
