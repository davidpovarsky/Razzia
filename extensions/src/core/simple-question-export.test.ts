import { describe, expect, it } from "vitest"
import { readPublicQuestionLibrary } from "../server/api/public-question-library"
import {
  createZipArchive,
  exportSimpleShowQuestions,
  extractZipEntries,
  generateSimpleShowWorkbookTemplate,
  MAX_SIMPLE_SHOW_QUESTIONS,
  parseTadaShowWorkbook,
} from "./show-workbook"
import { preflightShowImport } from "./show-import-preflight"
import {
  getSimpleQuestionExportIssue,
  simpleQuestionExportContent,
  type SimpleQuestionCard,
} from "./simple-question-export"

const fixtures = () =>
  parseTadaShowWorkbook(generateSimpleShowWorkbookTemplate()).cards.filter(
    (card): card is SimpleQuestionCard =>
      card.kind === "quiz" || card.kind === "survey",
  )

describe("Simple question exports through the original workbook importer", () => {
  it.each(["en", "he"] as const)(
    "preserves quiz, survey, five answers and multiple correct answers in %s",
    (locale) => {
      const cards = fixtures()
      cards[0].timeSeconds = -1
      const before = structuredClone(cards)
      const bytes = exportSimpleShowQuestions(cards, {
        locale,
        sources: ["Game one", "Game two", "Game one"],
      })
      const parsed = parseTadaShowWorkbook(bytes, "Selected.xlsx")
      expect(
        parsed.cards.map((card) =>
          simpleQuestionExportContent(card as SimpleQuestionCard),
        ),
      ).toEqual(cards.map(simpleQuestionExportContent))
      expect(preflightShowImport(bytes, "Selected.xlsx").ok).toBe(true)
      expect(cards).toEqual(before)

      const entries = extractZipEntries(bytes)
      const decode = new TextDecoder()
      const questionXml = decode.decode(entries.get("xl/worksheets/sheet1.xml"))
      expect(questionXml).toContain('state="frozen"')
      expect(questionXml).toContain('<autoFilter ref="A1:I4"/>')
      expect(questionXml).toContain('s="3"')
      expect(questionXml).not.toContain("<f>")
      expect(decode.decode(entries.get("xl/workbook.xml"))).toContain(
        'name="Questions"',
      )
      expect(decode.decode(entries.get("xl/workbook.xml"))).toContain(
        'name="Help"',
      )
      expect(decode.decode(entries.get("xl/worksheets/sheet2.xml"))).toContain(
        "Game two",
      )
      expect([...entries.keys()].some((name) => /vba|macro/iu.test(name))).toBe(
        false,
      )
    },
  )

  it("accepts an ordinary edited row through the unchanged parser", () => {
    const entries = extractZipEntries(exportSimpleShowQuestions(fixtures()))
    const encoder = new TextEncoder()
    const decoder = new TextDecoder()
    const original = decoder.decode(entries.get("xl/worksheets/sheet1.xml"))
    const edited = original
      .replace("What is the capital of France?", "Which city is in France?")
      .replace(
        '<c r="H2" s="2" t="inlineStr"><is><t>20</t>',
        '<c r="H2" s="2" t="inlineStr"><is><t>35</t>',
      )
    expect(edited).not.toBe(original)
    entries.set("xl/worksheets/sheet1.xml", encoder.encode(edited))
    const bytes = createZipArchive(
      [...entries].map(([name, data]) => ({ name, data })),
    )
    const parsed = parseTadaShowWorkbook(bytes)
    expect(parsed.cards[0]).toMatchObject({
      question: "Which city is in France?",
      timeSeconds: 35,
      correctAnswers: [2],
    })
    expect(preflightShowImport(bytes, "Edited.xlsx").ok).toBe(true)
  })

  it("checks every current published game without including dependent or unverified questions", () => {
    const entries = readPublicQuestionLibrary()
    let exported = 0
    for (const gameId of new Set(entries.map((entry) => entry.gameId))) {
      const compatible = entries.filter(
        (entry) =>
          entry.gameId === gameId &&
          !entry.reason &&
          entry.card &&
          !getSimpleQuestionExportIssue(entry.card),
      )

      if (!compatible.length) {
        continue
      }

      const cards = compatible.map((entry) => entry.card!)
      const bytes = exportSimpleShowQuestions(cards)
      const parsed = parseTadaShowWorkbook(bytes)
      expect(
        parsed.cards.map((card) =>
          simpleQuestionExportContent(card as SimpleQuestionCard),
        ),
        gameId,
      ).toEqual(cards.map(simpleQuestionExportContent))
      expect(preflightShowImport(bytes, `${gameId}.xlsx`).ok, gameId).toBe(true)
      exported += cards.length
    }
    expect(exported).toBeGreaterThan(0)
    expect(
      entries.filter((entry) => entry.reason).every((entry) => !entry.card),
    ).toBe(true)
  })

  it("requires explicit handling of media, custom settings and nonrepresentable question types", () => {
    const [base] = fixtures()
    expect(
      getSimpleQuestionExportIssue({
        ...base,
        media: { type: "image", url: "/media/picture.png" },
      }),
    ).toBe("media")
    expect(getSimpleQuestionExportIssue({ ...base, cooldownSeconds: 3 })).toBe(
      "settings",
    )
    expect(getSimpleQuestionExportIssue({ ...base, maxPoints: 250 })).toBe(
      "settings",
    )
    expect(
      getSimpleQuestionExportIssue({ ...base, note: "Keep this explanation" }),
    ).toBe("settings")
    expect(
      getSimpleQuestionExportIssue({ ...base, timeSeconds: 0 }),
    ).toBeDefined()
    expect(getSimpleQuestionExportIssue({ ...base, extraJson: {} })).toBe(
      "settings",
    )
    // Non-empty extraJson is rejected by the original authored schema.
    expect(
      getSimpleQuestionExportIssue({
        ...base,
        extraJson: { source: "Retain" },
      }),
    ).toBe("invalid")
    expect(
      getSimpleQuestionExportIssue({ ...base, questionType: "multi" }),
    ).toBe("type")
    expect(() =>
      exportSimpleShowQuestions([{ ...base, cooldownSeconds: 3 }]),
    ).toThrow("cannot be exported")
  })

  it.each(["=SUM(1,2)", "@Important", " padded ", "bad\u0000text"])(
    "never silently changes text %j",
    (question) => {
      const card = { ...fixtures()[0], question }
      expect(getSimpleQuestionExportIssue(card)).toBe("invalid")
      expect(() => exportSimpleShowQuestions([card])).toThrow(
        "cannot be exported",
      )
    },
  )

  it("retains negative numeric answer text and rejects invalid answer keys", () => {
    const [base] = fixtures()
    const card = {
      ...base,
      answers: [
        { text: "-2", display: "text" as const },
        { text: "+3", display: "text" as const },
      ],
    }
    expect(getSimpleQuestionExportIssue(card)).toBeUndefined()
    expect(
      parseTadaShowWorkbook(exportSimpleShowQuestions([card])).cards[0],
    ).toMatchObject({ answers: card.answers })
    expect(getSimpleQuestionExportIssue({ ...card, correctAnswers: [9] })).toBe(
      "invalid",
    )
  })

  it("keeps the complete source map within the worksheet row limit at the maximum question count", () => {
    const [card] = fixtures()
    const cards = Array.from({ length: MAX_SIMPLE_SHOW_QUESTIONS }, () => card)
    const sources = cards.map((_, index) => `Source question ${index + 1}`)
    const bytes = exportSimpleShowQuestions(cards, { sources })
    const entries = extractZipEntries(bytes)
    const help = new TextDecoder().decode(
      entries.get("xl/worksheets/sheet2.xml"),
    )
    expect([...help.matchAll(/<row\b/gu)].length).toBeLessThanOrEqual(2000)
    expect(help).toContain(`Source question ${MAX_SIMPLE_SHOW_QUESTIONS}`)
    expect(help).toContain("Questions!A2000")
    expect(parseTadaShowWorkbook(bytes).cards).toHaveLength(
      MAX_SIMPLE_SHOW_QUESTIONS,
    )
  })

  it("fails closed on empty, oversized or mismatched source selections", () => {
    const [card] = fixtures()
    expect(() => exportSimpleShowQuestions([])).toThrow("count")
    expect(() =>
      exportSimpleShowQuestions(
        Array.from({ length: MAX_SIMPLE_SHOW_QUESTIONS + 1 }, () => card),
      ),
    ).toThrow("count")
    expect(() =>
      exportSimpleShowQuestions(fixtures(), { sources: ["Wrong count"] }),
    ).toThrow("source labels")
  })
})
