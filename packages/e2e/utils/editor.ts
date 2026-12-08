import { expect, type Page } from "@playwright/test"
import type { Question, Quizz } from "@razzia/common/types/game"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
} from "@razzia/extensions/core"
import { CONFIG_PATH } from "@razzia/e2e/utils/constants"
import { t } from "@razzia/e2e/utils/i18n"
import { loginManager } from "@razzia/e2e/utils/manager"
import fs from "fs"
import { join } from "path"

export const openQuizzTab = async (page: Page) => {
  await loginManager(page)
  await page
    .getByRole("button", { name: t("manager:tabs.quizz"), exact: true })
    .click()
}

/** Studio V5 opens its advanced workspace directly; the retired mode switch stays absent. */
export const expectAdvancedEditor = async (page: Page) => {
  await expect(page.getByTestId("editor-timeline")).toBeVisible()
  await expect(page.getByTestId("studio-card-type-select")).toBeVisible()
  await expect(page.getByTestId("editor-mode-simple")).toHaveCount(0)
  await expect(page.getByTestId("editor-mode-advanced")).toHaveCount(0)
}

export const quizzRow = (page: Page, subject: string) =>
  page.getByText(subject, { exact: true }).locator("..")

export const numberSetting = (page: Page, label: string) =>
  page.getByRole("spinbutton", { name: label, exact: true })

export const switchSetting = (page: Page, label: string) =>
  page.getByRole("switch", { name: label, exact: true })

export const selectOption = async (
  page: Page,
  label: string,
  option: string,
) => {
  await page.getByRole("combobox", { name: label, exact: true }).click()
  await page.getByRole("option", { name: option }).click()
}

export const answerInput = (page: Page, index: number) =>
  page.getByPlaceholder(t("quizz:addAnswerPlaceholder")).nth(index)

export const solutionPicker = (page: Page, index: number) =>
  page.getByRole("button", {
    name: t("quizz:markCorrect", { label: String(index + 1) }),
  })

export const toggleSolution = async (page: Page, index: number) => {
  await solutionPicker(page, index).click()
}

export const addAnswer = async (page: Page) => {
  await page.getByRole("button", { name: t("quizz:addAnswer") }).click()
}

export const saveQuizz = async (
  page: Page,
  message = t("quizz:quizzSaved"),
) => {
  const editorUrl = page.url()
  const [saved] = await Promise.all([
    page.waitForResponse((response) => {
      const method = response.request().method()
      const path = new URL(response.url()).pathname

      return (
        (method === "POST" && path === "/api/extensions/quizzes") ||
        (method === "PUT" && /^\/api\/extensions\/quizzes\/[^/]+$/u.test(path))
      )
    }),
    page.getByTestId("editor-save-btn").click(),
  ])

  if (saved.request().method() === "PUT") {
    expect(saved.status()).toBe(200)
  } else {
    expect([200, 201]).toContain(saved.status())
  }

  await expect(page.getByText(message)).toBeVisible()
  await expect(page).toHaveURL(editorUrl)
}

export const readQuizz = (subject: string): Quizz | undefined => {
  const dir = join(CONFIG_PATH, "quizz")

  return fs
    .readdirSync(dir)
    .map(
      (file) => JSON.parse(fs.readFileSync(join(dir, file), "utf-8")) as Quizz,
    )
    .find((quizz) => quizz.subject === subject)
}

const DEFAULT_SEED_QUESTIONS: Question[] = [
  {
    type: "single",
    question: "Question to edit",
    answers: ["Yes", "No"],
    solutions: [0],
    cooldown: 5,
    time: 20,
  },
]

export const seedQuizz = (
  subject: string,
  {
    gameMode = "quiz",
    questions = DEFAULT_SEED_QUESTIONS,
    leaderboard,
  }: Partial<Pick<Quizz, "gameMode" | "questions">> & {
    leaderboard?: "upstream"
  } = {},
) => {
  const id = subject.toLowerCase().replace(/\W+/gu, "-")
  const quizz = { id, gameMode, subject, questions }

  fs.writeFileSync(
    join(CONFIG_PATH, "quizz", `${id}.json`),
    JSON.stringify(quizz),
  )

  // Intermediate boards are opt-in; the production V2 default is cardOnly.
  if (leaderboard) {
    const extras = createDefaultQuizExtrasV2(
      id,
      questions.map(() => crypto.randomUUID()),
      computeCanonicalBaseDigest(quizz),
    )
    extras.defaults.showTheme = {
      id: "razzia-original",
      version: "1.0.0",
      overrides: {},
    }
    extras.defaults.leaderboardPolicy = leaderboard
    extras.leaderboard = { mode: leaderboard }
    const sidecarDir = join(CONFIG_PATH, "extensions", "quizzes")
    fs.mkdirSync(sidecarDir, { recursive: true })
    fs.writeFileSync(join(sidecarDir, `${id}.json`), JSON.stringify(extras))
  }
}

/** Existing Studio card composition: selection and action visibility are separate. */
export const questionCard = (page: Page, index: number) =>
  page.getByTestId(`editor-question-card-${index}`)

export const addQuestionCard = async (page: Page) => {
  await page.getByTestId("studio-add-card-btn").click()
}
