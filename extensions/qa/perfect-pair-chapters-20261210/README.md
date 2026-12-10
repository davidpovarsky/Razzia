# Perfect Pair 1.2 chapter source candidate

## Status

Source candidate for independent native acceptance. No chapter browser gate, physical device check, application build, or deployment has run for this revision.

The actual work is isolated on `design/tadazz-perfect-pair-chapters-494bee86-20261210`, based on `ff2bc4532904dc1a48f69242691602e58c7c5b59`. Engineering ownership is recorded by `msg-5de6f028303a44d3bb06dfa992985b89`; the parent design coordinator confirmed the shared factory hunks. The reporting agent is `agent-3a9d054fbe174d2bbc1e89a4920a318f`, conversation `conv-494bee868b2341258f0a07e37678c247`, run `chat-4a3b5ff63fab44c8834b23fea880042d`.

## Artwork and scope

The owner-provided ZIP contains full-size 1672 × 941 original references for Round 1, “Once Upon a Time,” and Round 4, “Looking Ahead.” The two shipped PNGs are **generated title-free derivatives**, not pixel-identical originals. The exact original hashes, ZIP metadata, prompts, output hashes, tool runtime and manual artwork review are retained in `artwork-provenance.json` and the two prompt files.

Only lettering intended to become live text was requested for removal. The native scene renders the customer title and subtitle as editable DOM in the original plaque regions. Round 1 also has a localized round label in its existing upper plaque. Round 4 has no invented round label.

Round 2 and Round 3 are explicit source gaps: the available storyboard crops are 324 × 223 and 322 × 225. They are not upscaled, generated replacements are not substituted, and those rounds retain the existing default theme.

## Existing native contracts

- A new exact `perfect-pair@1.2.0` definition is appended. Saved 1.0 and 1.1 definitions, original opening/cover pins, audio, permissions and other slot defaults remain intact.
- Only new Perfect Pair factory shows select 1.2. Only its Round 1 and Round 4 transition cards receive the registered `interlude` variant IDs. Existing customer shows are not migrated or rewritten.
- This is an **intentional card-local template selection**, not a derived default. Existing show/role/card precedence stays unchanged: the explicit card variant replaces a game-wide slot source; later permitted card-local custom sources retain their normal precedence.
- No background URL is authored into factory cards. The existing schema and native converter preserve exact-version scoped choices despite newly generated native scene IDs and exported card keys. Another selected theme/version makes the choice dormant; switching back restores it.
- Explicit customer card backgrounds, resolved custom media, fills, treatments and background element overrides retain the generic native text path. Selection uses the actual painted backdrop and resolved variant, including URL origin/query/fragment identity. It does not infer scene IDs, titles, or round numbers at runtime.
- The native backdrop remains the only background painter. `ThemeSceneText` admits the two exact registered variant/source combinations and delegates their text composition. Other interludes keep their existing behavior.
- The chapter marker changes only interlude entrance keyframes through the existing motion controller. It retains the native 1310 ms duration and 220 ms delay, pause/replay/cancel/reduced-motion behavior, and adds no independent clock or timers.
- Generic interludes remain on the canonical 1920 × 1080 native surface. This candidate does not opt chapter cards into the separate question/results/instructions portrait work.

## Verification prepared

The new focused tests exercise the actual registry, definition schema, authored/native conversion, exact asset SHA-256/dimensions, scope persistence, version/theme switching, effective role inheritance, explicit source precedence, and relative/absolute asset identity. The existing approved-theme registry and celebration-cover tests retain their historical assertions with the single added 1.2 revision/new-show selection reflected.

Prepared focused files:

- `src/core/show-themes/perfect-pair-chapters.test.ts`
- `src/presentation/perfect-pair-chapters/chapter-layout.test.ts`
- `src/core/show-themes/approved-themes.test.ts`
- `src/core/show-themes/celebration-cover-art.test.ts`

They require the real extension Vitest configuration bound to this source tree. The sparse source-only tree deliberately has no dependency installation or copied full application. A later coordinated native gate must compile the real chapter source, preserve the actual theme/authoring/director path, and capture both variants in Chromium and WebKit, EN/LTR and HE/RTL, desktop/tablet/phone/projector, short/long customer copy, authored background controls, and native pause/replay/reduced-motion. Existing frozen E17 application output predates these shared source edits and cannot qualify this candidate.

All native screenshots, video and independent acceptance are still pending.
