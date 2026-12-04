# Trusted package background fills

This isolated fixture checks the actual typed-fill raster helper, viewport hook, native browser PNG decoding, existing RuntimeSnapshot projection, and CSS/PNG pixel agreement. It uses synthetic values and loopback only. It does not claim complete imported-theme rendering, customer acceptance, live deployment or physical listening.

Run from the repository root:

    node extensions/qa/package-fill-20261204/browser-check.mjs

Run the focused source tests from extensions:

    node ../node_modules/vitest/vitest.mjs run --config vitest.config.ts src/presentation/package-runtime/background-fill-image.test.ts src/presentation/package-runtime/projection.test.ts src/presentation/package-runtime/scene-continuity.test.ts

The checked raster uses at most 512 pixels per side, 8 local cached entries and 3,000,000 retained encoded characters. It never fetches an asset or accepts raw CSS/SVG. The protocol stays unchanged: a host-generated bounded PNG uses the existing backgroundImage field. Initial geometry must be available; canvas/encoding errors select the existing fallback with a recorded reason. Clock snapshots reuse a stable raster.

acceptance.json records exact owned-source hashes, source gates and limits. browser-result.json records the 14 browser groups and pixel comparisons. The one source-lint warning is the pre-existing PackageStage mountedFrameKey ref read, verified against HEAD. Full web app types and all 40 focused tests passed. Earlier no-test-file invocations remain in .wave-evidence/package-fill and are not counted as successful tests.
