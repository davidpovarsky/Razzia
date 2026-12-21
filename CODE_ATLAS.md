# Razzia · מפת קוד וקטלוג מאגר

<!-- code-atlas-live-sync-20261221 -->
## קטלוג חי לענף הנוכחי (`design/tadazz-package-consent-brand-recovery-20261211-a98c060f`)

- **מאגר:** `davidpovarsky/Razzia` · **ענף:** `design/tadazz-package-consent-brand-recovery-20261211-a98c060f` · **בסיס מסונכרן:** `4eb7f4ba1284` · **תאריך סנכרון:** `2026-12-21`
- **סה״כ נתיבים במעקב (אחרי ניקיון):** `5,893` · **תיקיות קוד:** `320`
- **קבצי הקטלוג החי:** [תיקיות מימוש](.github/code-atlas/current/MODULES.md) · [עץ מלא](.github/code-atlas/current/TREE.txt) · [מפתח נתיבים](.github/code-atlas/current/paths.tsv) · [הצהרות קוד](.github/code-atlas/current/symbols.tsv)
- **כללי נקיות וראיות:** [`EVIDENCE_ARCHIVE.md`](EVIDENCE_ARCHIVE.md) · [`.github/workflows/evidence-hygiene-guard.yml`](.github/workflows/evidence-hygiene-guard.yml)

### עץ ברמה העליונה (design/tadazz-package-consent-brand-recovery-20261211-a98c060f)

```text
  .agents/  (11)
  .dockerignore
  .env.example
  .eslintignore
  .github/  (21)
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
  docs/  (962)
  extensions/  (3341)
  oxlint.config.ts
  package.json
  packages/  (1365)
  pnpm-lock.yaml
  pnpm-workspace.yaml
  scripts/  (124)
  services/  (30)
  tsconfig.json
  vitest.config.ts
```

### התפלגות נתיבים (design/tadazz-package-consent-brand-recovery-20261211-a98c060f)

| סוג משוער | כמות | דוגמאות |
|---|---:|---|
| משאבים ונכסים | 2162 | `.agents/skills/tadazz-theme-creator/assets/theme-template/example.json` · `.dockerignore` |
| מימוש | 1300 | `.agents/skills/tadazz-theme-creator/scripts/validate_theme.py` · `docs/activity-intelligence/evidence/account-wal-lock-reproduction.py` |
| מסכים וממשק | 999 | `docs/activity-intelligence/evidence/cloud-v5-journey-synthetic-owned-preview.png` · `docs/activity-intelligence/evidence/journey-verified-synthetic-owned-preview.png` |
| בדיקות | 619 | `.agents/skills/tadazz-theme-creator/tests/test_validate_theme.py` · `docs/extensions/plans/editor-hebrew-20261118/native-he-scenes.fixture.test.ts` |
| שירותים וליבה | 402 | `.agents/skills/tadazz-theme-creator/assets/theme-template/client-brief.example.json` · `docs/activity-intelligence/evidence/cloud-v5-timeline-synthetic-retained-client-timeline.png` |
| תיעוד | 295 | `.agents/skills/tadazz-theme-creator/SKILL.md` · `.agents/skills/tadazz-theme-creator/references/installation.md` |
| מודלים וחוזים | 80 | `.agents/skills/tadazz-theme-creator/assets/theme-template/theme-manifest.schema.json` · `docs/extensions/plans/editor-hebrew-20261118/media-picker-audio/types.log.raw.gz` |
| בנייה וכלים | 36 | `.agents/skills/tadazz-theme-creator/agents/openai.yaml` · `.github/CONTRIBUTING.md` |
<!-- /code-atlas-live-sync-20261221 -->

## לפני כתיבה ובדיקות

1. בדקו את הענף ואת השינויים המקומיים (`git status --short --branch` ו־`git rev-parse HEAD`).
2. קראו את `AGENTS.md` / `CLAUDE.md` ואת `EVIDENCE_ARCHIVE.md` לפני הוספת קבצים.
3. שמרו על הפרדת Upstream/Downstream; אל תשמרו ראיות, לוגים או `.xcresult` בתוך המאגר (שמרו תחת `/mnt/development/projects/agent-evidence/Razzia/` או `.reports/`).
4. ודאו שכל קובץ קוד חדש רשום ב־`Package.swift` / `.xcodeproj` / מניפסט הבנייה המתאים.
