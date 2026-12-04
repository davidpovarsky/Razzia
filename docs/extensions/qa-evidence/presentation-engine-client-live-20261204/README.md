# Managed client Preview and native live presentation acceptance

Date: 2026-12-04 (UTC). Environment: isolated development-server QA only.

## Result

Four browser flows passed: native Family Mix-Up and an installed synthetic package, each in Chromium and WebKit. These are account/Preview/one-question live integration flows. They do not claim a full multi-question live finale, every theme, physical projector hardware, or external PSTN acceptance.

The native Family result uses product base `74be508e60e8c9c978e1b3b37bc577cab60bf0f2` plus `cb5e2baa599e1355ef11af0214768dbcea609dca`. The installed-package flow uses product base `74be508e60e8c9c978e1b3b37bc577cab60bf0f2`. Test-only seed and observation changes are recorded separately in the JSON receipt. Native renderer hashes match the corresponding integrated root builds; no fallback renderer was used.

| Flow | Browser | Paused server elapsed | First-paint premature verdict/cue | Result |
| --- | --- | ---: | ---: | --- |
| Installed package | Chromium | 1378 ms | 0 | Pass |
| Installed package | WebKit | 538 ms | 0 | Pass |
| Native Family, five answers | Chromium | 1281 ms | 0 | Pass |
| Native Family, five answers | WebKit | 1709 ms | 0 | Pass |

## Actual checks

- Owner creates a synthetic private game and assigns it to a synthetic managed client. Client login uses the allocated code and normal session cookie.
- Owner and client canonical Preview source match. An unassigned game returns 404. No owner bearer credential is sent from the client flow.
- Preview runs the original native application renderer, or the exact normally installed package runtime. Chosen theme, private media, and source remain unchanged.
- The real HTMLMediaElement is decoded, has nonzero volume, and advances on the same media element. A separate AudioContext decode verifies duration and channels. Closing Preview pauses every observed audio element.
- The assigned game launches through the normal client endpoint. Host, 16:9 projector, and mobile participant use the real Socket.IO game flow and an actual vote.
- Voting pause disables participation. During the result stage, the real host pauses before 3000 ms; all three roles agree on the frozen elapsed value.
- Participant and projector refresh while paused. After a further 3.2 seconds of wall time, no correct-answer DOM, package personal result, or personal-correct cue has appeared. Resume releases the result through the normal clock.
- Five-answer Family projector geometry is checked in the actual native game: correct-answer pill position, label containment, no overlap with title/percentage/bar/index, and unchanged winner/peer title font size.
- Host exit returns to the assigned-game library. Logout rejects Preview source and private media. An old package render capability cannot recover private game media after logout.
- Both flows finish without JavaScript errors or captured owner-credential leaks.

WebKit uses touch/tablet settings and Reduced Motion, with a 390×844 participant and a 1280×720 projector. Chromium uses desktop settings and the same projection ratio.

## Fixed causes exercised by these flows

1. Managed assigned games lacked an authorized original-engine Preview path. The service now scopes source, exact package context, and private assets to the current assigned client.
2. Paused/reconnected results could use a new local timer or a stale elapsed value. Server resultPlayback and transport-bound reconciliation now preserve the information clock.
3. A modern participant could paint its native verdict before the first extension envelope. Join/reconnect now declares actual presentation capability; result DOM and header score wait for the matching authoritative snapshot.
4. Personal result audio now follows the same reveal gate. All native callers that enable personal effects require an extension envelope before mounting the audio player.
5. Native Family's five-answer result label was clipped under its percentage/bar, and the winner text shrank. The scoped CSS correction keeps the authored two-second emphasis and separates the neon pill from answer content.

## Audio evidence

The receipt retains actual starting and advancing currentTime samples, observed wall interval, readyState, volume, decoded duration, channel count, and sample rate. Private fixture URLs are omitted from the committed receipt. All four final probes advanced without relying on a loop wrap.

## Installed-package provenance

Fresh compilation is **not claimed**. The fixture reuses a previously verified immutable synthetic package cache through the normal native build-result validation and installer path. Source bytes, output bytes, original receipt and toolchain metadata were verified before reuse; no job state was set directly and no compiler sandbox or consent guard was disabled.

- Source SHA-256: `4afc839681e4acb0c5ebfb9dd9004f02251430da6d762ac1a74a89ec7e73c130`
- Bundle SHA-256: `92d06643db7c7be7c870c7195970a927d1d5b67c466fc66a26891ff4585ea80e`
- Original receipt SHA-256: `c171ee061e930edb3ff2182f6ee1be79200de99c7a8e56b6d5f116fbbe155300`
- Original cache: `/evidence/package-staging-integration-runtime-20261201-final4-chromium/extensions/packages/7c02ed22f4337d0d23b9c800c7e541ffdaca887c41683bfaf9abaa0b5225180d/jobs/04534c66-9efa-49d9-bfd3-43b5f677f7a0`
- The current application package context carries one installed-package pin. Independent cards spanning multiple installed packages are not covered by this acceptance.

## Retained unsuccessful attempts

The remote evidence directory preserves earlier reports/traces. They are not counted as passes.

- WebKit reproduced a native verdict on the first paint before the first envelope; this drove the capability admission fix.
- Installed-package Chromium exposed correctness after an authoritative pause at 1135 ms; this drove transport-edge clock reconciliation.
- A split audio `some()`/later `find()` observation raced a short clip ending. The replacement observes progression on one real element within the page.
- An omitted QA seed-close helper correctly triggered the unopened-database backup guard. The seed helper was restored; the guard was not bypassed. Those attempts executed zero tests.
- Native Chromium attempt 11 received the host pause at 4153 ms under concurrent compilation. Its explicit pre-3000 setup assertion failed. Quiet attempt 12 passed without weakening that assertion.

## Reproduction and evidence

Tests:

- `packages/e2e/tests/managed-client-native-preview.spec.ts`
- `packages/e2e/tests/managed-client-preview.spec.ts`
- `packages/e2e/fixtures/observe-preview-audio.ts`
- `packages/e2e/playwright.package-runtime.config.ts`

The baseline configuration requires isolated Linux QA and private synthetic accounts. The exact local launch wrapper, immutable-cache verification, raw reports, screenshots, and failed traces remain under:

`/mnt/development/projects/tadazz-presentation-engine-20261204-bf69699b/.engine-evidence/`

Final raw reports are `browser-report-chromium-10.json`, `browser-report-webkit-4.json`, `browser-report-chromium-12.json`, and `browser-report-webkit-5.json`. Their SHA-256 digests, actual observations, renderer files, and selected screenshots are recorded in `receipt.json`.

No production customer game, account, media, phone call, or deployment was changed by these tests.
