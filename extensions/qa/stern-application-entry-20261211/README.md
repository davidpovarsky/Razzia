# Stern actual application and live entry qualification

The four illustrated Stern transitions now have actual entry evidence through
**ApplicationPreviewStage** and **TadazzShowView**, using the unchanged source
and artwork already frozen for PR #40. All nine captured PNGs were opened for
visual inspection. This follow-up changes QA evidence only.

- Captured/frozen source: 19714c98b413c41858447f8d2077eec4293b6abd.
- Product source: 5a3a4c0f8e29ae80a13fa10c2d1f5f0bc91fb8f4.
- Existing product PR: https://github.com/davidpovarsky/Razzia/pull/40.
- Gallery: [index.html](index.html).
- Review: [visual-review.json](visual-review.json).
- Source/art receipt: [source-receipt.json](source-receipt.json).
- Raw runtime result: [native-report.json](native-report.json).
- Motion measurement: [motion-receipt.json](motion-receipt.json).
- Resource/closure receipt: [resource-receipt.json](resource-receipt.json).

## Gap addressed

The independent renderer review accepted the existing bounded renderer evidence
but recorded the actual application/live entry gates as NOT RUN: the previous
fixture's compiled input graph did not contain application-preview-stage.tsx or
TadazzShowView.tsx. This fixture imports and executes both real components.
They are mandatory in the new source input manifest, together with the actual
Stage adapter, director and native scene renderer.

The previous six-image renderer gallery remains frozen at 19714c98. Its phone,
English, original-family preservation, authored style and no-art control
evidence is reused; those cases are not rerun or promoted to new route claims.

## Executed cases

| Entry | Original Stern round | Captured and opened | Result |
| --- | --- | --- | --- |
| ApplicationPreviewStage | 1 — הכוכבים של שטרן | Preview round 1 PNG | Bounded visual PASS |
| ApplicationPreviewStage | 2 — חוזרים לשורשים | Preview round 2 PNG | Bounded visual PASS |
| ApplicationPreviewStage | 3 — רגעים שלא שוכחים | Preview round 3 PNG | Bounded visual PASS |
| ApplicationPreviewStage | 4 — אתגר המוחות | Preview round 4 PNG | Bounded visual PASS |
| TadazzShowView | 1 — הכוכבים של שטרן | Live round 1 PNG | Bounded visual PASS |
| TadazzShowView | 2 — חוזרים לשורשים | Live round 2 PNG | Bounded visual PASS |
| TadazzShowView | 3 — רגעים שלא שוכחים | Live round 3 PNG | Bounded visual PASS |
| TadazzShowView | 4 — אתגר המוחות | Live round 4 PNG | Bounded visual PASS |
| TadazzShowView | 1 — motion / pause / resume | Motion still opened; timing receipt retained | PASS |

All cases use Chromium at 1920×1080. Eight unchanged PNGs form the paired
entry gallery. The ninth motion still is retained at the original evidence path
and in the raw receipt; another still cannot show motion better than the timing
receipt, so it is not duplicated in the gallery.

The full-frame star/family, tree/medallions, album/photos and bulb/puzzle layers
remain on the left. A single editable Hebrew round badge, title and subtitle
remain on the right. There is no duplicate baked title, darkening veil, new text
glow, copy clipping or text/art overlap in these captures. The actual live entry
also renders its normal small zero-participant indicator at the lower-left
edge, clear of the title and illustration.

## Pause evidence

The real live component receives successive validated extension-state snapshots.
Its existing pause prop reaches the native Stage:

| Phase | Foreground animation advance |
| --- | ---: |
| Running | 183.438 ms |
| Paused | 0 ms |
| Resumed | 183.364 ms |

During the paused interval, the element remained at the same CSS translate
value and the animation playState was paused; data-scene-paused was true.
The native artwork was not regenerated or edited for this follow-up.

## Source and execution integrity

The single finite job finished in 48.357 seconds, used 689,328,128 bytes
(657.4 MiB) peak owned RSS, and returned 0. Nine cases produced nine PNGs.
There were zero runtime errors, blocked requests, failed assertions or reported
geometry findings. The server closed, port 45430 refused connections, and the
fresh browser process scan was empty before the lane was released.

The frontend compiled 3,284 input records; 619 project input records were
checked against exact Git blob IDs. All eight served Stern layers matched their
pinned SHA-256 values. The two entry source files are present in the raw graph,
their bytes match 19714c98, and the source remained clean at that exact commit
before and after execution.

The following unchanged evidence is included in compressed form to avoid
duplicating multi-megabyte plain JSON:

- build-inputs.json.gz — full physical source/input hash inventory.
- build-metafile.json.gz — original esbuild graph, saved before normalization.

The original esbuild metadata key is retained for every source. Only the known
inline-css namespace / .css?inline decoration and the exact terminal JSON type
attribute are normalized to the physical source path. Other virtual source keys
are rejected. The inline CSS/Tailwind bridge was retained from the executed
native harness; JSON attribute normalization is a newly executed evidence-reader
change, not a product change.

See source-receipt.json for raw/compressed hashes, mandatory entry file Git blobs,
compiled JavaScript/CSS hashes, immutable original-reference hashes and the
source/public-asset Git tree equality to frozen 19714c98.

## Controlled input and remaining gates

The authored show is deterministic QA state: exact Hebrew copy from the four
preserved original references, unchanged derived layers, and one existing public
Family question only to satisfy the real authored-show schema. That question is
never rendered. No account or customer game is read or written.

Preview executes its real schema, authored-to-native conversion, timeline,
director and Stage adapter. Live executes real authoredShowToNativeBundleDraft
output, extensionStateEnvelopeSchema, useResolvedShowTheme and TadazzShowView,
including its own director and pause handling. No product module is stubbed.

The actual default socket context stays disconnected with autoConnect:false;
no SocketProvider or connect call is used. Every case recorded no connection,
no outgoing events and an empty event buffer. Browser/server requests allow
only local GET/HEAD.

**NOT RUN:** authenticated room transport, the public digest loader, Show
Preparation, editor persistence, physical devices, Safari/WebKit or deployment.
These screenshots qualify the two actual entry components with controlled
authored state. Independent Quality acceptance and Engineering integration
remain separate.

## Reproduction

Use a clean isolated source worktree at the captured SHA. Do not move the frozen
PR #40 branch or an active integration tree. Reuse the installed dependencies at:

    /mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f/extensions/package.json

The captured command is in resource-receipt.json. It executes the retained
run-native.py finite controller with:

    node native-check.mjs BASELINE_ROOT FROZEN_19714_SOURCE_ROOT \
      19714c98b413c41858447f8d2077eec4293b6abd NEW_OUTPUT_DIR fixture.tsx

Set TADAZZ_QA_REQUIRE_FROM to the dependency package above and
PLAYWRIGHT_BROWSERS_PATH to /mnt/development/tooling/tadazz/ms-playwright.
The controller applies a 240-second / 2-GiB-owned-RSS / 150-MiB-output bound;
the driver binds only 127.0.0.1:45430 and closes its own browser/server.
Respect the team's serial browser reservation before a meaningful rerun.

Raw capture directory:

    /mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/stern-application-entry-v1/native-entry-pass-01/

This evidence-only branch is based on frozen 19714c98. It adds only this new QA
directory and leaves the PR #40 branch, product files and art bytes unchanged.
