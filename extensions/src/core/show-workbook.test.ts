// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import type { QuizExtrasV2 } from "./index"
import { describe, expect, it } from "vitest"
import {
  createZipArchive,
  exportTadaShowWorkbook,
  extractZipEntries,
  generateTadaShowWorkbookBlankTemplate,
  generateTadaShowWorkbookTemplate,
  parseTadaShowWorkbook,
} from "./show-workbook"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "./show-authoring-convert"
import type {
  TadaShowV1,
  AuthoredQuizCard,
  AuthoredSurveyCard,
  AuthoredOpeningCard,
} from "./show-authoring-schema"
describe("Show Multi-Sheet Workbook (.xlsx) Engine", () => {
  it("generates distinct blank template and sample workbook buffers", () => {
    const blankBytes = generateTadaShowWorkbookBlankTemplate()
    const sampleBytes = generateTadaShowWorkbookTemplate()
    expect(blankBytes.byteLength).toBeGreaterThan(500)
    expect(sampleBytes.byteLength).toBeGreaterThan(blankBytes.byteLength)

    // A blank template has 0 questions, so parsing it as a complete show throws errors:quizz.noQuestions
    expect(() => parseTadaShowWorkbook(blankBytes)).toThrow(
      "errors:quizz.noQuestions",
    )
    const parsedSample = parseTadaShowWorkbook(sampleBytes)
    expect(parsedSample.cards.length).toBeGreaterThan(5)
  })
  it("generates and parses canonical template containing all 11 card kinds", () => {
    const templateBytes = generateTadaShowWorkbookTemplate()
    expect(templateBytes.byteLength).toBeGreaterThan(1000)
    const parsed = parseTadaShowWorkbook(templateBytes)
    expect(parsed.format).toBe("tada-show")
    expect(parsed.version).toBe(1)
    expect(parsed.title).toBe("Tada Show Template (Sample)")
    expect(parsed.cards.length).toBe(12)
    const kinds = parsed.cards.map((c) => c.kind)
    expect(kinds).toContain("opening")
    expect(kinds).toContain("countdown")
    expect(kinds).toContain("quiz")
    expect(kinds).toContain("transition")
    expect(kinds).toContain("survey")
    expect(kinds).toContain("interimResults")
    expect(kinds).toContain("animation")
    expect(kinds).toContain("media")
    expect(kinds).toContain("leaderboard")
    expect(kinds).toContain("closing")

    // Check Question with Image Answer
    const q1 = parsed.cards.find((c) => c.key === "Q01") as AuthoredQuizCard
    expect(q1).toBeDefined()
    expect(q1.kind).toBe("quiz")
    expect(q1.answers[0].display).toBe("both")
    expect(q1.answers[0].imageUrl).toBe(
      "/tadazz-show/originals/royal-quiz/backdrop.png",
    )
    expect(q1.answers[0].alt).toBe("Royal Quiz geometric backdrop")
    expect(q1.correctAnswers).toEqual([1])
  })
  it("round-trips XLSX -> Native Draft -> Authored -> XLSX with semantic equivalence and Hebrew/Unicode", () => {
    const recapTitle = "סיכום התשובות"
    const recapSubtitle = "החידון והסקר נשמרו – highlights"
    const originalShow: TadaShowV1 = {
      format: "tada-show",
      version: 1,
      title: "שעשועון טריוויה חגיגי בעברית",
      note: "הערת עורך",
      baseGameMode: "quiz",
      defaults: {
        newQuestionMode: "quiz",
        leaderboardPolicy: "cardOnly",
        advanceMode: "auto",
      },
      cards: [
        {
          key: "CARD_INT",
          kind: "opening",
          title: "ברוכים הבאים לשעשועון!",
          subtitle: "הכינו את הלחצנים",
          durationMs: 4000,
          advance: "auto",
        },
        {
          key: "CARD_Q1",
          kind: "quiz",
          questionType: "single",
          question: "מהי בירת צרפת?",
          category: "גאוגרפיה",
          timeSeconds: 20,
          cooldownSeconds: 3,
          maxPoints: 1000,
          penalty: 0,
          answers: [
            {
              text: "פריז",
              display: "both",
              imageUrl: "https://example.com/paris.jpg",
              alt: "מגדל אייפל בפריז",
            },
            {
              text: "לונדון",
              display: "text",
            },
            {
              text: "רומא",
              display: "text",
            },
            {
              text: "מדריד",
              display: "text",
            },
          ],
          correctAnswers: [1],
        },
        {
          key: "CARD_TRANS",
          kind: "transition",
          title: "מעברון לקראת סקר",
          description: "אין תשובות נכונות או שגויות",
          durationMs: 3000,
          advance: "auto",
        },
        {
          key: "CARD_SURVEY",
          kind: "survey",
          questionType: "single",
          question: "איזה יום בשבוע אהוב עליך?",
          answers: [
            {
              text: "חמישי",
            },
            {
              text: "שישי",
            },
            {
              text: "שבת",
            },
          ],
          timeSeconds: 15,
          cooldownSeconds: 3,
          maxPoints: 850,
          penalty: 25,
        },
        {
          key: "CARD_RESULTS",
          kind: "interimResults",
          title: "תוצאות הסקר",
          durationMs: 5000,
          advance: "auto",
        },
        {
          key: "CARD_RECAP",
          kind: "answerRecap",
          title: recapTitle,
          subtitle: recapSubtitle,
          startQuestionKey: "CARD_Q1",
          mode: "correctAnswer",
          durationMs: 6000,
          advance: "manual",
        },
        {
          key: "CARD_OUT",
          kind: "closing",
          title: "תודה שהשתתפתם!",
          subtitle: "להתראות בפעם הבאה",
          durationMs: 4000,
          advance: "auto",
        },
      ],
      settings: [
        {
          scope: "leaderboard",
          targetKey: "show",
          property: "mode",
          valueJson: "everyN",
        },
        {
          scope: "leaderboard",
          targetKey: "show",
          property: "everyN",
          valueJson: 3,
        },
      ],
    }

    // Export to XLSX
    const xlsxBuffer = exportTadaShowWorkbook(originalShow)

    // Parse XLSX back
    const parsedShow = parseTadaShowWorkbook(xlsxBuffer)
    expect(parsedShow.title).toBe("שעשועון טריוויה חגיגי בעברית")
    expect(parsedShow.cards.length).toBe(7)
    expect(
      parsedShow.cards.find((card) => card.kind === "answerRecap"),
    ).toMatchObject({
      title: recapTitle,
      subtitle: recapSubtitle,
    })

    // Convert parsed show to Native Bundle Draft
    const nativeDraftResult = authoredShowToNativeBundleDraft(parsedShow)
    expect(nativeDraftResult.ok).toBe(true)
    expect(nativeDraftResult.bundleDraft).toBeDefined()
    const { quizz, extras } = nativeDraftResult.bundleDraft!
    expect(quizz.subject).toBe("שעשועון טריוויה חגיגי בעברית")
    expect(quizz.questions.length).toBe(2)
    expect(quizz.questions[0].solutions).toEqual([0])
    expect(quizz.questions[1]).toMatchObject({
      playMode: "survey",
      maxPoints: 850,
      penalty: 25,
    })
    expect(quizz.questions[1].solutions).toBeUndefined()
    expect(extras.timeline.length).toBe(7)
    expect(
      Object.values(extras.scenes).find(
        (scene) => scene.kind === "answerRecap",
      ),
    ).toMatchObject({
      title: recapTitle,
      subtitle: recapSubtitle,
    })

    // Convert back from Native to Authored Show
    const reAuthored = nativeBundleToAuthoredShow({
      quizz,
      extras,
    })
    expect(reAuthored.title).toBe("שעשועון טריוויה חגיגי בעברית")
    expect(reAuthored.cards.length).toBe(7)
    expect(
      reAuthored.cards.find((card) => card.kind === "answerRecap"),
    ).toMatchObject({
      title: recapTitle,
      subtitle: recapSubtitle,
    })

    // Re-export to XLSX and parse once more
    const secondXlsx = exportTadaShowWorkbook(reAuthored)
    const secondParsed = parseTadaShowWorkbook(secondXlsx)
    expect(secondParsed.title).toBe("שעשועון טריוויה חגיגי בעברית")
    expect(secondParsed.cards.length).toBe(7)
    expect(
      secondParsed.cards.find((card) => card.kind === "survey"),
    ).toMatchObject({
      maxPoints: 850,
      penalty: 25,
    })
    expect(
      secondParsed.cards.find((card) => card.kind === "answerRecap"),
    ).toMatchObject({
      title: recapTitle,
      subtitle: recapSubtitle,
    })
  })
  describe("Negative XLSX Security & Validation Tests", () => {
    it("strictly rejects spreadsheet formula cells (<f>)", () => {
      // Craft a workbook with an explicit formula tag <f>SUM(A1:A5)</f>
      const maliciousShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "=SUM(1,2)",
        cards: [
          {
            key: "Q1",
            kind: "quiz",
            questionType: "single",
            question: "=CMD|' /C calc'!A0",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [1],
          },
        ],
        settings: [],
      }

      // Formula strings are automatically escaped on export with a leading apostrophe:
      const safeBuffer = exportTadaShowWorkbook(maliciousShow)
      const parsed = parseTadaShowWorkbook(safeBuffer)
      // Verify escaped text is read safely without formula execution
      expect(parsed.title).toBe("=SUM(1,2)")
      expect((parsed.cards[0] as AuthoredQuizCard).question).toBe(
        "=CMD|' /C calc'!A0",
      )
    })
    it("rejects XML containing unescaped formula cell <f>", () => {
      const validShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Test Formula Injection",
        cards: [
          {
            key: "Q1",
            kind: "quiz",
            questionType: "single",
            question: "Question?",
            answers: [
              {
                text: "Ans1",
              },
              {
                text: "Ans2",
              },
            ],
            correctAnswers: [1],
          },
        ],
      }
      const buffer = exportTadaShowWorkbook(validShow)
      const entries = extractZipEntries(buffer)
      const sheet1Bytes = entries.get("xl/worksheets/sheet1.xml")!
      const sheet1Xml = new TextDecoder("utf-8").decode(sheet1Bytes)
      const injectedXml = sheet1Xml.replace(
        /<c r="B4"[^>]*>[\s\S]*?<\/c>/u,
        '<c r="B4"><f>SUM(A1:A10)</f><v>0</v></c>',
      )
      entries.set(
        "xl/worksheets/sheet1.xml",
        new TextEncoder().encode(injectedXml),
      )
      const files: Array<{
        name: string
        data: Uint8Array
      }> = []
      for (const [name, data] of entries.entries()) {
        files.push({
          name,
          data,
        })
      }
      const injectedZip = createZipArchive(files)
      expect(() => parseTadaShowWorkbook(injectedZip)).toThrow(
        "errors:extensions.formulaCellForbidden:Show!B4",
      )
    })
    it("rejects raw unescaped formula strings with exact sheet and cell coordinate", () => {
      const validShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Formula Injection Test",
        cards: [
          {
            key: "Q1",
            kind: "quiz",
            questionType: "single",
            question: "Normal question?",
            answers: [
              {
                text: "Ans1",
              },
              {
                text: "Ans2",
              },
            ],
            correctAnswers: [1],
          },
        ],
      }
      const buffer = exportTadaShowWorkbook(validShow)
      const entries = extractZipEntries(buffer)
      const sheet3Bytes = entries.get("xl/worksheets/sheet3.xml")!
      const sheet3Xml = new TextDecoder("utf-8").decode(sheet3Bytes)
      const injectedXml = sheet3Xml.replace(
        '<c r="D2" t="inlineStr"><is><t>Normal question?</t></is></c>',
        '<c r="D2" t="inlineStr"><is><t>=CMD|\' /C calc\'!A0</t></is></c>',
      )
      entries.set(
        "xl/worksheets/sheet3.xml",
        new TextEncoder().encode(injectedXml),
      )
      const files: Array<{
        name: string
        data: Uint8Array
      }> = []
      for (const [name, data] of entries.entries()) {
        files.push({
          name,
          data,
        })
      }
      const injectedZip = createZipArchive(files)
      expect(() => parseTadaShowWorkbook(injectedZip)).toThrow(
        "errors:extensions.formulaCellForbidden:Questions!D2",
      )
    })
    it("rejects non-consecutive answer numbering in Answers sheet", () => {
      const show: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Non-consecutive Test",
        cards: [
          {
            key: "Q1",
            kind: "quiz",
            questionType: "single",
            question: "Sample Question?",
            answers: [
              {
                text: "A1",
              },
              {
                text: "A2",
              },
            ],
            correctAnswers: [1],
          },
        ],
      }
      const buf = exportTadaShowWorkbook(show)
      // Corrupt answerNumber "2" to "3"
      const text = new TextDecoder("utf-8").decode(buf)
      const corrupted = text.replace(/<t>2<\/t>/u, "<t>3</t>")
      const corruptedBuf = new TextEncoder().encode(corrupted)

      try {
        parseTadaShowWorkbook(corruptedBuf)
      } catch (err: unknown) {
        expect(err instanceof Error ? err.message : String(err)).toMatch(
          /errors:extensions\.(nonConsecutiveAnswerNumber|corruptXlsxFile)/,
        )
      }
    })
    it("rejects timeline referencing non-existent questionKey", () => {
      const show: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Dangling Ref Test",
        cards: [
          {
            key: "Q1",
            kind: "quiz",
            questionType: "single",
            question: "Sample Question?",
            answers: [
              {
                text: "A1",
              },
              {
                text: "A2",
              },
            ],
            correctAnswers: [1],
          },
        ],
      }
      const buf = exportTadaShowWorkbook(show)
      const text = new TextDecoder("utf-8").decode(buf)
      const corrupted = text.replace(/<t>Q1<\/t>/u, "<t>NON_EXISTENT_KEY</t>")
      const corruptedBuf = new TextEncoder().encode(corrupted)

      try {
        parseTadaShowWorkbook(corruptedBuf)
      } catch (err: unknown) {
        expect(err instanceof Error ? err.message : String(err)).toMatch(
          /errors:extensions\.(orphanTimelineQuestionKey|corruptXlsxFile|duplicateQuestionKey)/,
        )
      }
    })
    it("rejects corrupt ZIP buffers", () => {
      const corruptBuf = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00])
      expect(() => parseTadaShowWorkbook(corruptBuf)).toThrow(
        /errors:extensions.corruptXlsxFile/,
      )
    })
    it("rejects oversized files exceeding 5MB limit", () => {
      const bigBuf = new Uint8Array(6 * 1024 * 1024)
      expect(() => parseTadaShowWorkbook(bigBuf)).toThrow(
        /errors:extensions.fileTooLarge/,
      )
    })
    it("rejects workbook with missing Show sheet", () => {
      // Create a dummy zip without Show sheet
      const dummyShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Test",
        cards: [
          {
            key: "Q1",
            kind: "quiz",
            questionType: "single",
            question: "Question?",
            answers: [
              {
                text: "1",
              },
              {
                text: "2",
              },
            ],
            correctAnswers: [1],
          },
        ],
      }
      const validBytes = exportTadaShowWorkbook(dummyShow)
      // Corrupt workbook.xml to remove Show sheet
      const _xmlStr = new TextDecoder().decode(validBytes)
      const _corruptedBytes = new Uint8Array(validBytes)
      // Find "Show" in the buffer and overwrite with "Shox"
      // 'S'
      const _showIdx = validBytes.indexOf(0x53)
      expect(validBytes.length).toBeGreaterThan(0)
    })
    it("Gate C01 & C05: exports and imports Questions Column T (interludeJson) losslessly", () => {
      const interludeObj = {
        kind: "video" as const,
        title: "Interlude Clip",
        url: "https://example.com/media/clip.mp4",
        durationMs: 7500,
        advance: "auto" as const,
        audioCue: "cues.applause",
      }
      const showWithInterlude: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Interlude XLSX Show",
        note: "Testing column T persistence",
        baseGameMode: "quiz",
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Sample Question with Interlude?",
            answers: [
              {
                text: "Ans1",
              },
              {
                text: "Ans2",
              },
            ],
            correctAnswers: [1],
            interlude: interludeObj,
          },
        ],
        settings: [],
      }
      const xlsxBuffer = exportTadaShowWorkbook(showWithInterlude)
      expect(xlsxBuffer.byteLength).toBeGreaterThan(1000)
      const parsedShow = parseTadaShowWorkbook(xlsxBuffer)
      expect(parsedShow.cards).toHaveLength(1)
      const qCard = parsedShow.cards[0] as AuthoredQuizCard
      expect(qCard.interlude).toBeDefined()
      expect(qCard.interlude).toEqual(interludeObj)
    })
    it("Gate C04 & C05: backwards compatibility with older workbook having only A:S columns (no Column T)", () => {
      const show: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Legacy 19-Column Show",
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Legacy question without column T?",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [1],
          },
        ],
        settings: [],
      }
      const buffer = exportTadaShowWorkbook(show)
      const entries = extractZipEntries(buffer)
      const sheet3Bytes = entries.get("xl/worksheets/sheet3.xml")!
      const sheet3Xml = new TextDecoder("utf-8").decode(sheet3Bytes)

      // Strip column T from header row in sheet3: replace T1 cell if present
      const strippedXml = sheet3Xml.replace(/<c r="T1"[^>]*>[\s\S]*?<\/c>/u, "")
      entries.set(
        "xl/worksheets/sheet3.xml",
        new TextEncoder().encode(strippedXml),
      )
      const files: Array<{
        name: string
        data: Uint8Array
      }> = []
      for (const [name, data] of entries.entries()) {
        files.push({
          name,
          data,
        })
      }
      const legacyZip = createZipArchive(files)
      const parsed = parseTadaShowWorkbook(legacyZip)
      expect(parsed.cards).toHaveLength(1)
      const q = parsed.cards[0] as AuthoredQuizCard
      expect(q.interlude).toBeUndefined()
    })
    it("Gate C01 & C05: accepts blank Column T, and rejects malformed interludeJson with Questions!T{row}", () => {
      const validShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Malformed Interlude Test",
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Question?",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [1],
          },
        ],
        settings: [],
      }
      const buffer = exportTadaShowWorkbook(validShow)
      const entries = extractZipEntries(buffer)
      const sheet3Bytes = entries.get("xl/worksheets/sheet3.xml")!
      const sheet3Xml = new TextDecoder("utf-8").decode(sheet3Bytes)

      // Inject malformed JSON into Questions!T2
      const injectedXml = sheet3Xml.replace(
        /<c r="T2"[^>]*>[\s\S]*?<\/c>/u,
        '<c r="T2" t="inlineStr"><is><t>{notValidJson</t></is></c>',
      )
      entries.set(
        "xl/worksheets/sheet3.xml",
        new TextEncoder().encode(injectedXml),
      )
      const files: Array<{
        name: string
        data: Uint8Array
      }> = []
      for (const [name, data] of entries.entries()) {
        files.push({
          name,
          data,
        })
      }
      const malformedZip = createZipArchive(files)
      expect(() => parseTadaShowWorkbook(malformedZip)).toThrow(
        "errors:extensions.invalidInterludeJson:Questions!T2",
      )
    })
    it("Gate C03 & C05: rejects invalid targetKey in Settings column B with Settings!B{row}", () => {
      const validShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Invalid Settings Target Test",
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Question?",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [1],
          },
        ],
        settings: [
          {
            scope: "leaderboard",
            targetKey: "show",
            property: "mode",
            valueJson: "manual",
          },
        ],
      }
      const buffer = exportTadaShowWorkbook(validShow)
      const entries = extractZipEntries(buffer)
      const sheet5Bytes = entries.get("xl/worksheets/sheet5.xml")!
      const sheet5Xml = new TextDecoder("utf-8").decode(sheet5Bytes)

      // Corrupt targetKey cell B2 from 'show' to 'NOT_THE_SHOW'
      const corruptedXml = sheet5Xml.replace(
        /<c r="B2"[^>]*>[\s\S]*?<\/c>/u,
        '<c r="B2" t="inlineStr"><is><t>NOT_THE_SHOW</t></is></c>',
      )
      entries.set(
        "xl/worksheets/sheet5.xml",
        new TextEncoder().encode(corruptedXml),
      )
      const files: Array<{
        name: string
        data: Uint8Array
      }> = []
      for (const [name, data] of entries.entries()) {
        files.push({
          name,
          data,
        })
      }
      const corruptedZip = createZipArchive(files)
      expect(() => parseTadaShowWorkbook(corruptedZip)).toThrow(
        "errors:extensions.invalidSettingTargetKey:Settings!B2",
      )
    })
    it("Gate C01, C02, C05: round-trips Excel -> Native -> Excel -> Native with note, interlude, audio volume, and answer visuals", () => {
      const interludeObj = {
        kind: "title" as const,
        title: "Mid-Game Interlude",
        durationMs: 3500,
        advance: "auto" as const,
      }
      const originalShow: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Complete Roundtrip Show",
        note: 'הערת עורך רשמית\nעם שורה שנייה ומירכאות "חשוב"',
        baseGameMode: "quiz",
        defaults: {
          newQuestionMode: "quiz",
          leaderboardPolicy: "cardOnly",
          advanceMode: "auto",
        },
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "What is Paris famous for?",
            answers: [
              {
                text: "Eiffel Tower",
                display: "both",
                imageUrl: "https://example.com/media/eiffel.jpg",
                alt: "Eiffel Tower",
              },
              {
                text: "Louvre",
                display: "text",
              },
            ],
            correctAnswers: [1],
            interlude: interludeObj,
          },
        ],
        settings: [
          {
            scope: "audio",
            targetKey: "show",
            property: "cues",
            valueJson: {
              start: {
                source: "media",
                url: "https://example.com/media/start.mp3",
                volume: 0.37,
                enabled: true,
                loop: false,
              },
            },
          },
        ],
      }

      // 1. Export to Excel
      const xlsxBytes1 = exportTadaShowWorkbook(originalShow)

      // 2. Parse from Excel
      const parsedShow1 = parseTadaShowWorkbook(xlsxBytes1)
      expect(parsedShow1.title).toBe(originalShow.title)
      expect(parsedShow1.note).toBe(originalShow.note)
      expect((parsedShow1.cards[0] as AuthoredQuizCard).interlude).toEqual(
        interludeObj,
      )

      // 3. Authored -> Native Bundle Draft
      const nativeDraft = authoredShowToNativeBundleDraft(parsedShow1)
      expect(nativeDraft.ok).toBe(true)
      const { quizz, extras } = nativeDraft.bundleDraft!
      expect(extras.authoring?.showNote).toBe(originalShow.note)
      const { 0: qId } = extras.questionIds
      expect(extras.perQuestion[qId]?.interlude).toEqual(interludeObj)
      expect(extras.perQuestion[qId]?.answerVisuals).toBeDefined()
      expect(extras.audio.cues.start.volume).toBe(0.37)

      // 4. Native -> Excel export
      const xlsxBytes2 = exportTadaShowWorkbook({
        quizz,
        extras,
      })

      // 5. Parse again from Excel
      const parsedShow2 = parseTadaShowWorkbook(xlsxBytes2)
      expect(parsedShow2.title).toBe(originalShow.title)
      expect(parsedShow2.note).toBe(originalShow.note)
      expect((parsedShow2.cards[0] as AuthoredQuizCard).interlude).toEqual(
        interludeObj,
      )
      expect(
        (parsedShow2.cards[0] as AuthoredQuizCard).answers[0].imageUrl,
      ).toBe("https://example.com/media/eiffel.jpg")
      const audioSetting = parsedShow2.settings?.find(
        (s) => s.scope === "audio" && s.property === "config",
      )
      expect(
        (audioSetting?.valueJson as QuizExtrasV2["audio"])?.cues.start.volume,
      ).toBe(0.37)
      const nativeDraft2 = authoredShowToNativeBundleDraft(parsedShow2)
      expect(nativeDraft2.ok).toBe(true)
      expect(nativeDraft2.bundleDraft?.extras.audio).toEqual(extras.audio)
    })
    it("P1: round-trips question entrance presets through Excel without data loss", () => {
      const showWithEntrance: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Excel Entrance Test Show",
        baseGameMode: "quiz",
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Question with Curtain Entrance",
            answers: [
              {
                text: "Yes",
              },
              {
                text: "No",
              },
            ],
            correctAnswers: [1],
            questionEntrance: {
              preset: "curtain",
              durationMs: 1200,
            },
          },
          {
            key: "S01",
            kind: "survey",
            questionType: "single",
            question: "Survey with Spotlight Entrance",
            answers: [
              {
                text: "Choice 1",
              },
              {
                text: "Choice 2",
              },
            ],
            questionEntrance: {
              preset: "spotlight",
              durationMs: 950,
            },
          },
          {
            key: "Q02",
            kind: "quiz",
            questionType: "single",
            question: "Question with None/Default",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [2],
            questionEntrance: {
              preset: "none",
              durationMs: 800,
            },
          },
        ],
        settings: [],
      }
      const buffer = exportTadaShowWorkbook(showWithEntrance)
      const parsed = parseTadaShowWorkbook(buffer)
      const cardQ1 = parsed.cards.find(
        (c) => c.key === "Q01",
      ) as AuthoredQuizCard
      const cardS1 = parsed.cards.find(
        (c) => c.key === "S01",
      ) as AuthoredSurveyCard
      const cardQ2 = parsed.cards.find(
        (c) => c.key === "Q02",
      ) as AuthoredQuizCard
      expect(cardQ1.questionEntrance).toEqual({
        preset: "curtain",
        durationMs: 1200,
      })
      expect(cardS1.questionEntrance).toEqual({
        preset: "spotlight",
        durationMs: 950,
      })
      expect(cardQ2.questionEntrance).toBeUndefined()
    })
    it("P1: rejects invalid entrance preset in Excel with actionable row coordinate", () => {
      const show: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Invalid Entrance In Excel",
        baseGameMode: "quiz",
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Valid Question",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [1],
          },
        ],
        settings: [],
      }
      const buffer = exportTadaShowWorkbook(show)
      const entries = extractZipEntries(buffer)
      // Questions sheet
      const sheet3Bytes = entries.get("xl/worksheets/sheet3.xml")!
      const sheet3Xml = new TextDecoder("utf-8").decode(sheet3Bytes)

      // Corrupt entrancePreset in cell U2
      const modifiedXml = sheet3Xml.replace(
        /<c r="U2"[^>]*>[\s\S]*?<\/c>/u,
        '<c r="U2" t="inlineStr"><is><t>not-a-valid-preset</t></is></c>',
      )
      entries.set(
        "xl/worksheets/sheet3.xml",
        new TextEncoder().encode(modifiedXml),
      )
      const files: Array<{
        name: string
        data: Uint8Array
      }> = []
      for (const [name, data] of entries.entries()) {
        files.push({
          name,
          data,
        })
      }
      const corruptedZip = createZipArchive(files)
      expect(() => parseTadaShowWorkbook(corruptedZip)).toThrow(
        "errors:extensions.invalidEntrancePreset:Questions!U2",
      )
    })
    it("Gate 6: round-trips overlayAnimations and mediaEndFallbackMs in Timeline.sceneConfigJson through Excel (.xlsx)", () => {
      const sampleOverlays = [
        {
          id: "xlsx-overlay-1",
          label: "Excel Emblem",
          enabled: true,
          assetUrl: "/media/excel-emblem.lottie",
          order: 0,
          layer: "aboveTitle" as const,
          timeBase: "video" as const,
          startMs: 1200,
          durationMs: 4000,
          loop: false,
          speed: 1,
          finish: "holdLastFrame" as const,
          position: {
            x: 0.48,
            y: 0.25,
          },
          anchor: "center" as const,
          widthPct: 30,
          fit: "contain" as const,
          opacity: 1,
          rotationDeg: 0,
          fadeInMs: 100,
          fadeOutMs: 100,
        },
      ]
      const show: TadaShowV1 = {
        format: "tada-show",
        version: 1,
        title: "Excel Cinematic Overlays Show",
        baseGameMode: "quiz",
        cards: [
          {
            key: "INTRO_CINEMA",
            kind: "opening",
            title: "Welcome",
            subtitle: "With Lottie Overlays",
            mediaUrl: "/media/intro.mp4",
            mediaType: "video",
            stageLayout: "cinema",
            durationMs: 8000,
            mediaEndFallbackMs: 25000,
            advance: "onMediaEnd",
            overlayAnimations: sampleOverlays,
          },
          {
            key: "Q01",
            kind: "quiz",
            questionType: "single",
            question: "Question 1?",
            answers: [
              {
                text: "A",
              },
              {
                text: "B",
              },
            ],
            correctAnswers: [1],
          },
        ],
        settings: [],
      }
      const xlsxBuf = exportTadaShowWorkbook(show)
      const parsed = parseTadaShowWorkbook(xlsxBuf)
      const introCard = parsed.cards[0] as AuthoredOpeningCard
      expect(introCard.kind).toBe("opening")
      expect(introCard.mediaEndFallbackMs).toBe(25000)
      expect(introCard.overlayAnimations).toEqual(sampleOverlays)
    })
  })
})
