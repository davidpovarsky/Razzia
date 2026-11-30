# Catalogue alignment and themed answer media — 30 November 2026

Deployed source: `f049b4fab46f3fc04e321fd1dff7f60117f1160c`.
Branch: `codex/tadazz-gallery-theme-fix-20261130`.
Production: https://tadazz.com, activated at 16:32 Asia/Hebron (14:32 UTC).
Started from current readability source and integrated its latest `d7fa0c7e`.
The previous live source was `36f4cc3900440b92d8ba2a7c9b1398f54bab04fa`.
The application was rebuilt from source; deployed assets were never hand-edited.

The shared ReadyMadeGames cards now use shared CSS subgrid tracks for artwork,
title, metadata and actions. Wrapping a long title grows its track across that
row without fixed card heights, truncation or per-title offsets.

An image-mode choice without a selected file previously entered saved extras
immediately. Strict media validation then rejected it, switching the native
preview to its generic fallback and preventing save. Pending media choices now
stay in question/answer-scoped editor state until a real image is selected.
Removing an image leaves a valid text answer while preserving the pending UI
choice. Media selection retains the requested image-only/both mode and alt text.

The theme renderers also required images on every answer before rendering any
image. Image availability is now decided per answer. Mixed image/text answers,
explicit text-only display and failed-image fallbacks retain the selected theme.
The same rule is used by Classic, original-theme families and Family Mix-Up.

## Verification

- All four production builds passed with frozen source and pinned artifacts.
- Web and extension TypeScript checks passed on final candidate-v7.
- 52 focused SSR contracts passed (45 original-family, 7 Classic layout).
  Their evidence was reused after the final type-only union widening; renderer
  executable bytes and the tested implementations were unchanged.
- Eight compiled browser cases passed. Gallery alignment at five widths reused
  accepted unchanged shared gallery source; final candidate exercised four
  themed pending-media flows, pending save, actual image selection/save, reload
  and removal. Screenshots were visually inspected.
- Six production read-only checks passed: exact served HTML/script/renderer,
  health/auth discovery, aligned catalogue rows, search, mobile overflow and
  loaded Family Mix-Up artwork. No production customer quiz was edited.
- The actual immutable image verified 503 application files and 318 inherited
  media files. Network-disabled synthetic image qualification passed.
- No full project CI, real purchase or physical-device claim is made.

Image: `sha256:46b96ff2a7f17a5d64d3ff0e83ab5f65abf6468b7361f39189923cc198c6ea2b`.
Container: `7d69c379894ffe886dccbdc86f644f9f9a7daf1f3464b0553b0f0207a13a88b2`.
The guarded cutover retained environment, mounts, host configuration, billing,
phone gateway and 463 private payload files. No active game was observed.
The measured interruption upper bound was 12.411 seconds; the check/stop race
remains the existing non-atomic boundary.

Rollback container: `tadazz-pre-readability-f049b4fab46f`.
Verified private backup remains root-only on production:
`/home/ubuntu/tadazz-gallery-theme-20261130-f049b4fab46f/production-data-private.tar.gz`.
Backup SHA256: `667fcdec678dac133e486cf485616b466595f34cdd6c7914ec09c27ae0e7b032`.

The source bundle is verified with prerequisite `36f4cc390044...`, which is
already present in the published readability history. A closed source/evidence
archive is retained on Oracle and Windows. The first encrypted Development
Archive upload returned Google Drive 403 per-minute shared-client quota; this
is recorded as an archive failure, not a verified cloud backup. Local source,
evidence, private backup and rollback have been preserved.

Final receipt files and captures are adjacent. Detailed failed/intermediate
harness/build receipts remain in ignored `.gallery-theme-qa`; they are not
reported as passing. This documentation-only follow-up does not change the
deployed application revision above.

## Completed custody and storage follow-up

The bounded retry succeeded at 14:37:31 UTC. The encrypted Development Archive
read-back is verified: 959886 bytes, SHA256
`de74d978920d3e7258ccfd06b873e214c5a514cf19709c6d7b66532dac71843c`.
Logical object: `evidence/tadazz/gallery-theme-f049b4fa/completed-evidence-f049b4fa.tar.gz`.
It contains the complete source bundle and completion evidence. Local copies
remain retained; the first failed upload is not counted as a successful backup.

After checking image identity, every staged file hash, all container mounts and
open process references, only this release's generated web/socket/mcp staging
directories were retired. This reclaimed 19076550 bytes. Production free space
rose from 82759680 to 101957632 bytes. The live immutable image, rollback,
private backup, full release package on Oracle/Windows and all evidence remain.
The production disk remains tight; no unrelated data was removed.
