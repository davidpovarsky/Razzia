# Stern native visual acceptance gallery

This is a small, frozen **QA-only** gallery for independent Quality review. It contains actual source-renderer screenshots, not a proposed product design or a replacement renderer.

## Source and review status

- Product source: `5a3a4c0f8e29ae80a13fa10c2d1f5f0bc91fb8f4`.
- Native routing parent: `07f7f3ae6e8bc01c24efee5ed54147d4b5653e39`.
- Selected assets-only commit: `e4d545c46b313ecb1f60eaff848b299779a50de1`.
- This QA commit adds only this evidence directory. It changes no product behavior.
- Every included image was opened after capture. The four corrected round screens and two phone screens are ready for independent acceptance; no deployment or customer game update is claimed.

Open `index.html` directly. It is a self-contained local gallery with relative links and no remote dependencies. PNG links open the original full-size image bytes. No browser runtime or build is required to review it.

## Included evidence

| File | Actual capture | Theme / viewport |
|---|---|---|
| images/round-01-projector.png | native-pass-03 | Family Mix-Up, HE, 1920×1080 |
| images/round-02-projector.png | native-pass-04-r2, sealed bundle replay | Family Mix-Up, HE, 1920×1080 |
| images/round-03-projector.png | native-pass-03 | Through the Years, HE, 1920×1080 |
| images/round-04-projector.png | native-pass-03 | Tadazz Classic, HE, 1920×1080 |
| images/round-01-phone.png | native-pass-03 | Family Mix-Up, HE, 390×844 |
| images/round-04-phone.png | native-pass-03 | Family Mix-Up, HE, 390×844 |
| motion-receipt.json | native-pass-03 | Actual live running / paused / resumed timeline |
| gallery-manifest.json | Frozen extraction receipt | Source, file hashes, dimensions and report provenance |

The screenshot bytes are copied exactly, without resizing or editing. The gallery does not include all raw captures. The full evidence retains English phone, 320px phone, authored edit preservation, long text, iPad viewports, reduced motion, Preview paused and no-art controls, with exact source versions.

## Source behavior verified

The native stage propagates `livePlayback.paused` to the existing paused attribute, with the existing scene snapshot as fallback. The real foreground animation advanced 200.01ms while running, 0ms while paused, and 183.33ms after resuming. The pause also preserved the exact translate value.

Scoped illustrated-interim CSS removes only the older generic native veil/blur for admitted full-frame art. It restores original backdrop lighting. The Classic no-art control PNG is byte-identical to its earlier capture: `835599a89649109c5a51e1ca90c6fc90e5cf5b84a7363ae2292c18dc49d33fa7`.

At native stage container widths of 480px or less, the live round label/subtitle enlarge and receive more room. Actual 390px phone subtitle text increased from approximately 13px to 19.5px. The 320px subtitle is approximately 16px. The full-frame image bounds remained unchanged. Explicit user-authored text font sizes and color override the responsive defaults.

## Native route and provenance

The fixture uses production NativeClassicScene, ShowThemeScope, theme resolution, supported card-background schema, editable element styles and TadazzV4StageAdapter. It executes actual planTransition/runSteps through the real post-wipe transition. It imports production CSS/Tailwind/font paths and preserves native shadow style bridging. The scene content is controlled QA data; no account/customer data or write endpoint is used.

All final gallery images use product source 5a3a4c0f. Pass-03 compiled it once. Pass-04 verified the same sealed JavaScript and CSS hashes before serving Round 2, with **zero compiler invocations**:

- JavaScript: `c6f6960c0bb497ee7734254947d897a1f973e0e748fcf092a9aa80ddbb8e2d3e`
- CSS: `4f3e6f1c28f99ca3713235e2eff4f03d949ed2a8eec59c992e6978dbe835ff9a`

The original four flat approvals are preserved unchanged. The separate backplate/foreground PNGs are derived edits, with their selected versions, SHA256 and dimensions in `packages/web/public/tadazz-show/stern-interims/asset-provenance.json`. Exact generation prompts, all selected versions and original PNGs remain in the host evidence directory below. The native theme's current fonts and editable badge/copy remain in use; this is not a claim of pixel-identical baked typography.

## Preserved historical evidence

Host: `host_d9371d7904a92eba`.

Full native evidence:
`/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/stern-native-capture-v1/`.

Original and derived art evidence:
`/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/stern-art-layers-v1/`.

- Pass-01, e4d545c4: retained rejected fixture slot-media contract and valid no-art controls. Failure record, not acceptance.
- Pass-02, e4d545c4: actual supported background contract; 16 cases / 18 PNGs. Visual review found scrim, phone-copy and live-pause defects. Older images are not presented here as corrected results.
- Pass-03, 5a3a4c0f: 10 targeted cases / 12 PNGs; 42.126 seconds; peak owned RSS 552,574,976 bytes. Zero case failures/findings/page or asset errors. All 12 images opened.
- Pass-04-r2, 5a3a4c0f: one corrected Round 2 capture using the sealed pass-03 bundle; 6.299 seconds; peak owned RSS 156,127,232 bytes. Zero compiler invocations or capture errors. PNG opened.
- `STERN_NATIVE_HANDOFF.md` and `visual-review-pass-03.json` record implementation review, source chain and acceptance limits. Original raw reports remain unchanged.

Reproduction harness and exact hashes are retained under the native evidence's `harness/` and `fixture-revision-03.json`. Replaying the original command requires a clean checkout at product source 5a3a4c0f, as that command intentionally rejects a different HEAD. This later QA-only commit does not change the compiled product source.

## Acceptance boundaries

Phone images preserve the complete original 16:9 stage in a centered wide band; this is not a portrait gameplay redesign. Desktop/iPad dimensions are browser viewport captures, not physical device or Safari results. The fixture is not the complete authenticated Show Preparation or a deployed customer game. Independent Quality acceptance and Engineering merge/deployment remain pending.
