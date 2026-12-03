# TADA Studio — Show File Format Specification (v1)

**Specification Version:** 1.0.0  
**Format Identifier:** `tada-show`  
**Schema Version:** 1  
**Last Updated:** 2026-12-03

---

## 1. Overview

Tada Studio provides two human-authorable show definitions that map 1:1 to native Tada enhanced bundles:

1. **Friendly JSON (`.tada.json` or `.json` with `"format": "tada-show"`):** Optimized for direct LLM generation (e.g. ChatGPT, Claude) and developer scripting.
2. **Multi-Sheet Excel Workbook (`.xlsx`):** Designed for content creators, educators, and event producers using Microsoft Excel, Google Sheets, or LibreOffice.

Both formats represent a **complete, ordered show timeline** containing:

- All 11 Tada card kinds in exact presentation order (opening, countdown, quiz, survey, transition, animation, media, interim results, cumulative answer recap, leaderboard, closing).
- Per-question parameters (question type, category, scoring, timer, cooldown, media attachments, stage motion presets, decorative question underline).
- Per-answer image URLs, display modes (`text`, `image`, `both`), and required accessibility `alt` text.
- Human 1-based answer indices (1, 2, 3, 4, 5) mapped automatically to native 0-based indices.
- Studio defaults (including global stage animation defaults and decorative question underline), leaderboard policies, audio cues, teams, and optional phone roster configuration.

---

## 2. Card Kinds & Behaviors

| Card Kind        | Type     | Native Mapping                    | Key Config Properties                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | -------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `opening`        | Scene    | `SceneConfig (opening)`           | `title` (1–120 chars, req), `subtitle`, `mediaUrl`, `mediaType` (`image` \| `video` \| `audio`), `stageLayout` (`cinema` \| `card`), `mediaFit` (`cover` \| `contain`), `logoPosition`, `textOverlay`, `endBehavior`, `mediaEndFallbackMs` (500–300000), `overlayAnimations` (up to 10 timed Lottie layers), `lottieUrl` (legacy), `durationMs` (500–300000), `advance` (`auto` \| `manual` \| `onMediaEnd`) |
| `countdown`      | Scene    | `SceneConfig (countdown)`         | `durationSeconds` (3–120s, default 10), `title`, `advance` (`auto` \| `manual`)                                                                                                                                                                                                                                                                                                                              |
| `quiz`           | Question | `question` + `playMode: "quiz"`   | `questionType`, `question`, `answers` (2–5), `correctAnswers` (1–5), `timeSeconds`, `cooldownSeconds`, `maxPoints`, `penalty`, `media`, `reveal`, `stageAnimations`, `questionDecoration`                                                                                                                                                                                                                    |
| `survey`         | Question | `question` + `playMode: "survey"` | `questionType`, `question`, `answers` (2–5), no correct answers, `timeSeconds`, `cooldownSeconds`, `media`, `reveal`, `stageAnimations`, `questionDecoration`                                                                                                                                                                                                                                                |
| `transition`     | Scene    | `SceneConfig (transition)`        | `title`, `description`, `durationMs` (500–60000), `advance` (`auto` \| `manual`)                                                                                                                                                                                                                                                                                                                             |
| `animation`      | Scene    | `SceneConfig (animation)`         | `preset` (`spotlight`, `confetti`, `bounce`, `pulse`), `lottieUrl`, `lottieLoop`, `lottieSpeed`, `lottieFit`, `title`, `durationMs` (500–60000), `advance` (`auto` \| `manual` \| `onMediaEnd`)                                                                                                                                                                                                              |
| `media`          | Scene    | `SceneConfig (media)`             | `mediaUrl` (safe HTTPS or supported Tadazz media path), `mediaType` (`image` \| `video` \| `audio`), `stageLayout` (`card` \| `cinema`), `mediaFit` (`cover` \| `contain`), `subtitle`, `textOverlay`, `endBehavior`, `mediaEndFallbackMs`, `overlayAnimations`, `volume`, `loop`, `muted`, `showControls`, `title`, `durationMs` (500–300000), `advance` (`auto` \| `manual` \| `onMediaEnd`)               |
| `interimResults` | Scene    | `SceneConfig (interimResults)`    | `title`, `durationMs` (500–60000), `advance` (`auto` \| `manual`)                                                                                                                                                                                                                                                                                                                                            |
| `answerRecap`    | Scene    | `SceneConfig (answerRecap)`       | `title`, `subtitle`, `startQuestionKey` (preceding question key), `mode` (`mostSelected` \| `correctAnswer`), `maxItemsPerPage` (1–8), `showCounts`, `showPercentages`, `durationMs` (500–60000), `advance` (`auto` \| `manual`)                                                                                                                                                                             |
| `leaderboard`    | Scene    | `SceneConfig (leaderboard)`       | `title`, `durationMs` (500–60000), `advance` (`auto` \| `manual`)                                                                                                                                                                                                                                                                                                                                            |
| `closing`        | Scene    | `SceneConfig (closing)`           | `title` (1–120 chars, req), `subtitle`, `mediaUrl`, `mediaType` (`image` \| `video` \| `audio`), `stageLayout` (`cinema` \| `card`), `mediaFit` (`cover` \| `contain`), `logoPosition`, `textOverlay`, `endBehavior`, `mediaEndFallbackMs` (500–300000), `overlayAnimations` (up to 10 timed Lottie layers), `lottieUrl` (legacy), `durationMs` (500–300000), `advance` (`auto` \| `manual` \| `onMediaEnd`) |

---

## 3. Friendly JSON (`.tada.json`) Structure

```json
{
  "format": "tada-show",
  "version": 1,
  "title": "Interactive Trivia Gala",
  "note": "Optional producer note",
  "baseGameMode": "quiz",
  "defaults": {
    "newQuestionMode": "quiz",
    "leaderboardPolicy": "cardOnly",
    "advanceMode": "auto"
  },
  "cards": [
    {
      "key": "INTRO",
      "kind": "opening",
      "title": "Welcome to Tada Gala!",
      "subtitle": "Get your buzzers ready",
      "durationMs": 4000,
      "advance": "auto"
    },
    {
      "key": "COUNT1",
      "kind": "countdown",
      "title": "Starting in...",
      "durationSeconds": 5,
      "advance": "auto"
    },
    {
      "key": "Q01",
      "kind": "quiz",
      "questionType": "single",
      "question": "Which planet is known as the Red Planet?",
      "category": "Science",
      "timeSeconds": 20,
      "cooldownSeconds": 3,
      "maxPoints": 1000,
      "penalty": 0,
      "media": {
        "type": "image",
        "url": "https://example.com/mars.jpg"
      },
      "answers": [
        { "text": "Venus", "display": "text" },
        {
          "text": "Mars",
          "display": "both",
          "imageUrl": "https://example.com/mars-thumb.jpg",
          "alt": "Mars surface"
        },
        { "text": "Jupiter", "display": "text" },
        { "text": "Saturn", "display": "text" }
      ],
      "correctAnswers": [2],
      "reveal": {
        "effect": "blur",
        "durationMs": 2000,
        "trigger": "automatic",
        "audience": "all"
      },
      "interlude": {
        "kind": "title",
        "title": "Get ready for the answer reveal!",
        "durationMs": 2000,
        "advance": "auto"
      }
    },
    {
      "key": "TRANS1",
      "kind": "transition",
      "title": "Audience Survey",
      "description": "No wrong answers here!",
      "durationMs": 3000,
      "advance": "auto"
    },
    {
      "key": "POLL01",
      "kind": "survey",
      "questionType": "single",
      "question": "What is your favorite season?",
      "category": "Lifestyle",
      "timeSeconds": 15,
      "cooldownSeconds": 3,
      "answers": [
        { "text": "Spring" },
        { "text": "Summer" },
        { "text": "Autumn" },
        { "text": "Winter" }
      ]
    },
    {
      "key": "RESULTS1",
      "kind": "interimResults",
      "title": "Poll Breakdown",
      "durationMs": 5000,
      "advance": "manual"
    },
    {
      "key": "LEADER1",
      "kind": "leaderboard",
      "title": "Top Scores",
      "durationMs": 6000,
      "advance": "manual"
    },
    {
      "key": "OUTRO",
      "kind": "closing",
      "title": "Thank you for playing!",
      "subtitle": "See you next time",
      "durationMs": 5000,
      "advance": "auto"
    }
  ],
  "settings": []
}
```

---

### Media that works in native preview

Use an existing built-in Tadazz media URL or media uploaded through Tadazz. The complete downloadable sample uses the already admitted Royal Quiz backdrop at `/tadazz-show/originals/royal-quiz/backdrop.png`; keep this URL when trying the sample. Do not paste images into spreadsheet cells.

A public external HTTPS URL can pass import validation while remaining unavailable to native preview. Select the media through the editor or upload it through Tadazz so it is bound to an admitted asset. URL safety, public reachability and preview admission are separate checks. Any `example.com` URLs in structural schema examples are placeholders, not ready-to-play media.

לתצוגה מקדימה מלאה השתמשו במדיה מובנית ב-Tadazz או במדיה שהעליתם דרך Tadazz. שמרו על קישור התמונה בדוגמה המלאה. קישור HTTPS חיצוני עשוי לעבור ייבוא, אך ייתכן שתצטרכו לבחור או להעלות את המדיה בעורך לפני התצוגה המקדימה. אין להדביק תמונות לתאי האקסל.

## 4. Excel Workbook (`.xlsx`) Specification

Two .xlsx layouts are supported. Both become the same canonical game model and use the same formula, ZIP and size checks.

### 4.0 Simple questions workbook

Use **Simple Excel template** for text questions and answers. The blank download has one data sheet, `Questions`, plus a `Help` sheet in Hebrew when the interface is Hebrew, otherwise English. **Simple example** contains one quiz, one survey and one question with five answers and several correct answers. Delete all sample rows before writing your own game.

| Column                             | Required    | Meaning                                                                                                                                                                             |
| ---------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Question`                         | Yes         | Question text; one question per data row.                                                                                                                                           |
| `Answer 1`, `Answer 2`             | Yes         | The first two answer options.                                                                                                                                                       |
| `Answer 3`, `Answer 4`, `Answer 5` | No          | Additional options; fill consecutively without gaps.                                                                                                                                |
| `Correct`                          | For a quiz  | 1-based answer number, e.g. `2`; use `1;3` for several correct answers. Blank or `—` means no correct answers.                                                                      |
| `Timer`                            | No          | Positive whole seconds; blank means `20`, `-1` means unlimited. Zero, fractions and unit text are rejected.                                                                         |
| `Type`                             | Recommended | `quiz` or `survey`. A declared quiz requires `Correct`; a declared survey rejects it. If Type is blank/absent, a blank/`—` Correct creates a survey; a valid number creates a quiz. |

Headers are case-insensitive; whitespace, hyphens and underscores are normalized. Common equivalent headings (`Question text`, `Correct answers`, `TimeSeconds`, `Mode`) and Hebrew headings (`שאלה`, `תשובה 1` … `תשובה 5`, `תשובה נכונה`, `זמן בשניות`, `סוג`) are accepted. Header order may change. Unknown/duplicate headers and non-empty unlabelled columns reject the import rather than discarding data. Do not add a title row above the headers.

Data is read in row order. Blank rows are ignored. Correct indices are validated as complete whole numbers, must reference an existing answer, and must be unique. They are not silently truncated or renumbered. Multiple correct answers create a native `multi` question. Answer text is not interpreted as a number.

Use one data sheet and optionally `Help` (`הוראות`/`עזרה` are accepted). `Questions` is the recommended data-sheet name. `Show`, `Timeline`, `Answers` and `Settings` are reserved for the advanced layout. Several data sheets are rejected. The filename becomes the game title, which remains editable in Studio.

Simple import does not include pictures, audio, themes, scene screens or participants. Add these in the editor after import or use the advanced workbook. Keep an actual `.xlsx` file when saving from Excel, Google Sheets or LibreOffice; CSV and legacy `.xls` are not this format. Review the quiz/survey counts and order in the import preview before confirming.

**עברית:** כל שורה היא שאלה; מזינים 2–5 תשובות ברצף. ב-`Correct` מציינים את מספר התשובה הנכונה (החל מ-1), או כמה מספרים כגון `1;3`. בסקר משאירים ריק או `—`. מומלץ למלא `Type` במפורש: `quiz` לחידון ו-`survey` לסקר. כשהסוג אינו מצוין, תשובה נכונה ריקה יוצרת סקר. הזמן הוא בשניות שלמות, ברירת מחדל 20 וללא הגבלה `-1`. שומרים כ-`.xlsx`, ללא נוסחאות. מחקו את שאלות הדוגמה והוסיפו תמונות ומסכי פתיחה/דירוג בעורך לפי הצורך.

### Advanced workbook overview

The advanced template has four required data sheets (`Show`, `Timeline`, `Questions`, `Answers`), the optional `Settings` sheet, and an informational `Help` sheet. It supports the complete 11-kind timeline and lossless advanced settings:

### 4.1 Sheet `Show` (Key/Value)

2 columns: `key`, `value`.

| Key                   | Description               | Allowed Values / Default                                                 |
| --------------------- | ------------------------- | ------------------------------------------------------------------------ |
| `format`              | Must be `tada-show`       | `tada-show`                                                              |
| `version`             | Format version            | `1`                                                                      |
| `title`               | Show/Quiz title           | String (e.g. `Friday Trivia Show`)                                       |
| `defaultQuestionMode` | Default question mode     | `quiz` \| `survey` (default: `quiz`)                                     |
| `defaultAdvance`      | Default card advance mode | `auto` \| `manual` (default: `auto`)                                     |
| `leaderboardPolicy`   | Leaderboard policy        | `cardOnly` \| `everyN` \| `upstream` \| `disabled` (default: `cardOnly`) |
| `baseGameMode`        | Fallback game mode        | `quiz` \| `survey` (default: `quiz`)                                     |
| `note`                | Producer/Author note      | Optional string                                                          |

### 4.2 Sheet `Timeline` (One row per card)

Exact headers:
`order`, `cardKey`, `kind`, `title`, `description`, `questionKey`, `playMode`, `durationMs`, `durationSeconds`, `advance`, `preset`, `mediaType`, `mediaUrl`, `subtitle`, `extraJson`, `backgroundJson`, `audioJson`, `stageAnimationsJson`, `themeOverridesJson`, `sceneConfigJson`

- `order`: Integer specifying card presentation order (e.g. 1, 2, 3...). Cards are sorted ascending by `order`.
- `cardKey`: Unique identifier for this card within the show (e.g. `INTRO`, `Q01`, `T01`).
- `kind`: One of `quiz`, `survey`, `transition`, `animation`, `media`, `leaderboard`, `interimResults`, `answerRecap`, `countdown`, `opening`, `closing`.
- For `quiz` and `survey`:
  - `questionKey` must refer to a valid `questionKey` in the `Questions` sheet.
  - `playMode` must match the card kind (`quiz` or `survey`).
- For scene kinds:
  - Fill relevant columns (`title`, `description`, `durationMs`, `durationSeconds`, `advance`, `preset`, `mediaType`, `mediaUrl`, `subtitle`).
  - `sceneConfigJson`: Optional strict JSON object for scene-specific parameters (`stageLayout`, `mediaFit`, `logoPosition`, `textOverlay`, `endBehavior`, `mediaEndFallbackMs`, `overlayAnimations`, `lottieUrl`, `volume`, `loop`, `muted`, `showControls`, `maxItemsPerPage`, `showCounts`, `showPercentages`). Malformed JSON or invalid `overlayAnimations` rejects import with `errors:extensions.invalidSceneConfigJson:<cardKey>`.
  - `extraJson`: Optional strict JSON object for advanced scene properties.

### 4.3 Sheet `Questions` (One row per question)

Exact headers (Columns A through AA):
`questionKey`, `questionType`, `playMode`, `question`, `category`, `note`, `timeSeconds`, `cooldownSeconds`, `maxPoints`, `penalty`, `mediaType`, `mediaUrl`, `correctAnswers`, `optionsJson`, `revealEffect`, `revealDurationMs`, `revealTrigger`, `revealAudience`, `extraJson`, `interludeJson`, `entrancePreset`, `entranceDurationMs`, `backgroundJson`, `audioCuesJson`, `stageAnimationsJson`, `themeOverridesJson`, `questionDecorationJson`

- `questionKey`: Unique identifier referenced by `Timeline` rows.
- `questionType`: `single`, `multi`, `estimation`.
- `playMode`: `quiz` or `survey`.
- `question`: Question text.
- `correctAnswers`: Semicolon-separated list of 1-based answer numbers (e.g. `2` or `1;3`). Left empty for `survey`.
- `timeSeconds`: Timer in seconds (default 20, or -1 for no limit).
- `cooldownSeconds`: 2 to 15 (default 2, matching the shared question lead-in).
- `maxPoints`: Integer >= 0 (default 1000).
- `penalty`: Integer >= 0 (default 0).
- `revealEffect`: `none`, `blur`, `pixelate`, `tiles`, `zoom`.
- `revealDurationMs`: 250 to 15000.
- `revealTrigger`: `automatic`, `manual`.
- `revealAudience`: `manager`, `all`.
- `extraJson`: Optional strict JSON object for advanced question properties.
- `interludeJson` (Column T): Optional strict JSON object adhering to `interludeSchema`, defining a per-question interlude transition (e.g. `{"kind":"title","title":"Get ready!","durationMs":2000,"advance":"auto"}`). Malformed JSON or schema violations reject import with coordinate `errors:extensions.invalidInterludeJson:Questions!T{row}`.

- `entrancePreset` (U): `none`, `fade`, `slide-up`, `slide-side`, `zoom-soft`, `spotlight`, `curtain`.
- `entranceDurationMs` (V): Question entrance duration in milliseconds.
- The remaining JSON columns preserve background, audio, stage motion, theme overrides and question decoration. For normal content entry leave them empty and use Studio controls; when exporting an existing game retain them unchanged.

### 4.4 Sheet `Answers` (One row per answer)

Exact headers:
`questionKey`, `answerNumber`, `answerText`, `display`, `imageUrl`, `alt`

- `questionKey`: Points to a question in `Questions`.
- `answerNumber`: 1, 2, 3, 4, or 5 (must be consecutive and unique within each question).
- `answerText`: Text of the answer option.
- `display`: `text`, `image`, or `both` (default: `text`).
- `imageUrl`: A safe HTTPS URL or supported root-relative Tadazz asset path. Required when `display` is `image` or `both`. For native preview, use an existing built-in Tadazz asset or media uploaded through Tadazz; preserve the working image URL in the supplied sample.
- `alt`: Descriptive alt text for accessibility and telephony readout. Required when `display` is `image` or `both`.

### 4.5 Sheet `Settings` (Advanced lossless channels)

Exact headers:
`scope`, `targetKey`, `property`, `valueJson`

- `scope`: `leaderboard`, `team`, `audio`, `roster`.
- `targetKey`: For all show-level scopes (`leaderboard`, `team`, `audio`, `roster`), `targetKey` must strictly be `"show"`. Any unknown targetKey, cardKey reference, or non-"show" value is rejected immediately with exact coordinate `errors:extensions.invalidSettingTargetKey:Settings!B{row}`.
- `property`: Name of the property (validated against allowlist per scope, e.g. `audio.volume`, `leaderboard.mode`).
- `valueJson`: Strict JSON literal (e.g. `true`, `42`, `{"volume": 0.5}`).
- **Duplicate Protection:** Multiple rows with identical `scope` and `property` are rejected with `errors:extensions.duplicateSetting:Settings!A{row}`.

### 4.6 Sheet `Help`

Informational user documentation in English and Hebrew explaining:

- Allowed card kinds and fields.
- 1-based answer numbering.
- URL security policies (HTTPS or safe `/media/`, `/sounds/` and `/tadazz-show/` paths), followed by separate built-in/account asset admission for native preview.
- Formula protection rules (formulas are rejected for safety).
- Column T (`interludeJson`) schema and usage.

---

## 5. Security & Validation Rules

1. **Strict Reject on Formulas:** Any spreadsheet cell containing formula tags `<f>` or text values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (unless escaped with a leading single quote `'`) is strictly rejected with the exact sheet and cell coordinate, e.g. `errors:extensions.formulaCellForbidden:Questions!D2` or `errors:extensions.formulaCellForbidden:Show!B4`. Formulas are never evaluated or executed.
2. **Hardened Safe Media URLs:** Import accepts `https://` URLs and root-relative `/media/`, `/sounds/` or `/tadazz-show/` paths without directory traversal (`..`, `%2e`) or Windows backslashes (`\`) or protocol-relative schemes (`//`) are permitted. Insecure or dangerous schemes (`javascript:`, `data:`, `file:`, `ftp:`, plain `http:`) are rejected immediately across all cards, answers, scenes, audio cues, and legacy quizzes.
3. **Template & Sample Integrity:** The downloadable `TADA_Show_Template_v1.xlsx` file is a purely blank multi-sheet template containing exact column headers (including Column T `interludeJson`), validation rules, and notes with zero cards. `SAMPLE.xlsx` and `SAMPLE.tada.json` provide full 12-card demonstrations across all 11 distinct card kinds (2 quiz cards + 1 each of opening, countdown, transition, survey, interimResults, answerRecap, animation, media, leaderboard, closing). The generated advanced example uses the bundled `/tadazz-show/originals/royal-quiz/backdrop.png` asset instead of unavailable placeholder URLs. Their SHA-256 hashes are strictly distinct.
4. **Show Note Persistence & Lifecycle:** Show-level authoring notes defined in `Show!B{row}` or JSON `note` are preserved in `extras.authoring.showNote`. They survive editing in Tada Studio without polluting the base `quizz.subject`, and roundtrip losslessly back to `.tada.json` and `.xlsx`.
5. **Deterministic ID Generation & Bidirectional Remapping:** During import, human-readable keys (`cardKey`, `questionKey`) are mapped to fresh UUIDs while preserving all relational attachments. Specifically, settings referencing `leaderboard.afterQuestionIds` remap human card keys to generated native question UUIDs on import and restore human keys on export.
6. **Privacy by Default (Shareable Export):** Exporting shows into human-editable authoring formats (`.tada.json`, `.xlsx`) defaults to shareable mode, omitting telephone roster participant PII (`participants: []`) while retaining invite-only configuration.
7. **Zero Silent Drops:** Any unknown setting scope, unrecognized setting property, invalid targetKey, or non-empty `extraJson` payload fails validation with actionable path or coordinate information. Legacy quizzes without modern fields are cleanly normalized on import without disk writes on export.

8. **Workbook resource limits:** At most 5 MiB for the compressed input, 25 MiB of expanded ZIP data, 50 ZIP entries and 2,000 physical rows per worksheet, including the header. These are independent limits; embedded media can reach the file limits quickly. Use media URLs instead of pasted pictures.
9. **Simple diagnostics:** Simple workbook errors have localized message keys plus the physical worksheet/cell coordinate, including rows after blank lines. A rejected import creates no partial game.
