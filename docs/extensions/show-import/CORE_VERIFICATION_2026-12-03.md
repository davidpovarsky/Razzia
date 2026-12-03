# Excel import core verification — 3 December 2026

Base revision: `e454102e4e0bebe328b44f3d67094ead0cc02a06`.

- Focused Vitest run at 15:23 UTC: **82 tests passed across five files** (4.39 seconds): new simple workbook 34, advanced workbook 19, locale 11, preflight 6, shared XLSX resource limits 12.
- Coverage includes English/Hebrew workbook → preflight → native quiz/survey conversion, five answers, strict correct-answer indices, quiz/survey inference, unknown/duplicate headers, physical Excel coordinates, formula rejection, ZIP/row limits and advanced fallback prevention.
- Scoped typed Oxlint: **zero warnings and zero errors**, four implementation/new-test files, 233 rules.
- Prettier: all seven checked source/test/document paths conform. Git diff whitespace check: clean.
- Six supplied XLSX files match their generators byte for byte. Every ZIP CRC and XML part was parsed successfully. The advanced JSON matches the workbook after JSON serialization (which omits undefined optional fields).

## Public sample image follow-up

At 15:36 UTC, the advanced workbook and preflight suites passed all 25 focused tests after changing the sample image to the reviewed Royal Quiz backdrop. The original `/media/` path required authentication, so the public example uses the existing `/tadazz-show/` route. The advanced XLSX and JSON fixtures were regenerated together.

## Product contracts

The simple example has three cards: two quizzes (single and multiple correct answers) and one survey. Blank templates intentionally require authored content before import. The advanced example has twelve cards across all eleven supported kinds, including `answerRecap`, and uses the existing reviewed Royal Quiz backdrop at `/tadazz-show/originals/royal-quiz/backdrop.png` (809,860 bytes; SHA-256 `de6b0789fab788d78dae61ea44f490b35500099ee592b5929fcae074ad588f68`). The URL and bytes are admitted by the existing built-in asset registry; no private media, theme bytes or access rules changed.

Simple timers accept integers of at least one second, or `-1` for unlimited. Blank means 20 seconds. Correct answers are entered as 1-based indices and converted once by the canonical native importer; answer positions are preserved.

## Reproduce

From `extensions/`:

```sh
node node_modules/vitest/vitest.mjs run src/core/simple-show-workbook.test.ts src/core/show-workbook.test.ts src/core/show-workbook.locale.test.ts src/core/show-import-preflight.test.ts src/core/xlsx-resource-limits.test.ts
```

From the repository root:

```sh
node node_modules/oxlint/bin/oxlint extensions/src/core/simple-show-sheet.ts extensions/src/core/simple-show-workbook.test.ts extensions/src/core/show-workbook.ts extensions/src/core/show-import-preflight.ts
git diff --check
```

Full build, browser acceptance, runtime asset loading and deployment are owned by integration/release and are not claimed by this report.

## Canonical asset admission follow-up

The full example references the existing Royal Quiz backdrop directly. A copied URL could be publicly reachable while still being unbound in the protected preview asset registry. The canonical URL, image/png delivery, 809,860 bytes and SHA-256 above were verified against source, the candidate and production. Real preview normalization admitted all twelve cards with exact resolution after this substitution. Browser-rendered playback remains a separate acceptance gate. The release operator and packager require and pin these exact canonical bytes.
