# Tadazz · מערכת משחקים

[חזרה למפת המאגר](../../../CODE_ATLAS.md) · [תיקיות מימוש](MODULES.md) · [עץ מלא](TREE.txt) · [מפתח נתיבים](paths.tsv) · [הצהרות נבחרות](symbols.tsv)

**davidpovarsky/Razzia** · [עץ הגרסה](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/) · 3,297 נתיבים

`codex/tadazz-design-system-20261110` · `8a43c99c65d8923bd23d8c57ac3607e9a09b5764`

מקור ההשוואה — [Ralex91/Razzia](https://github.com/Ralex91/Razzia/tree/d739ddbce91826af7f1adff61c277b4894ee5f0c) · d739ddbce91826af7f1adff61c277b4894ee5f0c

## משימה לדוגמה · הוספת הגדרה לערכת מופע

| תפקיד           | מקום בעץ                                                                                                                                                   | דוגמה או הצהרה                                                                                                                                                                                                                                                                                                                         | השוואת הדוגמה     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| הגדרת הערכה     | [`extensions/src/core/show-themes`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/show-themes) | [`extensions/src/core/show-themes/audio.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/show-themes/audio.ts) [themeAllowsAudioUrl](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/show-themes/audio.ts#L61) | ללא התאמה במקור   |
| עריכת הערך      | [`extensions/src/editor`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/editor)                     | [`extensions/src/editor/index.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/editor/index.ts)                                                                                                                                                                               | ללא התאמה במקור   |
| הצגה            | [`extensions/src/presentation`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/presentation)         | [`extensions/src/presentation/index.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/presentation/index.ts)                                                                                                                                                                   | ללא התאמה במקור   |
| בדיקה מקצה לקצה | [`packages/e2e`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/e2e)                                       | [`packages/e2e/playwright.config.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/e2e/playwright.config.ts)                                                                                                                                                                         | נתיב משותף שהשתנה |

בדקו תחילה אם היכולת שייכת להרחבות Tadazz או לליבה המקורית של Razzia. שמרו ערכי ברירת מחדל למופעים שמורים ואל תערכו route.gen.ts ביד.

## איפה משלבים שינוי

| תפקיד         | מקום בעץ                                                                                                                                       | דוגמה או הצהרה                                                                                                                                                                 | השוואת הדוגמה     |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| צד שרת        | [`extensions/src/server`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server)         | [`extensions/src/server/index.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/index.ts)                       | ללא התאמה במקור   |
| מהלך המשחק    | [`extensions/src/gameplay`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/gameplay)     | [`extensions/src/gameplay/index.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/gameplay/index.ts)                   | ללא התאמה במקור   |
| אתר           | [`extensions/src/site`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/site)             | [`extensions/src/site/env.d.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/site/env.d.ts)                           | ללא התאמה במקור   |
| חוזים משותפים | [`packages/common`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/common)                     | [`packages/common/src/constants.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/common/src/constants.ts)                   | נתיב משותף שהשתנה |
| תכונות לקוח   | [`packages/web/src/features`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/web/src/features) | [`packages/web/src/features/game/queries.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/web/src/features/game/queries.ts) | נתיב משותף שהשתנה |
| תקשורת        | [`packages/socket`](https://github.com/davidpovarsky/Razzia/tree/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/socket)                     | [`packages/socket/rolldown.config.js`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/socket/rolldown.config.js)               | זהה למקור         |

הטבלה מתארת סדר בדיקה מומלץ. הדוגמאות בתיקיות הן נקודות עיון. התאימו את השינוי למחלקה או לממשק הקיימים לאחר בדיקת הקריאות והבעלות.

## לפני כתיבה ובדיקות

1. בדקו את הענף ואת השינויים המקומיים. קראו את הוראות המאגר והוראות התיקיות החלות על הקובץ. [`AGENTS.md`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/AGENTS.md)
2. השוו את שורות היעד למקור ולהיסטוריה. שמרו את קוד המקור ואת החוזים הקיימים. הרחבה מקומית שייכת לשכבת הפורק. נתיב חדש או שונה אינו הוכחת בעלות.
3. ודאו שהקובץ נכלל ביעד, בחבילה או ברישום הנכון. [`package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/package.json) · [`extensions/package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/package.json) · [`packages/e2e/package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/e2e/package.json) · [`packages/web/package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/web/package.json) · [`packages/common/package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/common/package.json) · [`packages/socket/package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/socket/package.json)
4. התחילו בבדיקה הקרובה לפעולה, שחזרו את המקרה המקורי והוסיפו מקרה גבול. [`extensions/src/core/core.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/core.test.ts) · [`extensions/src/core/lottie.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/lottie.test.ts) · [`extensions/src/core/roster.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/roster.test.ts) · [`extensions/src/media/media.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/media/media.test.ts) · [`extensions/src/core/imports.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/imports.test.ts)
5. ודאו שההפרש כולל רק את השינוי שלכם. תעדו גרסה, קבצים ובדיקות בפועל.

```sh
git status --short --branch
git rev-parse HEAD
git log -5 --oneline -- "extensions/src/core/show-themes"
git diff --check
```

## עץ ברמה העליונה

```text
  .agents/  (11)
  .github/  (14)
  .vscode/  (2)
  AGENTS.md
  assets/  (10)
  docker/  (2)
  docs/  (2014)
  extensions/  (638)
  package.json
  packages/  (560)
  scripts/  (27)
```

## אינדקס לפי שמות ונתיבים

| סוג משוער      | כמות | דוגמאות                                                                                                                                                                                                                                                                                                                                                                               |
| -------------- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| בנייה וכלים    |   37 | [`compose.yml`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/compose.yml) · [`package.json`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/package.json)                                                                                                                                             |
| מימוש נוסף     |  212 | [`packages/e2e/playwright.config.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/e2e/playwright.config.ts) · [`packages/socket/rolldown.config.js`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/socket/rolldown.config.js)                                                     |
| בדיקות         |  350 | [`extensions/src/server/session.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/session.test.ts) · [`extensions/src/server/storage.test.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/storage.test.ts)                                       |
| מודלים וחוזים  |   16 | [`packages/common/src/types/auth.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/common/src/types/auth.ts) · [`extensions/src/telephony/types.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/telephony/types.ts)                                                       |
| מצב ובקרים     |   25 | [`extensions/src/core/state.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/core/state.ts) · [`extensions/src/telephony/provider.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/telephony/provider.ts)                                                           |
| מסכים ותצוגה   |  122 | [`extensions/src/presentation/index.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/presentation/index.ts) · [`extensions/src/presentation/stage-fit.tsx`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/presentation/stage-fit.tsx)                                 |
| שירותים וגישור |  102 | [`extensions/src/server/index.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/index.ts) · [`extensions/src/editor/client.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/editor/client.ts)                                                                 |
| רכיבי ממשק     |  151 | [`extensions/tds.components.playwright.config.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/tds.components.playwright.config.ts) · [`packages/e2e/playwright.cleanup-theme.config.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/packages/e2e/playwright.cleanup-theme.config.ts) |
| ניווט ופעולות  |   16 | [`extensions/src/gameplay/round-navigation.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/gameplay/round-navigation.ts) · [`extensions/src/server/api/routes.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/api/routes.ts)                               |
| אחסון ונתונים  |    5 | [`extensions/src/server/storage/error.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/storage/error.ts) · [`extensions/src/server/storage/journal.ts`](https://github.com/davidpovarsky/Razzia/blob/8a43c99c65d8923bd23d8c57ac3607e9a09b5764/extensions/src/server/storage/journal.ts)                               |

העץ משקף את גרסת המקור שלפני הוספת המדריך. הסיווג האוטומטי הוא כלי איתור. סימוני ההצהרות נלקחו מסריקה טקסטואלית של קובצי מפתח לפי מזהה Git. היקף הבדיקות במדריך הוא המלצה בלבד.
