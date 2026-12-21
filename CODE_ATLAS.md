# Tadazz · מערכת משחקים

<!-- code-atlas-live-sync-20261221 -->
## קטלוג חי לענף הנוכחי (`integration/tadazz-next-staff-party-qa-final-20261215`)

- **מאגר:** `davidpovarsky/Razzia` · **ענף:** `integration/tadazz-next-staff-party-qa-final-20261215` · **בסיס מסונכרן:** `0e5df0e4d6e6` · **תאריך סנכרון:** `2026-12-21`
- **סה״כ נתיבים במעקב (אחרי ניקיון):** `6,161` · **תיקיות קוד:** `323`
- **קבצי הקטלוג החי:** [תיקיות מימוש](.github/code-atlas/current/MODULES.md) · [עץ מלא](.github/code-atlas/current/TREE.txt) · [מפתח נתיבים](.github/code-atlas/current/paths.tsv) · [הצהרות קוד](.github/code-atlas/current/symbols.tsv)
- **כללי נקיות וראיות:** [`EVIDENCE_ARCHIVE.md`](EVIDENCE_ARCHIVE.md) · [`.github/workflows/evidence-hygiene-guard.yml`](.github/workflows/evidence-hygiene-guard.yml)

### עץ ברמה העליונה (integration/tadazz-next-staff-party-qa-final-20261215)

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
  CODE_ATLAS.md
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
  extensions/  (3512)
  oxlint.config.ts
  package.json
  packages/  (1403)
  pnpm-lock.yaml
  pnpm-workspace.yaml
  scripts/  (139)
  services/  (49)
  tsconfig.json
  vitest.config.ts
```

### התפלגות נתיבים (integration/tadazz-next-staff-party-qa-final-20261215)

| סוג משוער | כמות | דוגמאות |
|---|---:|---|
| משאבים ונכסים | 2280 | `.agents/skills/tadazz-theme-creator/assets/theme-template/example.json` · `.dockerignore` |
| מימוש | 1343 | `.agents/skills/tadazz-theme-creator/scripts/validate_theme.py` · `docs/activity-intelligence/evidence/account-wal-lock-reproduction.py` |
| מסכים וממשק | 1022 | `docs/activity-intelligence/evidence/cloud-v5-journey-synthetic-owned-preview.png` · `docs/activity-intelligence/evidence/journey-verified-synthetic-owned-preview.png` |
| בדיקות | 644 | `.agents/skills/tadazz-theme-creator/tests/test_validate_theme.py` · `docs/extensions/plans/editor-hebrew-20261118/native-he-scenes.fixture.test.ts` |
| שירותים וליבה | 432 | `.agents/skills/tadazz-theme-creator/assets/theme-template/client-brief.example.json` · `docs/activity-intelligence/evidence/cloud-v5-timeline-synthetic-retained-client-timeline.png` |
| תיעוד | 315 | `.agents/skills/tadazz-theme-creator/SKILL.md` · `.agents/skills/tadazz-theme-creator/references/installation.md` |
| מודלים וחוזים | 84 | `.agents/skills/tadazz-theme-creator/assets/theme-template/theme-manifest.schema.json` · `docs/extensions/plans/editor-hebrew-20261118/media-picker-audio/types.log.raw.gz` |
| בנייה וכלים | 41 | `.agents/skills/tadazz-theme-creator/agents/openai.yaml` · `.github/CONTRIBUTING.md` |
<!-- /code-atlas-live-sync-20261221 -->

[תיקיות מימוש](.github/code-atlas/MODULES.md) · [עץ מלא](.github/code-atlas/TREE.txt) · [מפתח נתיבים](.github/code-atlas/paths.tsv) · [הצהרות נבחרות](.github/code-atlas/symbols.tsv)

**בחירת גרסה** · המדריך להלן מתייחס לענף ברירת המחדל `main`. לפני עריכה השוו את ענף העבודה ואת מזהה הגרסה. המפה מתעדת את מבנה הפרויקט ואינה מעניקה הרשאות כתיבה.

מדריכים נוספים למבנים אחרים באותו מאגר

- [`codex/tadazz-design-system-20261110` · 8a43c99c65](.github/code-atlas/product/GUIDE.md)

**davidpovarsky/Razzia** · [עץ הגרסה](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/) · 343 נתיבים

`main` · `be7855d1c2693689a8ef1ba736b5d896702ec259`

מקור ההשוואה — [Ralex91/Razzia](https://github.com/Ralex91/Razzia/tree/d739ddbce91826af7f1adff61c277b4894ee5f0c) · d739ddbce91826af7f1adff61c277b4894ee5f0c

## משימה לדוגמה · שינוי שדה בשאלון

| תפקיד       | מקום בעץ                                                                                                                                                           | דוגמה או הצהרה                                                                                                                                                                       | השוואת הדוגמה     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| טיפוסים     | [`packages/common/src/types`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/common/src/types)                     | [`packages/common/src/types/auth.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/common/src/types/auth.ts)                       | זהה למקור         |
| אימות       | [`packages/common/src/validators`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/common/src/validators)           | [`packages/common/src/validators/auth.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/common/src/validators/auth.ts)             | נתיב משותף שהשתנה |
| עריכת שאלות | [`packages/web/src/features/questions`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/features/questions) | [`packages/web/src/features/questions/index.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/features/questions/index.ts) | נתיב משותף שהשתנה |
| בדיקות עורך | [`packages/e2e/tests/editor.spec.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/e2e/tests/editor.spec.ts)     | ↩                                                                                                                                                                                    | נתיב משותף שהשתנה |

הרחבות Tadazz נמצאות בענף העבודה. שמרו כאן את מבנה הליבה המקורית. בדקו שאלון קיים ושדה חסר.

## איפה משלבים שינוי

| תפקיד  | מקום בעץ                                                                                                                                                 | דוגמה או הצהרה                                                                                                                                                                 | השוואת הדוגמה     |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| תקשורת | [`packages/socket`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket)                               | [`packages/socket/rolldown.config.js`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/rolldown.config.js)               | זהה למקור         |
| משחק   | [`packages/web/src/features/game`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/features/game) | [`packages/web/src/features/game/queries.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/features/game/queries.ts) | נתיב משותף שהשתנה |
| רכיבים | [`packages/web/src/components`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/components)       | [`packages/web/src/components/Card.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/components/Card.tsx)           | נתיב משותף שהשתנה |
| עמודים | [`packages/web/src/pages`](https://github.com/davidpovarsky/Razzia/tree/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/pages)                 | [`packages/web/src/pages/__root.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/pages/__root.tsx)                 | נתיב משותף שהשתנה |

הטבלה מתארת סדר בדיקה מומלץ. הדוגמאות בתיקיות הן נקודות עיון. התאימו את השינוי למחלקה או לממשק הקיימים לאחר בדיקת הקריאות והבעלות.

## לפני כתיבה ובדיקות

1. בדקו את הענף ואת השינויים המקומיים. קראו את הוראות המאגר והוראות התיקיות החלות על הקובץ.
2. השוו את שורות היעד למקור ולהיסטוריה. שמרו את קוד המקור ואת החוזים הקיימים. הרחבה מקומית שייכת לשכבת הפורק. נתיב חדש או שונה אינו הוכחת בעלות.
3. ודאו שהקובץ נכלל ביעד, בחבילה או ברישום הנכון. [`package.json`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/package.json) · [`packages/e2e/package.json`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/e2e/package.json) · [`packages/web/package.json`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/package.json) · [`packages/common/package.json`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/common/package.json) · [`packages/socket/package.json`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/package.json)
4. התחילו בבדיקה הקרובה לפעולה, שחזרו את המקרה המקורי והוסיפו מקרה גבול. [`packages/e2e/tests/editor.spec.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/e2e/tests/editor.spec.ts) · [`packages/socket/src/api/api.test.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/api/api.test.ts) · [`packages/web/src/lib/session.test.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/lib/session.test.ts) · [`packages/web/src/locales/ranks.test.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/locales/ranks.test.ts) · [`packages/socket/src/utils/utils.test.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/utils/utils.test.ts)
5. ודאו שההפרש כולל רק את השינוי שלכם. תעדו גרסה, קבצים ובדיקות בפועל.

```sh
git status --short --branch
git rev-parse HEAD
git log -5 --oneline -- "packages/common/src/types"
git diff --check
```

## עץ ברמה העליונה

```text
  .github/  (14)
  .vscode/  (2)
  docker/  (2)
  docs/  (8)
  package.json
  packages/  (301)
```

## אינדקס לפי שמות ונתיבים

| סוג משוער      | כמות | דוגמאות                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| בנייה וכלים    |   15 | [`compose.yml`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/compose.yml) · [`package.json`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/package.json)                                                                                                                                                     |
| מימוש נוסף     |   58 | [`packages/socket/rolldown.config.js`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/rolldown.config.js) · [`packages/socket/src/env.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/env.ts)                                                                           |
| בדיקות         |   35 | [`packages/e2e/tests/flow.spec.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/e2e/tests/flow.spec.ts) · [`packages/e2e/tests/game.spec.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/e2e/tests/game.spec.ts)                                                                       |
| מודלים וחוזים  |    6 | [`packages/common/src/types/auth.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/common/src/types/auth.ts) · [`packages/socket/src/handlers/types.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/handlers/types.ts)                                                       |
| שירותים וגישור |   20 | [`packages/web/src/lib/api.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/lib/api.ts) · [`packages/socket/src/api/index.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/api/index.ts)                                                                             |
| ניווט ופעולות  |    5 | [`packages/socket/src/api/routes/auth.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/api/routes/auth.ts) · [`packages/socket/src/api/routes/games.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/socket/src/api/routes/games.ts)                                         |
| מסכים ותצוגה   |   14 | [`packages/web/src/pages/__root.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/pages/__root.tsx) · [`packages/web/src/hooks/useFullscreen.ts`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/hooks/useFullscreen.ts)                                                   |
| רכיבי ממשק     |   79 | [`packages/web/src/components/Card.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/components/Card.tsx) · [`packages/web/src/components/Input.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/components/Input.tsx)                                                 |
| מצב ובקרים     |   15 | [`packages/web/src/features/game/stores/player.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/features/game/stores/player.tsx) · [`packages/web/src/features/game/stores/manager.tsx`](https://github.com/davidpovarsky/Razzia/blob/be7855d1c2693689a8ef1ba736b5d896702ec259/packages/web/src/features/game/stores/manager.tsx) |

העץ משקף את גרסת המקור שלפני הוספת המדריך. הסיווג האוטומטי הוא כלי איתור. סימוני ההצהרות נלקחו מסריקה טקסטואלית של קובצי מפתח לפי מזהה Git. היקף הבדיקות במדריך הוא המלצה בלבד.
