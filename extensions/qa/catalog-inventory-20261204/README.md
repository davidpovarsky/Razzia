# Optional media catalogue checkpoint

This checkpoint follows the rich picker commit 85d5bfb0. It exposes 15 OpenGameArt music entries (eight preserved authorized recordings and seven new normalized choices), 36 source-qualified Kenney CC0 one-shots/jingles, and 11 prepared original Tadazz backgrounds through the existing shared picker. No existing audio file, saved choice or default is replaced.

## Deployment contract

static-public-inventory.json lists every one of the 61 new public files with exact route, repository path, SHA256, byte count and content type, plus the eight existing recordings that must remain present. The deployment packager must explicitly include all of them. The standalone read-only audition page is /tadazz-show/library/20261204/audition.html. It uses no account APIs, external playback URLs or autoplay.

## Evidence and limits

acceptance.json binds source hashes and receipts: 27 unit/persistence tests, full web app TypeScript, five-file strict lint, 65 native catalogue browser checks and 17 actual shared-picker checks. Each of the 62 catalogue files matches its declared bytes and SHA256. The original 2a source inventory is separate: 251 declared paths present/hash-correct and 123 original audio recordings decoded.

catalog-manifest.json contains item-level provenance, original and derived fingerprints, source notice linkage, format/duration/normalization and preparation details. owner-track-source-qualification.json and new-source-qualification.json retain official source findings. Original official page downloads, selected source recordings and package archives remain in this worktree for parent archival; generated bundles, decoder tools and unrelated public-page comments are not committed.

The seven new songs measure -20 LUFS within 0.03 LU after MP3 encoding. Short SFX use conservative PCM RMS/peak normalization rather than an inaccurate integrated-LUFS claim. All 11 prepared backgrounds are 1600x900 WebP and exceed 5.20:1 worst sampled white-text contrast. This is not physical projector acceptance.

The model cannot receive audio input. Subjective listening, music mood assignment, seamless-loop quality, physical-projector checks and the missing applause-labelled Kenney subcategory remain explicit in AUDITION_HANDOFF_HE.md. Optional technically qualified choices can ship while these narrow review items continue. Tzila's approved original product MP3 remains unchanged; its historical conversion linkage is still documented as a specific receipt gap.

## Reproduce

- run-source-gates.py runs the bounded source checks using installed compatible dependencies.
- run-browser-gates.py runs the real static audition page and the copied actual shared-picker fixture. The fixture serves new files from this checkout and existing theme assets read-only from the recorded immutable 926 site.
- process-candidates.py and prepare-backgrounds.py record deterministic preparation inputs and outputs. tooling-receipt.json records the small official Ubuntu FFmpeg package extraction; no system or production installation was performed.
- Raw source assets, generated fixture bundles and cache directories are ignored. Authoritative product files and the readable final receipts are committed.
