# Razzia · מפת קוד וקטלוג מאגר

<!-- code-atlas-live-sync-20261221 -->
## קטלוג חי לענף הנוכחי (`codex/tadazz-editor-hebrew-20261118`)

- **מאגר:** `davidpovarsky/Razzia` · **ענף:** `codex/tadazz-editor-hebrew-20261118` · **בסיס מסונכרן:** `7ccd71a8cb20` · **תאריך סנכרון:** `2026-12-21`
- **סה״כ נתיבים במעקב (אחרי ניקיון):** `2,459` · **תיקיות קוד:** `166`
- **קבצי הקטלוג החי:** [תיקיות מימוש](.github/code-atlas/current/MODULES.md) · [עץ מלא](.github/code-atlas/current/TREE.txt) · [מפתח נתיבים](.github/code-atlas/current/paths.tsv) · [הצהרות קוד](.github/code-atlas/current/symbols.tsv)
- **כללי נקיות וראיות:** [`EVIDENCE_ARCHIVE.md`](EVIDENCE_ARCHIVE.md) · [`.github/workflows/evidence-hygiene-guard.yml`](.github/workflows/evidence-hygiene-guard.yml)

### עץ ברמה העליונה (codex/tadazz-editor-hebrew-20261118)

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
  TZILA_FIVE_OPTION_ACCEPTANCE.md
  assets/  (10)
  compose.yml
  docker/  (2)
  docs/  (573)
  extensions/  (1200)
  oxlint.config.ts
  package.json
  packages/  (598)
  pnpm-lock.yaml
  pnpm-workspace.yaml
  scripts/  (27)
  tsconfig.json
  vitest.config.ts
```

### התפלגות נתיבים (codex/tadazz-editor-hebrew-20261118)

| סוג משוער | כמות | דוגמאות |
|---|---:|---|
| מימוש | 638 | `.agents/skills/tadazz-theme-creator/scripts/validate_theme.py` · `docs/design-reference/handoff-20261110/existing-implementation/ReferenceCanvas.tsx` |
| משאבים ונכסים | 608 | `.agents/skills/tadazz-theme-creator/assets/theme-template/example.json` · `.dockerignore` |
| מסכים וממשק | 481 | `docs/design-reference/handoff-20261110/existing-implementation/SitePreview.tsx` · `docs/design-reference/handoff-20261110/existing-implementation/components/HoverDevTiltCard.tsx` |
| בדיקות | 317 | `.agents/skills/tadazz-theme-creator/tests/test_validate_theme.py` · `docs/extensions/qa-evidence/show-ui-20261115/qa-native-v2.spec.ts` |
| שירותים וליבה | 195 | `.agents/skills/tadazz-theme-creator/assets/theme-template/client-brief.example.json` · `docs/extensions/package-runtime-evidence/SHA256SUMS` |
| תיעוד | 149 | `.agents/skills/tadazz-theme-creator/SKILL.md` · `.agents/skills/tadazz-theme-creator/references/installation.md` |
| מודלים וחוזים | 44 | `.agents/skills/tadazz-theme-creator/assets/theme-template/theme-manifest.schema.json` · `docs/extensions/plans/editor-hebrew-20261118/private-font-build/types.log.raw.gz` |
| בנייה וכלים | 27 | `.agents/skills/tadazz-theme-creator/agents/openai.yaml` · `.github/CONTRIBUTING.md` |
<!-- /code-atlas-live-sync-20261221 -->

## לפני כתיבה ובדיקות

1. בדקו את הענף ואת השינויים המקומיים (`git status --short --branch` ו־`git rev-parse HEAD`).
2. קראו את `AGENTS.md` / `CLAUDE.md` ואת `EVIDENCE_ARCHIVE.md` לפני הוספת קבצים.
3. שמרו על הפרדת Upstream/Downstream; אל תשמרו ראיות, לוגים או `.xcresult` בתוך המאגר (שמרו תחת `/mnt/development/projects/agent-evidence/Razzia/` או `.reports/`).
4. ודאו שכל קובץ קוד חדש רשום ב־`Package.swift` / `.xcodeproj` / מניפסט הבנייה המתאים.
