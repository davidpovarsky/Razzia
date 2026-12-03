import { MAX_ANSWERS, QUESTION_LEAD_IN_SECONDS } from "@razzia/common/constants"
import { tadaShowV1Schema, type TadaShowV1 } from "./show-authoring-schema"

export interface SimpleShowCell {
  value: string
  rowNumber?: number
}

export class SimpleShowSheetError extends Error {
  readonly messageKey: string
  readonly sheet: string
  readonly row: number
  readonly column: string

  constructor(
    key: string,
    {
      sheet,
      row,
      columnIndex = 0,
    }: { sheet: string; row: number; columnIndex?: number },
  ) {
    let remaining = columnIndex + 1
    let column = ""

    while (remaining > 0) {
      remaining -= 1
      column = String.fromCharCode(65 + (remaining % 26)) + column
      remaining = Math.floor(remaining / 26)
    }

    const messageKey = `extensions:showImport.${key}`
    super(`${messageKey}:${sheet}!${column}${row}`)
    this.name = "SimpleShowSheetError"
    this.messageKey = messageKey
    this.sheet = sheet
    this.row = row
    this.column = column
  }
}

const normalizeHeader = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/gu, "")

function identifyColumn(header: string): string | undefined {
  const normalized = normalizeHeader(header)
  const fixed: Record<string, string> = {
    question: "question",
    questiontext: "question",
    שאלה: "question",
    טקסטהשאלה: "question",
    correct: "correct",
    correctanswer: "correct",
    correctanswers: "correct",
    תשובהנכונה: "correct",
    תשובותנכונות: "correct",
    נכונה: "correct",
    timer: "timer",
    time: "timer",
    timeseconds: "timer",
    טיימר: "timer",
    זמן: "timer",
    זמןבשניות: "timer",
    type: "type",
    mode: "type",
    playmode: "type",
    סוג: "type",
    סוגשאלה: "type",
    מצב: "type",
  }

  if (Object.hasOwn(fixed, normalized)) {
    return fixed[normalized]
  }

  const answer = /^(?:answer|תשובה)([1-5])$/u.exec(normalized)

  return answer ? `answer${answer[1]}` : undefined
}

/** One data row becomes one native quiz/survey card. No alternate game model. */
export function parseSimpleShowSheet(
  rows: SimpleShowCell[][],
  sheetName: string,
  title = "Imported game",
): TadaShowV1 {
  const header = rows[0] ?? []
  const columns = new Map<string, number>()
  for (let index = 0; index < header.length; index += 1) {
    const raw = header[index]?.value ?? ""

    if (!raw) {
      continue
    }

    const key = identifyColumn(raw)

    if (!key) {
      throw new SimpleShowSheetError("simpleUnknownColumns", {
        sheet: sheetName,
        row: header[index]?.rowNumber ?? 1,
        columnIndex: index,
      })
    }

    if (columns.has(key)) {
      throw new SimpleShowSheetError("simpleDuplicateColumn", {
        sheet: sheetName,
        row: header[index]?.rowNumber ?? 1,
        columnIndex: index,
      })
    }

    columns.set(key, index)
  }

  if (!["question", "answer1", "answer2"].every((key) => columns.has(key))) {
    throw new SimpleShowSheetError("simpleMissingColumns", {
      sheet: sheetName,
      row: 1,
    })
  }

  const cards: TadaShowV1["cards"] = []
  for (let index = 1; index < rows.length; index += 1) {
    const cells = rows[index]

    if (!cells.some((cell) => cell.value.trim())) {
      continue
    }

    const row = cells.find((cell) => cell.rowNumber)?.rowNumber ?? index + 1
    const value = (key: string) => {
      const column = columns.get(key)

      return column === undefined ? "" : (cells[column]?.value.trim() ?? "")
    }
    const fail = (key: string, field: string): never => {
      throw new SimpleShowSheetError(key, {
        sheet: sheetName,
        row,
        columnIndex: columns.get(field) ?? 0,
      })
    }
    // Reject values in unlabelled columns instead of silently losing content.
    for (let cell = 0; cell < cells.length; cell += 1) {
      if (cells[cell]?.value && !header[cell]?.value) {
        throw new SimpleShowSheetError("simpleUnknownColumns", {
          sheet: sheetName,
          row,
          columnIndex: cell,
        })
      }
    }
    const question = value("question")

    if (!question) {
      fail("simpleQuestionRequired", "question")
    }

    const answers: Array<{ text: string; display: "text" }> = []
    let foundGap = false
    for (let number = 1; number <= MAX_ANSWERS; number += 1) {
      const text = value(`answer${number}`)

      if (!text) {
        foundGap = true
      } else {
        if (foundGap) {
          fail("simpleAnswerGap", `answer${number}`)
        }

        answers.push({ text, display: "text" })
      }
    }

    if (answers.length < 2) {
      fail("simpleAnswersRequired", "answer2")
    }

    const rawType = value("type").toLowerCase()
    const type = (() => {
      if (!rawType) {
        return undefined
      }

      if (["quiz", "חידון", "טריוויה"].includes(rawType)) {
        return "quiz"
      }

      if (["survey", "poll", "סקר"].includes(rawType)) {
        return "survey"
      }

      return fail("simpleTypeInvalid", "type")
    })()
    const rawCorrect = value("correct")
    const correct = /^[—–]$/u.test(rawCorrect) ? "" : rawCorrect
    const kind = type ?? (correct ? "quiz" : "survey")

    if (kind === "quiz" && !correct) {
      fail("simpleCorrectRequired", "correct")
    }

    if (kind === "survey" && correct) {
      fail("simpleSurveyCorrect", "correct")
    }

    const correctAnswers: number[] = []

    if (correct) {
      const parts = correct.split(/[;,]/u).map((part) => part.trim())

      if (!parts.every((part) => /^\d+$/u.test(part))) {
        fail("simpleCorrectInvalid", "correct")
      }

      for (const part of parts) {
        const number = Number(part)

        if (
          number < 1 ||
          number > answers.length ||
          correctAnswers.includes(number)
        ) {
          fail("simpleCorrectInvalid", "correct")
        }

        correctAnswers.push(number)
      }
    }

    const rawTimer = value("timer")
    const timeSeconds = rawTimer ? Number(rawTimer) : 20

    if (
      (rawTimer && !/^(?:-1|\d+)$/u.test(rawTimer)) ||
      !Number.isSafeInteger(timeSeconds) ||
      (timeSeconds !== -1 && timeSeconds < 1)
    ) {
      fail("simpleTimerInvalid", "timer")
    }

    const base = {
      key: `Q${String(cards.length + 1).padStart(3, "0")}`,
      question,
      answers,
      timeSeconds,
      cooldownSeconds: QUESTION_LEAD_IN_SECONDS,
      penalty: 0,
    }

    if (kind === "survey") {
      cards.push({ ...base, kind, questionType: "single", maxPoints: 0 })
    } else {
      cards.push({
        ...base,
        kind,
        questionType: correctAnswers.length > 1 ? "multi" : "single",
        correctAnswers,
        maxPoints: 1000,
      })
    }
  }

  if (cards.length === 0) {
    throw new SimpleShowSheetError("simpleEmpty", { sheet: sheetName, row: 2 })
  }

  const baseGameMode = cards.every((card) => card.kind === "survey")
    ? "survey"
    : "quiz"

  return tadaShowV1Schema.parse({
    format: "tada-show",
    version: 1,
    title: title.trim() || "Imported game",
    baseGameMode,
    defaults: {
      newQuestionMode: baseGameMode,
      leaderboardPolicy: "cardOnly",
      advanceMode: "auto",
    },
    cards,
    settings: [],
  })
}
