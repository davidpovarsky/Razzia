# Answer readability browser checks

The fixture imports the actual cinematic stage, theme registry, theme CSS, and native AnswerButton from the current checkout. It does not use the generated renderer or public demo bundles. Sample data stays inside this QA directory.

## Run

From the repository root, with its installed workspace dependencies:

```sh
PLAYWRIGHT_BROWSERS_PATH=/mnt/development/tooling/tadazz/ms-playwright node extensions/qa/readability/run.mjs
```

The runner owns loopback port 4382, starts and closes its Vite server and Chromium, and writes JSON geometry evidence and screenshots under `.readability-qa/browser-v1/`. Set `READABILITY_RUN` to choose a different output directory. `READABILITY_QUICK=1` limits the theme matrix to Classic, Family Mix-Up, Royal and Retro. `READABILITY_REMAINING=1` selects the original 1.0.0 theme families while retaining the viewport, native button and recap paging checks.

`TADAZZ_READABILITY_SOURCE` can point to an isolated checkout. Workspace aliases must resolve into that checkout; the runner fails if the web package resolves a different extension source. Reports include SHA-256 values for all changed runtime files.

## Assertions

- All 25 registered cinematic theme/version combinations render their actual answer components.
- Short, long, unbroken, Hebrew/RTL, two, three and five-answer cases fit their reserved labels and cards.
- Image captions, failed-image text fallback, question illustrations, survey and quiz results, and round recaps retain content without overlapping answer numbers or result labels.
- Short text cards expose a projection-sized CSS maximum and enlarged numbers. Actual text size is measured from the rendered element after font loading.
- Logical stages remain contained at 390, 1024, 1920 and 2560 viewport widths.
- Native answer buttons wrap long copy at 390, 1024 and 1920 widths while preserving images and results.
- Family recap pages use the real winners and preserve numbering beyond the first five items.

These focused checks complement the real application/native preview, exported renderer and deployment gates owned by the release process.

## Validation on 2026-11-30

- `browser-v3-full`: 282 geometry checks passed, covering all 275 theme scenarios and seven viewport scenarios. The run then stopped on a 2560px screenshot timeout during transient host contention; there were no failed geometry checks or page errors.
- `browser-v4-remaining`: all 122 checks passed after lifting the remaining legacy Retro/Storybook/image-caption limits and Sports badge override. This reran the affected nine original 1.0.0 families, finished all viewport/native checks and verified Family recap paging. No page errors.
- Existing renderer semantics: 73 tests passed across `text-answer-layout`, `approved-theme`, `full-show` and `tadazz-answer-cards`.
- Screenshots inspected: Classic projection, Family Mix-Up projection, Retro 1.0 projection, Family recap page two, narrow native short and unbroken answers.

The combined runs cover 298 distinct scenarios. Raw reports and images are kept in the isolated checkout’s `.readability-qa` evidence directory; the release owner archives them with the integrated release evidence.

## Tooling note

A final targeted lint command returned existing repository style-rule failures (62 on candidate versus 65 on the unchanged base). It is not recorded as a passing lint gate. The newly added recap branch was then given braces and spacing; no broad baseline cleanup was attempted.

Calling `pnpm exec` also unexpectedly triggered dependency reconciliation and existing esbuild postinstall scripts. No package or lock inputs changed. Any changed links inside this isolated worktree were restored from its original dependency receipt and the linkfarm validator was rerun. This incident is disclosed to the release owner, who performs the integrated build using the verified current dependency store. Direct Node CLIs are used for subsequent checks.
