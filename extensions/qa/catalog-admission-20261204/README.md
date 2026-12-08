# Exact catalogue admission follow-up

Base: 5cc754cd3d54f5ace742ead6909072d8abcded37. No media bytes or defaults changed.

The generic picker worked, but actual theme controls disabled catalogue items and the theme/preview/publication boundaries rejected their local URLs. The fix adds an immutable exact catalogue lookup, checks image/audio kind at theme resolution, retains customMedia restrictions and explicit one-shot loop policy, and admits only known entries across the four existing application boundaries. Uploaded /media authorization and reviewed HTTPS/MCP authority remain separate.

Acceptance: 77 affected tests in eight files, including 11 new boundary cases; full web TypeScript; nine real Chromium checks through ThemeAudioOptions, shared MediaLibrary, draft normalization and the existing AudioCuePlayer. The browser plays the actual selected MP3 and Kenney WAV, verifies natural one-shot completion, gallery timer-expiry suppression, Pause and unmount cleanup. Background selection decodes the actual1600x900 image. This is an isolated consumer/engine fixture, not full-stage visual or production acceptance.

Initial baseline had five failures; its SFX fixture wrongly chose Classic answerSelected, which forbids custom media. That fixture was corrected to supported revealResults without changing the product policy. The original core draft rejection remains a genuine reproduced defect. Initial browser passed eight functional checks but its final network assertion found three blocked local association requests; the existing association contract is now intercepted only by the isolated fixture, with exact URL/payload assertions. No real account writes occurred.

Whole-file lint retains43 inherited structural/style diagnostics in three existing files. The exact unchanged source/rule comparison reports no new diagnostics and two resolved curly diagnostics. Baseline copies generated additional unresolved-import type errors; these are explicitly excluded from the structural/style comparison, preserved as raw evidence, and are not represented as production defects or successful type checks.

The preceding61-file public inventory remains unchanged: ../catalog-inventory-20261204/static-public-inventory.json. Parent owns integrated release builds, deployment and final runtime hash qualification.

## Preserved initial Audio observation input

The original initial browser input is retained byte-for-byte at archive/initial-fixture-58866acc7aae.tsx.txt; the existing strict checksum gate continues to verify its original SHA-256. Historical browser and compiler outcomes remain attached to those bytes. The compiled initial-fixture.tsx keeps the same instrumentation body and surrounding fixture, with only its Audio constructor wrapper expressed through the typed Proxy already used by maintained fixture.tsx. The browser runner still builds fixture.tsx; its assertions and entry point are unchanged.
