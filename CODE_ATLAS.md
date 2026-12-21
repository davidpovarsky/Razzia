# Razzia · מפת קוד וקטלוג מאגר

<!-- code-atlas-live-sync-20261221 -->
## קטלוג חי לענף הנוכחי (`recovery/tadazz-source-review-c35-20261212-45bfb9f5`)

- **מאגר:** `davidpovarsky/Razzia` · **ענף:** `recovery/tadazz-source-review-c35-20261212-45bfb9f5` · **בסיס מסונכרן:** `f42df8cdd9c2` · **תאריך סנכרון:** `2026-12-21`
- **סה״כ נתיבים במעקב (אחרי ניקיון):** `6,028` · **תיקיות קוד:** `323`
- **קבצי הקטלוג החי:** [תיקיות מימוש](.github/code-atlas/current/MODULES.md) · [עץ מלא](.github/code-atlas/current/TREE.txt) · [מפתח נתיבים](.github/code-atlas/current/paths.tsv) · [הצהרות קוד](.github/code-atlas/current/symbols.tsv)
- **כללי נקיות וראיות:** [`EVIDENCE_ARCHIVE.md`](EVIDENCE_ARCHIVE.md) · [`.github/workflows/evidence-hygiene-guard.yml`](.github/workflows/evidence-hygiene-guard.yml)

### עץ ברמה העליונה (recovery/tadazz-source-review-c35-20261212-45bfb9f5)

```text
  .agents/  (11)
  .dockerignore
  .env.example
  .eslintignore
  .github/  (26)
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
  deploy/  (3)
  docker/  (2)
  docs/  (981)
  extensions/  (3407)
  oxlint.config.ts
  package.json
  packages/  (1377)
  pnpm-lock.yaml
  pnpm-workspace.yaml
  scripts/  (138)
  services/  (49)
  tsconfig.json
  vitest.config.ts
```

### התפלגות נתיבים (recovery/tadazz-source-review-c35-20261212-45bfb9f5)

| סוג משוער | כמות | דוגמאות |
|---|---:|---|
| משאבים ונכסים | 2192 | `.agents/skills/tadazz-theme-creator/assets/theme-template/example.json` · `.dockerignore` |
| מימוש | 1330 | `.agents/skills/tadazz-theme-creator/scripts/validate_theme.py` · `docs/activity-intelligence/evidence/account-wal-lock-reproduction.py` |
| מסכים וממשק | 1009 | `docs/activity-intelligence/evidence/cloud-v5-journey-synthetic-owned-preview.png` · `docs/activity-intelligence/evidence/journey-verified-synthetic-owned-preview.png` |
| בדיקות | 640 | `.agents/skills/tadazz-theme-creator/tests/test_validate_theme.py` · `docs/extensions/plans/editor-hebrew-20261118/native-he-scenes.fixture.test.ts` |
| שירותים וליבה | 431 | `.agents/skills/tadazz-theme-creator/assets/theme-template/client-brief.example.json` · `docs/activity-intelligence/evidence/cloud-v5-timeline-synthetic-retained-client-timeline.png` |
| תיעוד | 301 | `.agents/skills/tadazz-theme-creator/SKILL.md` · `.agents/skills/tadazz-theme-creator/references/installation.md` |
| מודלים וחוזים | 84 | `.agents/skills/tadazz-theme-creator/assets/theme-template/theme-manifest.schema.json` · `docs/extensions/plans/editor-hebrew-20261118/media-picker-audio/types.log.raw.gz` |
| בנייה וכלים | 41 | `.agents/skills/tadazz-theme-creator/agents/openai.yaml` · `.github/CONTRIBUTING.md` |
<!-- /code-atlas-live-sync-20261221 -->

## לפני כתיבה ובדיקות

1. בדקו את הענף ואת השינויים המקומיים (`git status --short --branch` ו־`git rev-parse HEAD`).
2. קראו את `AGENTS.md` / `CLAUDE.md` ואת `EVIDENCE_ARCHIVE.md` לפני הוספת קבצים.
3. שמרו על הפרדת Upstream/Downstream; אל תשמרו ראיות, לוגים או `.xcresult` בתוך המאגר (שמרו תחת `/mnt/development/projects/agent-evidence/Razzia/` או `.reports/`).
4. ודאו שכל קובץ קוד חדש רשום ב־`Package.swift` / `.xcodeproj` / מניפסט הבנייה המתאים.
