import { describe, expect, it } from "vitest"
import { quizzValidator } from "@razzia/common/validators/quizz"
import {
  createZipArchive,
  extractZipEntries,
  generateSimpleShowWorkbookBlankTemplate,
  generateSimpleShowWorkbookTemplate,
  generateTadaShowWorkbookTemplate,
  parseTadaShowWorkbook,
} from "./show-workbook"
import { preflightShowImport } from "./show-import-preflight"

const encode = new TextEncoder()
const decode = new TextDecoder()
const headers = [
  "Question",
  "Answer 1",
  "Answer 2",
  "Answer 3",
  "Answer 4",
  "Answer 5",
  "Correct",
  "Timer",
  "Type",
]
const quiz = ["What is 2 + 2?", "3", "4", "", "", "", "2", "20", "quiz"]
const xml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

function workbook(
  rows: string[][],
  options: {
    sheetName?: string
    rowNumbers?: number[]
    extraSheet?: boolean
    formula?: boolean
  } = {},
) {
  const entries = extractZipEntries(generateSimpleShowWorkbookBlankTemplate())
  const rowXml = rows
    .map((cells, index) => {
      const row = options.rowNumbers?.[index] ?? index + 1
      const data = cells
        .map(
          (cell, col) =>
            `<c r="${String.fromCharCode(65 + col)}${
              row
            }" t="inlineStr"><is><t>${xml(cell)}</t></is></c>`,
        )
        .join("")

      return `<row r="${row}">${data}</row>`
    })
    .join("")
  let data = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
    rowXml
  }</sheetData></worksheet>`

  if (options.formula) {
    data = data.replace(
      '<c r="G2" t="inlineStr"><is><t>2</t></is></c>',
      '<c r="G2"><f>1+1</f><v>2</v></c>',
    )
  }

  entries.set("xl/worksheets/sheet1.xml", encode.encode(data))
  let manifest = decode.decode(entries.get("xl/workbook.xml"))

  if (options.sheetName) {
    manifest = manifest.replace(
      'name="Questions"',
      `name="${xml(options.sheetName)}"`,
    )
  }

  if (options.extraSheet) {
    manifest = manifest.replace('name="Help"', 'name="MoreQuestions"')
    entries.set("xl/worksheets/sheet2.xml", encode.encode(data))
  }

  entries.set("xl/workbook.xml", encode.encode(manifest))

  return createZipArchive(
    [...entries].map(([name, bytes]) => ({ name, data: bytes })),
  )
}

describe("Simple Excel game import", () => {
  it.each(["en", "he"] as const)(
    "converts the %s template through preflight to native quiz, survey and five-answer multi-choice",
    (locale) => {
      const result = preflightShowImport(
        generateSimpleShowWorkbookTemplate(locale),
        "משחק המשפחה.xlsx",
      )
      expect(result.ok).toBe(true)
      expect(result.summary).toMatchObject({
        title: "משחק המשפחה",
        totalCards: 3,
        quizCount: 2,
        surveyCount: 1,
      })
      const { questions } = quizzValidator.parse(
        result.normalizedBundleDraft?.quizz,
      )
      expect(questions).toHaveLength(3)
      expect(questions[0].solutions).toEqual([1])
      expect(questions[1].solutions).toBeUndefined()
      expect(questions[2]).toMatchObject({
        type: "multi",
        solutions: [0, 2, 4],
      })
      expect(questions[2].answers).toHaveLength(5)
    },
  )

  it("has a blank fill-in template with no accidental example questions", () => {
    const result = preflightShowImport(
      generateSimpleShowWorkbookBlankTemplate("he"),
      "New.xlsx",
    )
    expect(result.ok).toBe(false)
    expect(result.issues[0]).toMatchObject({
      messageKey: "extensions:showImport.simpleEmpty",
      path: "Questions!A2",
    })
  })

  it("accepts reordered Hebrew headings, Unicode/newlines and a custom sheet name", () => {
    const bytes = workbook(
      [
        ["זמן בשניות", "תשובה 2", "שאלה", "תשובה 1", "תשובה נכונה", "סוג"],
        ["-1", "ארבע", "כמה הם\nשתיים ועוד שתיים?", "שלוש", "2", "חידון"],
      ],
      { sheetName: "שאלות המשחק" },
    )
    const parsed = parseTadaShowWorkbook(bytes, "Family.xlsx")
    expect(parsed.title).toBe("Family")
    expect(parsed.cards[0]).toMatchObject({
      kind: "quiz",
      timeSeconds: -1,
      correctAnswers: [2],
      question: "כמה הם\nשתיים ועוד שתיים?",
    })
  })

  it.each(["", "—"])(
    "infers a survey for absent Type and Correct=%s, with default 20-second timer",
    (correct) => {
      const row = [...quiz]
      row[6] = correct
      row[7] = ""
      const parsed = parseTadaShowWorkbook(
        workbook([headers.slice(0, 8), row.slice(0, 8)]),
      )
      expect(parsed.cards[0]).toMatchObject({
        kind: "survey",
        timeSeconds: 20,
        maxPoints: 0,
      })
      expect(parsed.baseGameMode).toBe("survey")
    },
  )

  it("infers quiz/multi from valid numbers when Type is blank", () => {
    const row = [...quiz]
    row[6] = "1;2"
    row[8] = ""
    expect(
      parseTadaShowWorkbook(workbook([headers, row])).cards[0],
    ).toMatchObject({
      kind: "quiz",
      questionType: "multi",
      correctAnswers: [1, 2],
    })
  })

  it.each(["", "—"])(
    "rejects an explicitly declared quiz with Correct=%s",
    (correct) => {
      const row = [...quiz]
      row[6] = correct
      const result = preflightShowImport(workbook([headers, row]))
      expect(result.ok).toBe(false)
      expect(result.issues[0]).toMatchObject({
        messageKey: "extensions:showImport.simpleCorrectRequired",
        path: "Questions!G2",
        sheet: "Questions",
        row: 2,
        column: "G",
      })
    },
  )

  it("rejects correct answers on a survey", () => {
    const row = [...quiz]
    row[8] = "survey"
    expect(
      preflightShowImport(workbook([headers, row])).issues[0].messageKey,
    ).toBe("extensions:showImport.simpleSurveyCorrect")
  })

  it.each(["2a", "1.5", "1;1", "3", "0", "1;", "1;two"])(
    "rejects invalid correct-answer list %s without truncation or remapping",
    (correct) => {
      const row = [...quiz]
      row[6] = correct
      expect(
        preflightShowImport(workbook([headers, row])).issues[0],
      ).toMatchObject({
        messageKey: "extensions:showImport.simpleCorrectInvalid",
        path: "Questions!G2",
      })
    },
  )

  it.each([
    "0",
    "-2",
    "1.5",
    "20 seconds",
    "1e3",
    "Infinity",
    "9007199254740992",
  ])("rejects invalid Timer=%s", (timer) => {
    const row = [...quiz]
    row[7] = timer
    expect(
      preflightShowImport(workbook([headers, row])).issues[0],
    ).toMatchObject({
      messageKey: "extensions:showImport.simpleTimerInvalid",
      path: "Questions!H2",
    })
  })

  it("refuses a gap between answers instead of changing their numbers", () => {
    const row = [...quiz]
    row[2] = ""
    row[3] = "4"
    expect(
      preflightShowImport(workbook([headers, row])).issues[0],
    ).toMatchObject({
      messageKey: "extensions:showImport.simpleAnswerGap",
      path: "Questions!D2",
    })
  })

  it("refuses missing questions and insufficient answers", () => {
    const noQuestion = [...quiz]
    noQuestion[0] = ""
    const oneAnswer = [...quiz]
    oneAnswer[2] = ""
    expect(
      preflightShowImport(workbook([headers, noQuestion])).issues[0].messageKey,
    ).toBe("extensions:showImport.simpleQuestionRequired")
    expect(
      preflightShowImport(workbook([headers, oneAnswer])).issues[0].messageKey,
    ).toBe("extensions:showImport.simpleAnswersRequired")
  })

  it("preserves physical Excel coordinates after empty rows", () => {
    const invalid = [...quiz]
    invalid[6] = "4"
    const result = preflightShowImport(
      workbook([headers, [], invalid], {
        sheetName: "שאלות",
        rowNumbers: [1, 2, 8],
      }),
    )
    expect(result.issues[0]).toMatchObject({
      messageKey: "extensions:showImport.simpleCorrectInvalid",
      path: "שאלות!G8",
      row: 8,
      column: "G",
    })
  })

  it("rejects typo/unknown and duplicate columns instead of silently ignoring content", () => {
    const typo = [...headers]
    typo[6] = "Corretc"
    expect(
      preflightShowImport(workbook([typo, quiz])).issues[0].messageKey,
    ).toBe("extensions:showImport.simpleUnknownColumns")
    expect(
      preflightShowImport(workbook([[...headers, "Correct"], quiz])).issues[0]
        .messageKey,
    ).toBe("extensions:showImport.simpleDuplicateColumn")
    expect(
      preflightShowImport(workbook([headers, [...quiz, "unlabelled"]]))
        .issues[0].path,
    ).toBe("Questions!J2")
  })

  it("rejects multiple data sheets rather than silently dropping another sheet", () => {
    expect(
      preflightShowImport(workbook([headers, quiz], { extraSheet: true }))
        .issues[0].messageKey,
    ).toBe("extensions:showImport.simpleMultipleSheets")
  })

  it("uses the same formula rejection and coordinate as advanced workbooks", () => {
    const result = preflightShowImport(
      workbook([headers, quiz], { formula: true }),
    )
    expect(result.ok).toBe(false)
    expect(result.issues[0]).toMatchObject({
      sheet: "Questions",
      row: 2,
      column: "G",
    })
    expect(result.issues[0].messageKey).toContain("formulaCellForbidden")
  })

  it("rejects files above 5 MiB and worksheets above 2,000 physical rows", () => {
    expect(() =>
      parseTadaShowWorkbook(new Uint8Array(5 * 1024 * 1024 + 1)),
    ).toThrow("errors:extensions.fileTooLarge")
    const rows = [headers, ...Array.from({ length: 2000 }, () => [])]
    expect(() => parseTadaShowWorkbook(workbook(rows))).toThrow(
      "errors:extensions.sheetRowsExceeded:Questions",
    )
  })

  it("keeps advanced import and all eleven screen kinds, with bundled sample media", () => {
    const result = preflightShowImport(
      generateTadaShowWorkbookTemplate(),
      "advanced.xlsx",
    )
    expect(result.ok).toBe(true)
    expect(
      new Set(result.summary?.timelinePreview.map((card) => card.kind)).size,
    ).toBe(11)
    expect(result.summary?.totalCards).toBe(12)
    const parsed = parseTadaShowWorkbook(generateTadaShowWorkbookTemplate())
    const first = parsed.cards.find((card) => card.key === "Q01")
    expect(first?.kind === "quiz" && first.answers[0].imageUrl).toBe(
      "/tadazz-show/originals/royal-quiz/backdrop.png",
    )
  })
  it("rejects an unsupported Type and missing required headers", () => {
    const row = [...quiz]
    row[8] = "truefalse"
    expect(
      preflightShowImport(workbook([headers, row])).issues[0],
    ).toMatchObject({
      messageKey: "extensions:showImport.simpleTypeInvalid",
      path: "Questions!I2",
    })
    expect(
      preflightShowImport(
        workbook([
          ["Question", "Answer 1"],
          ["Question?", "A"],
        ]),
      ).issues[0].messageKey,
    ).toBe("extensions:showImport.simpleMissingColumns")
  })

  it("never retries an incomplete advanced workbook as a simple file", () => {
    const entries = extractZipEntries(generateTadaShowWorkbookTemplate())
    const manifest = decode
      .decode(entries.get("xl/workbook.xml"))
      .replace('name="Show"', 'name="RenamedShow"')
    entries.set("xl/workbook.xml", encode.encode(manifest))
    const result = preflightShowImport(
      createZipArchive([...entries].map(([name, data]) => ({ name, data }))),
    )
    expect(result.ok).toBe(false)
    expect(result.issues[0].messageKey).toBe(
      "errors:extensions.missingSheet:Show",
    )
  })
})
