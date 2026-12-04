# Complete public-gallery state matrix — 4 December 2026

The frozen candidate 8c1d24390f9f02c36872ae995f24fde6a2cb37e2 passed all 5,286 states: eight published games, 161 questions and 881 authored chapters in Chromium and WebKit at desktop, tablet and mobile sizes. The run finished at 15:45:51 UTC.

The fixture consumes the original public provider and its digest-verified native renderer. It reads source-controlled public projections only. No customer account, private game or live room was modified.

## Evidence and limits

- matrix-candidate-1504.json records all six successful partitions and their exact renderer digests.
- gallery-candidate-1504-raw.tgz contains the full JSON/JSONL receipts and candidate manifest (15 files; SHA256 b940e5afa311ed2e848bbc778572d0e18416086b22db1837b7c8d1401675d220).
- gallery-evidence-index-1504.json hashes every raw file and all 96 saved screenshots.
- Four representative results screenshots were visually inspected by the lead agent and are included alongside this report.
- This matrix checks every authored state, layout bounds and decoded media through paused original-player seeks. It does not claim full-duration audio or live interaction coverage. Those have separate browser receipts.
- Later source changes are listed explicitly in later-source-changes.json. The successful matrix remains attributed to its actual frozen source.

A separate natural-full-show.mjs runner performs complete original-player playback with real UI sound/play gestures, unchanged authored clocks, native chapter transitions, real audio progress and teardown checks. Its first preparation attempt stopped before playback because readiness-owned chapters declare manual durations in the public projection. The corrected observer budgets its timeout without altering those runtime-owned transitions. Failed preparation receipts remain on the owned QA host.
