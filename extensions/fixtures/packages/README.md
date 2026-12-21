# Portable package developer starter

This directory contains synthetic, exportable examples, not reviewed customer
content. Run executable authoring/build/browser checks on the isolated Linux QA
host according to repository policy. Requirements: Node 24, frozen pnpm workspace
dependencies, and the separately operated networkless builder. Nothing here
enables an installer in production.

From the repository root, use this command prefix:

```sh
node --import ./extensions/node_modules/tsx/dist/loader.mjs extensions/qa/package-authoring.ts
```

1. Append `scaffold /tmp/my-show complete arcade` to create a new directory.
   Choose `theme`, `game`, `complete` or `declarative`, and `arcade`, `cinematic`
   or `playful`. The complete starter includes two games, ten questions and fifty
   answer images per game, a shared background, WAV audio, MP4 and Lottie scenes.
2. Edit `theme/src/entry.tsx`, CSS, theme descriptor and authored game JSON. The
   default component receives `ThemeSDK`. Use the shared SDK components for
   headings, answer cards, input, timer, result fill, joining and media slots;
   supply your own CSS and artwork. `snapshot` is public presentation state,
   `submitAnswer`/`submitEstimation` are bounded intents and `asset` accesses
   declared package assets. The host owns scoring, clocks, media and accounts.
3. Replace synthetic titles, IDs, provenance and rights. Keep all eight locale
   maps. Inventory every file in the manifest, including source/CSS. References
   in JSON, TSX imports and CSS URLs are relative to their declaring file.
4. Append `pack /tmp/my-show /tmp/my-show.tadazz`. This refreshes sizes/hashes,
   validates inventory and refuses overwrite, symlinks or unlisted files. Append
   `validate /tmp/my-show.tadazz` and `inspect /tmp/my-show.tadazz` to check it.
5. Sign into the private staging manager, open **Quizz → Install TADAZZ Package**,
   choose the file, inspect contents and select **Build preview**. The separate
   operator broker must be running. No manual media uploads are necessary.
6. Preview the actual isolated renderer in each declared role and phase. Private
   installation requires successful validation/building, without a separate
   human approval. Optional review uses an independent assigned reviewer and the
   exact digest/revision receipt from the API document; self-review is rejected.
7. Select contents, optionally skip demo games, then install. Fresh game IDs
   avoid overwriting existing quizzes. Skipping a required bundled theme needs
   the explicit Classic option. Select the installed game and start normally.
8. Export the original package or a current saved imported game. Reimport under
   another authorized account to verify portability. Current-game export excludes
   participant data and fails for new media without the original export rights.

CLI automation uses private environment values `TADAZZ_PACKAGE_SERVER` and
`TADAZZ_PACKAGE_TOKEN`; an assigned reviewer may also set
`TADAZZ_PACKAGE_WORKSPACE`. Never paste tokens into packages, URLs or reports.
Commands: `upload FILE`, `build ID`, `status ID`, `preview ID`, `approve ID
REVIEW.json`, `install ID CONTENT_IDS...`, `list`, `rollback ID`, `export ID FILE`.
`preview` returns the authenticated manager deep link, not a credential-bearing
public URL. `fixtures DIR` produces all six examples. `schema FILE` and
`schema-runtime FILE` export JSON schemas; Zod remains the executable contract.

Only pinned React, React DOM, the SDK and relative inventoried modules resolve.
No npm/package scripts, Node imports, computed dynamic imports or remote CSS.
Use normal TSX components and CSS for distinct visual designs. `AnswerCard`,
`AnswerBadge` and `AnswerContent` participate in the shared answer entrance
selected in Studio or `defaultAnswerEntrance`. The same engine handles pause,
reduced motion, replay and late rendering. `AnswerButton`/`SubmitButton` share
single/multiple choice state; `EstimationInput` and `submitEstimation` use the
native numeric input path. The snapshot clock remains authoritative.

Images and WOFF2 can be embedded. `ThemeMedia` reserves a sized slot in your
layout for admitted scene/question media, including video, audio and Lottie.
The trusted host owns actual playback and completion outside the iframe.
`ThemeQuestionDecoration` and `ThemeDecorations` reuse authored decorations.
Declare each role/slot accurately; an explicit `classic` slot requests the
compiled stage. An implemented numeric or media question retains your design.

After installation, open `/studio/theme-builder` and choose the exact installed
family/version to customize it. External themes use the same slots, audio,
shared entrances, declared element properties, global/card/role overrides,
history and publication paths. Use stable `theme:` element IDs with
`ThemeElement` or `useThemeElement` for custom editable artwork. Native semantic
components already carry the Studio canvas selection/editing markers.

See the **Shared presentation SDK** section of `PACKAGE_RUNTIME_API.md` for the
current public components, full scene fields and snapshot version negotiation.
Older installed packages keep their immutable SDK build; build a new source
version to adopt new SDK capabilities.

For starter verification run `pnpm --filter @razzia/extensions exec vitest run src/server/packages/package-runtime.test.ts` in Oracle QA. The dedicated browser
config and broker instructions are in the deployment document. Source examples
and schema outputs are generated from this exact contract, not handwritten hashes.

See `docs/extensions/PACKAGE_RUNTIME_API.md`,
`docs/extensions/PACKAGE_RUNTIME_DEPLOY_ROLLBACK_2026-11-09.md` and
`docs/extensions/PACKAGE_RUNTIME_ACCEPTANCE_2026-11-09.md`.
