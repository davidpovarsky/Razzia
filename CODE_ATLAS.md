# Razzia · מפת קוד וקטלוג מאגר

<!-- code-atlas-live-sync-20261221 -->
## קטלוג חי לענף הנוכחי (`codex/tadazz-unified-final-20261123`)

- **מאגר:** `davidpovarsky/Razzia` · **ענף:** `codex/tadazz-unified-final-20261123` · **בסיס מסונכרן:** `90c839df5a73` · **תאריך סנכרון:** `2026-12-21`
- **סה״כ נתיבים במעקב (אחרי ניקיון):** `3,175` · **תיקיות קוד:** `213`
- **קבצי הקטלוג החי:** [תיקיות מימוש](.github/code-atlas/current/MODULES.md) · [עץ מלא](.github/code-atlas/current/TREE.txt) · [מפתח נתיבים](.github/code-atlas/current/paths.tsv) · [הצהרות קוד](.github/code-atlas/current/symbols.tsv)
- **כללי נקיות וראיות:** [`EVIDENCE_ARCHIVE.md`](EVIDENCE_ARCHIVE.md) · [`.github/workflows/evidence-hygiene-guard.yml`](.github/workflows/evidence-hygiene-guard.yml)

### עץ ברמה העליונה (codex/tadazz-unified-final-20261123)

```text
  .agents/  (11)
  .dockerignore
  .env.example
  .eslintignore
  .github/  (15)
  .gitignore
  .prettierignore
  .prettierrc.json
  .vscode/  (2)
  AGENTS.md
  CLAUDE.md
  Dockerfile
  EVIDENCE_ARCHIVE.md
  GEMINI.md
  LICENSE
  README.md
  TADAZZ_LICENSE.md
  TZILA_FIVE_OPTION_ACCEPTANCE.md
  assets/  (10)
  compose.yml
  docker/  (2)
  docs/  (804)
  extensions/  (1460)
  oxlint.config.ts
  package.json
  packages/  (821)
  pnpm-lock.yaml
  pnpm-workspace.yaml
  scripts/  (28)
  tsconfig.json
  vitest.config.ts
```

### התפלגות נתיבים (codex/tadazz-unified-final-20261123)

| סוג משוער | כמות | דוגמאות |
|---|---:|---|
| משאבים ונכסים | 970 | `.agents/skills/tadazz-theme-creator/assets/theme-template/example.json` · `.dockerignore` |
| מימוש | 772 | `.agents/skills/tadazz-theme-creator/scripts/validate_theme.py` · `docs/design-reference/handoff-20261110/existing-implementation/ReferenceCanvas.tsx` |
| מסכים וממשק | 560 | `docs/design-reference/handoff-20261110/existing-implementation/SitePreview.tsx` · `docs/design-reference/handoff-20261110/existing-implementation/components/HoverDevTiltCard.tsx` |
| בדיקות | 382 | `.agents/skills/tadazz-theme-creator/tests/test_validate_theme.py` · `docs/extensions/plans/editor-hebrew-20261118/native-he-scenes.fixture.test.ts` |
| שירותים וליבה | 256 | `.agents/skills/tadazz-theme-creator/assets/theme-template/client-brief.example.json` · `docs/extensions/package-runtime-evidence/SHA256SUMS` |
| תיעוד | 156 | `.agents/skills/tadazz-theme-creator/SKILL.md` · `.agents/skills/tadazz-theme-creator/references/installation.md` |
| מודלים וחוזים | 52 | `.agents/skills/tadazz-theme-creator/assets/theme-template/theme-manifest.schema.json` · `docs/extensions/plans/editor-hebrew-20261118/media-picker-audio/types.log.raw.gz` |
| בנייה וכלים | 27 | `.agents/skills/tadazz-theme-creator/agents/openai.yaml` · `.github/CONTRIBUTING.md` |
<!-- /code-atlas-live-sync-20261221 -->

## לפני כתיבה ובדיקות

1. בדקו את הענף ואת השינויים המקומיים (`git status --short --branch` ו־`git rev-parse HEAD`).
2. קראו את `AGENTS.md` / `CLAUDE.md` ואת `EVIDENCE_ARCHIVE.md` לפני הוספת קבצים.
3. שמרו על הפרדת Upstream/Downstream; אל תשמרו ראיות, לוגים או `.xcresult` בתוך המאגר (שמרו תחת `/mnt/development/projects/agent-evidence/Razzia/` או `.reports/`).
4. ודאו שכל קובץ קוד חדש רשום ב־`Package.swift` / `.xcodeproj` / מניפסט הבנייה המתאים.
