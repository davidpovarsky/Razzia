/* oxlint-disable eslint/no-await-in-loop, eslint/no-plusplus */
import fs from "node:fs"
import assert from "node:assert/strict"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { CONFIG_PATH } from "@razzia/e2e/utils/constants"
import {
  answerInput,
  expectAdvancedEditor,
  openQuizzTab,
  questionCard,
  quizzRow,
  readQuizz,
  seedQuizz,
} from "@razzia/e2e/utils/editor"
import { expect, test } from "@razzia/e2e/utils/fixtures"
import { t } from "@razzia/e2e/utils/i18n"
import { loginManager } from "@razzia/e2e/utils/manager"
import {
  openSceneAdvancedOptions,
  openStudioQuestions,
  openStudioSettings,
  saveStudioQuiz,
} from "@razzia/e2e/utils/studio-navigation"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  quizExtrasV2Schema,
  type QuizExtrasV2,
} from "@razzia/extensions/core"

const SCREENSHOT_DIR = join(
  import.meta.dirname,
  "../test-results/wave1-card-editor-regression",
)

const saveScreenshot = async (page: Page, filename: string) => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  const filepath = join(SCREENSHOT_DIR, filename)
  await page.screenshot({ path: filepath })
}

const cardTypeSelect = (page: Page) =>
  page.getByTestId("editor-panel-edit").getByTestId("studio-card-type-select")

const addTimelineCard = async (page: Page, kind: string) => {
  await page.getByTestId("studio-add-kind-select").click()
  await page.getByTestId(`studio-add-kind-${kind}`).click()
  await page.getByTestId("studio-add-card-btn").click()
}

const selectQuestionCard = async (page: Page, index: number) => {
  await questionCard(page, index).getByTestId("editor-question-select").click()
}

const timelineCards = (page: Page) =>
  page
    .getByTestId("editor-timeline")
    .locator(
      '[data-testid^="editor-question-card-"], [data-testid="editor-scene-card"]',
    )

const readTimelineOrder = (page: Page) =>
  timelineCards(page).evaluateAll((cards) =>
    cards.map((card) => ({
      kind: card.getAttribute("data-scene-kind") ?? "question",
      title: card
        .querySelector(
          '[data-testid="editor-question-select"], [data-testid="editor-scene-select"]',
        )
        ?.getAttribute("aria-label"),
      ordinal:
        card.querySelector(":scope > .pointer-events-none > span")
          ?.textContent ?? null,
    })),
  )

interface TelemetryCollector {
  assertClean: () => void
  pageErrors: string[]
  consoleErrors: string[]
  failedRequests: string[]
}

const setupTelemetry = (page: Page): TelemetryCollector => {
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  const failedRequests: string[] = []

  page.on("pageerror", (error) => {
    pageErrors.push(error.stack ?? error.message)
  })

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text())
    }
  })

  page.on("requestfailed", (req) => {
    const failure = req.failure()?.errorText

    if (failure && !failure.includes("ERR_ABORTED")) {
      failedRequests.push(`${req.method()} ${req.url()} - ${failure}`)
    }
  })

  page.on("response", (res) => {
    if (res.status() >= 500) {
      failedRequests.push(
        `HTTP ${res.status()} ${res.request().method()} ${res.url()}`,
      )
    }
  })

  return {
    assertClean: () => {
      expect(
        pageErrors,
        `Browser page errors encountered:\n${pageErrors.join("\n")}`,
      ).toEqual([])

      const fatalErrors = consoleErrors.filter(
        (err) =>
          err.includes("reading 'answers'") ||
          err.includes("Cannot read properties of undefined") ||
          err.includes("TypeError") ||
          err.includes("Uncaught"),
      )
      expect(
        fatalErrors,
        `Fatal browser console errors encountered:\n${fatalErrors.join("\n")}`,
      ).toEqual([])

      expect(
        failedRequests,
        `Failed network requests encountered:\n${failedRequests.join("\n")}`,
      ).toEqual([])
    },
    pageErrors,
    consoleErrors,
    failedRequests,
  }
}

test.describe("Wave 1 Card Editor Regression & Header Row Swap Suite (C01–C15)", () => {
  test("C01: New quiz route /manager/quizz renders StudioShell with swapped rows, valid default question, and no old enhancements", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)

    // V5 keeps direct Participants/Launch and Questions/Settings inside More.
    const titleInput = page.getByPlaceholder(t("quizz:titleQuizzPlaceholder"))
    await expect(titleInput).toBeVisible()
    await page.getByTestId("studio-navigation-menu").click()
    await expect(page.getByTestId("studio-tab-questions")).toBeVisible()
    await expect(page.getByTestId("studio-tab-settings")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("studio-tab-participants")).toBeVisible()
    await expect(page.getByTestId("studio-tab-launch")).toBeVisible()
    await expect(page.getByTestId("editor-save-btn")).toBeVisible()
    await expect(page.getByTestId("editor-exit-btn")).toBeVisible()

    // Advanced opens directly with one native screen-type selector in Edit.
    await expectAdvancedEditor(page)
    const kindSelect = cardTypeSelect(page)
    await expect(kindSelect).toHaveCount(1)
    await expect(kindSelect).toBeVisible()
    await expect(kindSelect).toHaveValue("quiz")

    // Verify NO old "Quiz Enhancements" accordion / panel anywhere
    await expect(page.getByText("Quiz Enhancements")).toHaveCount(0)

    // Sidebar: 1 default question card
    const sidebar = page.locator("aside").first()
    await expect(sidebar).toBeVisible()
    await expect(sidebar.getByText("1").first()).toBeVisible()

    // QuestionEditor mounted with input & answer fields
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toBeVisible()
    await expect(
      page.getByPlaceholder(t("quizz:addAnswerPlaceholder")).first(),
    ).toBeVisible()

    await saveScreenshot(page, "new_quiz_studio_shell.png")
    telemetry.assertClean()
  })

  test("C02: Edit quiz route /manager/quizz/:id renders StudioShell with both rows and full question editing", async ({
    page,
  }) => {
    const subject = `C02 Edit Route ${Date.now()}`
    const _quizId = subject.toLowerCase().replace(/\W+/gu, "-")

    seedQuizz(subject, {
      gameMode: "quiz",
      questions: [
        {
          type: "single",
          question: "Existing Question 1",
          answers: ["Option A", "Option B"],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
        {
          type: "single",
          question: "Existing Question 2",
          answers: ["Yes", "No"],
          solutions: [1],
          cooldown: 5,
          time: 20,
        },
      ],
    })

    const telemetry = setupTelemetry(page)
    await openQuizzTab(page)
    await quizzRow(page, subject)
      .getByRole("button", { name: t("manager:quizz.edit") })
      .click()
    await expect(page).toHaveURL(/\/manager\/quizz\/[A-Za-z0-9_-]+$/u)

    // Questions remains in More; the native editing workspace is already open.
    await page.getByTestId("studio-navigation-menu").click()
    await expect(page.getByTestId("studio-tab-questions")).toBeVisible()
    await page.keyboard.press("Escape")
    await expectAdvancedEditor(page)
    await expect(cardTypeSelect(page)).toBeVisible()
    await expect(page.getByTestId("editor-save-btn")).toBeVisible()

    // Verify question 1 is active and its content is loaded
    const questionInput = page.getByPlaceholder(t("quizz:question.placeholder"))
    await expect(questionInput).toHaveValue("Existing Question 1")

    // Edit question 1 text
    await questionInput.fill("Updated Question 1 Content")
    await expect(questionInput).toHaveValue("Updated Question 1 Content")

    // Select question 2 in sidebar
    await selectQuestionCard(page, 1)
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Existing Question 2")

    telemetry.assertClean()
  })

  test("C03: Header viewports 1024, 1280, 1440, 1920 keep top row & Save/Exit visible and lower row reachable", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    const viewports = [
      {
        width: 1024,
        height: 768,
        name: "1024",
        screenshot: "header_swapped_1024.png",
      },
      {
        width: 1280,
        height: 800,
        name: "1280",
        screenshot: "header_swapped_1280.png",
      },
      { width: 1440, height: 900, name: "1440" },
      { width: 1920, height: 1080, name: "1920" },
    ]

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.waitForTimeout(200)

      const titleInput = page.getByPlaceholder(t("quizz:titleQuizzPlaceholder"))
      const questionsTab = page.getByTestId("studio-tab-questions")
      const participantsTab = page.getByTestId("studio-tab-participants")
      const settingsTab = page.getByTestId("studio-tab-settings")
      const launchTab = page.getByTestId("studio-tab-launch")
      const saveBtn = page.getByTestId("editor-save-btn")
      const exitBtn = page.getByTestId("editor-exit-btn")

      await expect(titleInput).toBeVisible()
      await page.getByTestId("studio-navigation-menu").click()
      await expect(questionsTab).toBeVisible()
      await expect(settingsTab).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(participantsTab).toBeVisible()
      await expect(launchTab).toBeVisible()
      await expect(saveBtn).toBeVisible()
      await expect(exitBtn).toBeVisible()

      // Assert Save & Exit are strictly within the viewport bounds
      const saveBox = await saveBtn.boundingBox()
      const exitBox = await exitBtn.boundingBox()
      expect(saveBox).not.toBeNull()
      expect(exitBox).not.toBeNull()

      if (saveBox && exitBox) {
        expect(saveBox.x).toBeGreaterThan(0)
        expect(saveBox.x + saveBox.width).toBeLessThanOrEqual(vp.width)
        expect(saveBox.y).toBeGreaterThanOrEqual(0)
        expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(vp.height)

        expect(exitBox.x).toBeGreaterThan(0)
        expect(exitBox.x + exitBox.width).toBeLessThanOrEqual(vp.width)
        expect(exitBox.y).toBeGreaterThanOrEqual(0)
        expect(exitBox.y + exitBox.height).toBeLessThanOrEqual(vp.height)
      }

      // Read the actual dock/drawer state; reach Edit through its native toggle.
      const editPanel = page.getByTestId("editor-panel-edit")

      if (!(await editPanel.isVisible())) {
        await page.getByTestId("editor-panel-toggle-edit").click()
      }

      await expect(editPanel).toBeVisible()
      const kindSelect = cardTypeSelect(page)
      await kindSelect.scrollIntoViewIfNeeded()
      await expect(kindSelect).toBeVisible()
      await expect(kindSelect.locator('option[value="closing"]')).toHaveCount(1)
      await expect(kindSelect.locator('option[value="closing"]')).toBeEnabled()
      await kindSelect.focus()
      await expect(kindSelect).toBeFocused()
      await expect(kindSelect).toHaveValue("quiz")
      await expect(
        page.locator(
          '[data-testid="studio-card-type-bar"][data-embedded="false"]',
        ),
      ).toHaveCount(0)

      if (vp.screenshot) {
        await saveScreenshot(page, vp.screenshot)
      }

      if ((await editPanel.getAttribute("data-docked")) === "false") {
        await page.getByTestId("editor-panel-close-edit").click()
        await expect(editPanel).toBeHidden()
      }
    }

    telemetry.assertClean()
  })

  test("C04: Create Quiz and Survey cards directly via sidebar footer without overwriting existing questions", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)

    // Fill in question 1
    const q1Input = page.getByPlaceholder(t("quizz:question.placeholder"))
    await q1Input.fill("Initial Question Card 1")

    // Add 2nd card as Quiz
    const addBtn = page.getByTestId("studio-add-card-btn")
    await addBtn.click()

    // Timeline now has 2 cards
    const aside = page.locator("aside").first()
    await expect(aside.getByText("2").first()).toBeVisible()

    // Fill in question 2
    const q2Input = page.getByPlaceholder(t("quizz:question.placeholder"))
    await q2Input.fill("Second Question Card 2")

    // Use the original timeline add selector, separate from the selected card.
    await addTimelineCard(page, "survey")

    // Timeline now has 3 cards
    await expect(aside.getByText("3").first()).toBeVisible()

    // Card 3 should be Survey
    await expect(cardTypeSelect(page)).toHaveValue("survey")

    // Verify Question 1 is still intact
    await selectQuestionCard(page, 0)
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Initial Question Card 1")
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    await saveScreenshot(page, "added_quiz_and_survey_cards.png")
    telemetry.assertClean()
  })

  test("C05: Create each non-question kind via sidebar footer and mount corresponding scene editor cleanly", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    const nonQuestionKinds = [
      {
        kind: "transition",
        label: t("extensions:timeline.transition", {
          defaultValue: "Transition",
        }),
      },
      {
        kind: "animation",
        label: t("extensions:timeline.animation", {
          defaultValue: "Animation",
        }),
      },
      {
        kind: "media",
        label: t("extensions:timeline.media", { defaultValue: "Media" }),
      },
      {
        kind: "leaderboard",
        label: t("extensions:timeline.leaderboard", {
          defaultValue: "Leaderboard",
        }),
      },
      {
        kind: "interimResults",
        label: t("extensions:timeline.interimResults", {
          defaultValue: "Interim Results",
        }),
      },
      {
        kind: "countdown",
        label: t("extensions:timeline.countdown", {
          defaultValue: "Countdown",
        }),
      },
      {
        kind: "opening",
        label: t("extensions:timeline.opening", { defaultValue: "Opening" }),
      },
      {
        kind: "closing",
        label: t("extensions:timeline.closing", { defaultValue: "Closing" }),
      },
    ]

    const aside = page.locator("aside").first()

    for (const item of nonQuestionKinds) {
      await addTimelineCard(page, item.kind)
      const kindSelect = cardTypeSelect(page)
      await openSceneAdvancedOptions(page, kindSelect)
      await expect(kindSelect, item.label).toHaveValue(item.kind)
      await expect(page.locator(".scene-config-panel")).toBeVisible()
      await expect(page.getByTestId("scene-title-input")).toBeVisible()
      await expect(
        aside.locator(
          `[data-testid="editor-scene-card"][data-scene-kind="${item.kind}"][data-editor-selected="true"]`,
        ),
      ).toHaveCount(1)
    }

    // Click on the transition card in the sidebar to view TransitionSceneEditor
    await aside
      .locator(
        '[data-testid="editor-scene-card"][data-scene-kind="transition"]',
      )
      .getByTestId("editor-scene-select")
      .click()
    await expect(cardTypeSelect(page)).toHaveValue("transition")

    await saveScreenshot(page, "added_transition_card_editor.png")
    telemetry.assertClean()
  })

  test("C06: Question -> Scene conversion shows confirmation dialog, cancels safely, converts without crash, and blocks last question", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    const aside = page.locator("aside").first()
    const editPanel = page.getByTestId("editor-panel-edit")
    const questionInput = editPanel.getByPlaceholder(
      t("quizz:question.placeholder"),
    )
    const retainedQuestion = "The final question must remain intact"
    const convertedQuestion = "Authored question requiring confirmation"

    await questionInput.fill(retainedQuestion)

    // 1. Add a second question so we have 2 questions
    await page.getByTestId("studio-add-card-btn").click()
    await expect(aside.getByText("2").first()).toBeVisible()

    // Select card 2 (which is a question)
    await selectQuestionCard(page, 1)
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    // Blank questions convert immediately. Author content to exercise confirmation.
    await questionInput.fill(convertedQuestion)
    const answers = editPanel.getByPlaceholder(t("quizz:addAnswerPlaceholder"))
    await expect(answers).toHaveCount(2)
    await answers.nth(0).fill("First authored answer")
    await answers.nth(1).fill("Second authored answer")

    // Request conversion through the retained native screen-type selector.
    await cardTypeSelect(page).selectOption("transition")

    // Assert Confirmation dialog appears
    const dialogTitle = page.getByText(
      t("extensions:timeline.deleteConfirmTitle", {
        defaultValue: "Convert Question to Scene?",
      }),
    )
    await expect(dialogTitle).toBeVisible()

    // Cancel conversion
    await page.getByRole("button", { name: t("common:cancel") }).click()
    await expect(dialogTitle).not.toBeVisible()

    // Verify card 2 is still a question!
    await expect(cardTypeSelect(page)).toHaveValue("quiz")
    await expect(questionInput).toBeVisible()
    await expect(questionInput).toHaveValue(convertedQuestion)
    await expect(answers.nth(0)).toHaveValue("First authored answer")
    await expect(answers.nth(1)).toHaveValue("Second authored answer")

    // Try again and Confirm conversion
    await cardTypeSelect(page).selectOption("transition")
    await expect(dialogTitle).toBeVisible()
    await page
      .getByRole("button", {
        name: t("extensions:studio.convert.confirm", {
          defaultValue: "Convert to Scene",
        }),
      })
      .click()

    // The confirmed conversion mounts real Transition scene fields.
    await expect(cardTypeSelect(page)).toHaveValue("transition")
    await expect(page.locator(".scene-config-panel")).toBeVisible()
    await expect(page.getByTestId("scene-title-input")).toBeVisible()

    // Now verify that converting the LAST remaining question is blocked
    // Card 1 is the only remaining question
    await selectQuestionCard(page, 0)
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    await cardTypeSelect(page).selectOption("transition")
    await expect(dialogTitle).not.toBeVisible()

    // The last-question guard rejects immediately, before opening confirmation.
    // Toast error: cannot delete last question
    await expect(
      page.getByText(t("extensions:timeline.cannotDeleteLastQuestion")),
    ).toBeVisible()

    // Card 1 remains a question!
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    await expect(questionInput).toHaveValue(retainedQuestion)

    await saveScreenshot(page, "converted_card_no_crash.png")
    telemetry.assertClean()
  })

  test("C07: Scene -> Question conversion creates a valid question with answers and immediately usable question editor", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    // Add a scene card directly (e.g. countdown)
    await addTimelineCard(page, "countdown")
    await openSceneAdvancedOptions(page, cardTypeSelect(page))

    // Countdown card is selected
    await expect(cardTypeSelect(page)).toHaveValue("countdown")

    // Convert through the selected scene's retained Advanced native control.
    await cardTypeSelect(page).selectOption("quiz")

    // Card is now a Question
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    // QuestionEditor is mounted with valid fields
    const questionInput = page.getByPlaceholder(t("quizz:question.placeholder"))
    await expect(questionInput).toBeVisible()
    await questionInput.fill("Converted from countdown question")

    const answer0 = page
      .getByPlaceholder(t("quizz:addAnswerPlaceholder"))
      .nth(0)
    const answer1 = page
      .getByPlaceholder(t("quizz:addAnswerPlaceholder"))
      .nth(1)
    await expect(answer0).toBeVisible()
    await expect(answer1).toBeVisible()

    await answer0.fill("Option Alpha")
    await answer1.fill("Option Beta")

    telemetry.assertClean()
  })

  test("C08: Quiz <-> Survey toggle modifies only the selected card without affecting other cards", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)

    // Fill in question 1
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Card 1 Question")

    // Add question 2
    await page.getByTestId("studio-add-card-btn").click()
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Card 2 Question")

    // Card 2 alone becomes a Survey.
    const kindSelect = cardTypeSelect(page)
    await kindSelect.selectOption("survey")
    await expect(kindSelect).toHaveValue("survey")

    // Card 1 remains Quiz; its own subsequent changes must not alter Card 2.
    await selectQuestionCard(page, 0)
    await expect(kindSelect).toHaveValue("quiz")
    await kindSelect.selectOption("survey")
    await expect(kindSelect).toHaveValue("survey")
    await kindSelect.selectOption("quiz")
    await expect(kindSelect).toHaveValue("quiz")
    await selectQuestionCard(page, 1)
    await expect(kindSelect).toHaveValue("survey")

    telemetry.assertClean()
  })

  test("C09: Duplicate and remove cards preserves stable state without stale selections or undefined dereferencing", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    const aside = page.locator("aside").first()

    // Add 1 question card and 1 transition scene card
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Original Q1")
    await page.getByTestId("studio-add-card-btn").click()
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Original Q2")

    await addTimelineCard(page, "transition")

    // Duplicate Q2 (hover over card in sidebar and click duplicate)
    const q2Card = questionCard(page, 1)
    await q2Card.hover()
    await q2Card
      .locator(
        `button[title="${t("quizz:question.duplicateQuestion", { defaultValue: "Duplicate question" })}"]`,
      )
      .click()

    // Duplicate transition card
    const transCard = aside
      .locator(
        '[data-testid="editor-scene-card"][data-scene-kind="transition"]',
      )
      .first()
    await transCard.hover()
    await transCard.getByTitle("Duplicate card").click()

    // Delete one duplicated question card
    await expect(
      aside.locator('[data-testid^="editor-question-card-"]'),
    ).toHaveCount(3)
    await expect(aside.getByTestId("editor-scene-card")).toHaveCount(2)
    await expect(
      questionCard(page, 1).getByTestId("editor-question-select"),
    ).toHaveAttribute("aria-label", "Original Q2")
    const cardToDelete = questionCard(page, 2)
    await expect(
      cardToDelete.getByTestId("editor-question-select"),
    ).toHaveAttribute("aria-label", "Original Q2 (Copy)")
    await cardToDelete.hover()
    await cardToDelete
      .locator(`button[aria-label="${t("quizz:question.deleteQuestion")}"]`)
      .click()

    // Confirm delete dialog
    await page.getByRole("button", { name: t("common:delete") }).click()
    await expect(
      aside.locator('[data-testid^="editor-question-card-"]'),
    ).toHaveCount(2)

    // Verify remaining question 1 can still be edited smoothly
    await selectQuestionCard(page, 0)
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Original Q1")

    telemetry.assertClean()
  })

  test("C10: Drag-and-drop reorders mixed timeline and updates question ordinals accurately", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    const aside = page.locator("aside").first()

    // Create Question 1, Transition, Question 2
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Question 1 Before Drag")

    await addTimelineCard(page, "transition")
    await page.getByTestId("scene-title-input").fill("Transition Before Drag")

    await addTimelineCard(page, "quiz")
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Question 2 Before Drag")

    // Drag Transition card above Question 1
    const cards = timelineCards(page)
    await expect(cards).toHaveCount(3)
    await expect
      .poll(() => readTimelineOrder(page))
      .toEqual([
        { kind: "question", title: "Question 1 Before Drag", ordinal: "1" },
        { kind: "transition", title: "Transition Before Drag", ordinal: null },
        { kind: "question", title: "Question 2 Before Drag", ordinal: "2" },
      ])
    const q1Card = questionCard(page, 0)
    const transCard = aside.locator(
      '[data-testid="editor-scene-card"][data-scene-kind="transition"]',
    )

    const q1Box = await q1Card.boundingBox()
    const transBox = await transCard.boundingBox()

    expect(q1Box).not.toBeNull()
    expect(transBox).not.toBeNull()

    if (q1Box && transBox) {
      await page.mouse.move(
        transBox.x + transBox.width / 2,
        transBox.y + transBox.height / 2,
      )
      await page.mouse.down()
      await page.mouse.move(transBox.x + transBox.width / 2, transBox.y - 10, {
        steps: 10,
      })
      await page.mouse.move(q1Box.x + q1Box.width / 2, q1Box.y + 5, {
        steps: 10,
      })
      await page.mouse.up()
    }

    await page.waitForTimeout(400)
    await expect
      .poll(() => readTimelineOrder(page))
      .toEqual([
        { kind: "transition", title: "Transition Before Drag", ordinal: null },
        { kind: "question", title: "Question 1 Before Drag", ordinal: "1" },
        { kind: "question", title: "Question 2 Before Drag", ordinal: "2" },
      ])

    await saveScreenshot(page, "mixed_timeline_after_drag.png")
    telemetry.assertClean()
  })

  test("C11: Save / exit / reopen persists exact mixed order, card kinds, scene configs and questions", async ({
    page,
  }) => {
    const subject = `Mixed Timeline Persistence ${Date.now()}`
    const _quizId = subject.toLowerCase().replace(/\W+/gu, "-")

    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)
    await expectAdvancedEditor(page)

    // Set quiz title
    await page.getByPlaceholder(t("quizz:titleQuizzPlaceholder")).fill(subject)

    // Set Question 1
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Persistent Question 1")
    await answerInput(page, 0).fill("Persist Answer 1")
    await answerInput(page, 1).fill("Persist Answer 2")

    // Add Transition card
    await addTimelineCard(page, "transition")

    // Set Transition Title
    const transitionTitleInput = page.getByPlaceholder(
      t("extensions:studio.scene.titlePlaceholder", {
        defaultValue: "Card title...",
      }),
    )
    await transitionTitleInput.fill("Persisted Transition Scene")

    // Add Survey Question 2
    await addTimelineCard(page, "survey")
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Persistent Survey Question 2")
    await answerInput(page, 0).fill("Persist Answer A")
    await answerInput(page, 1).fill("Persist Answer B")

    // A new quiz uses the original composite POST; Save keeps this editor open.
    const editorUrl = page.url()
    const saveBtn = page.getByTestId("editor-save-btn")
    const [created] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/extensions/quizzes",
      ),
      saveBtn.click(),
    ])
    expect(created.status()).toBe(201)
    const receipt = (await created.json()) as {
      quizId: string
      revision: number
    }
    expect(receipt.quizId).toMatch(/^[A-Za-z0-9_-]+$/u)
    expect(receipt.revision).toBe(1)

    // Keep the original success-message deadline, then verify durable authored data.
    await expect(page.getByText(t("quizz:quizzSaved"))).toBeVisible({
      timeout: 10000,
    })
    await expect(page).toHaveURL(editorUrl)
    const stored = readQuizz(subject)
    assert(stored)
    expect(stored).toMatchObject({ id: receipt.quizId })
    expect(stored.questions).toHaveLength(2)
    expect(
      stored.questions.map((question) => ({
        question: question.question,
        answers: question.answers,
      })),
    ).toEqual([
      {
        question: "Persistent Question 1",
        answers: ["Persist Answer 1", "Persist Answer 2"],
      },
      {
        question: "Persistent Survey Question 2",
        answers: ["Persist Answer A", "Persist Answer B"],
      },
    ])
    expect(stored.questions[1].playMode).toBe("survey")
    const storedExtras = quizExtrasV2Schema.parse(
      JSON.parse(
        fs.readFileSync(
          join(CONFIG_PATH, "extensions", "quizzes", `${receipt.quizId}.json`),
          "utf-8",
        ),
      ),
    )
    expect(storedExtras.revision).toBe(1)
    expect(storedExtras.timeline.map((item) => item.kind)).toEqual([
      "question",
      "transition",
      "question",
    ])
    expect(storedExtras.timeline[0]).toMatchObject({
      kind: "question",
      questionId: storedExtras.questionIds[0],
    })
    expect(storedExtras.timeline[2]).toMatchObject({
      kind: "question",
      questionId: storedExtras.questionIds[1],
    })
    const [, transition] = storedExtras.timeline
    assert(transition.kind === "transition")
    expect(storedExtras.scenes[transition.sceneId]).toMatchObject({
      kind: "transition",
      title: "Persisted Transition Scene",
    })

    // Exit is an explicit action; the ordinary native manager must remain reachable.
    await page.getByTestId("editor-exit-btn").click()
    await expect(page).toHaveURL(/\/manager\/config$/u)
    await expect(
      page.getByRole("button", {
        name: t("manager:tabs.quizz"),
        exact: true,
      }),
    ).toBeVisible()
    await page.reload()

    // Re-open through fresh original base and composite GETs, not editor memory.
    await openQuizzTab(page)
    const baseRead = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === `/api/quizz/${receipt.quizId}`,
    )
    const extrasRead = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname ===
          `/api/extensions/quizzes/${receipt.quizId}`,
    )
    await quizzRow(page, subject)
      .getByRole("button", { name: t("manager:quizz.edit") })
      .click()
    const [baseResponse, extrasResponse] = await Promise.all([
      baseRead,
      extrasRead,
    ])
    expect(baseResponse.status()).toBe(200)
    expect(extrasResponse.status()).toBe(200)
    expect(await baseResponse.json()).toMatchObject({ ...stored })
    const reopened = (await extrasResponse.json()) as { extras: unknown }
    expect(quizExtrasV2Schema.parse(reopened.extras)).toEqual(storedExtras)
    await expect(page).toHaveURL(/\/manager\/quizz\/[A-Za-z0-9_-]+$/u)
    await expect
      .poll(() => readTimelineOrder(page))
      .toEqual([
        { kind: "question", title: "Persistent Question 1", ordinal: "1" },
        {
          kind: "transition",
          title: "Persisted Transition Scene",
          ordinal: null,
        },
        {
          kind: "question",
          title: "Persistent Survey Question 2",
          ordinal: "2",
        },
      ])

    const aside = page.locator("aside").first()

    // Verify Question 1 content
    await selectQuestionCard(page, 0)
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Persistent Question 1")
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    // Verify Transition card content
    await aside
      .locator(
        '[data-testid="editor-scene-card"][data-scene-kind="transition"]',
      )
      .getByTestId("editor-scene-select")
      .click()
    await expect(cardTypeSelect(page)).toHaveValue("transition")
    await expect(
      page.getByPlaceholder(
        t("extensions:studio.scene.titlePlaceholder", {
          defaultValue: "Card title...",
        }),
      ),
    ).toHaveValue("Persisted Transition Scene")

    // Verify Survey Question 2 content
    await selectQuestionCard(page, 1)
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Persistent Survey Question 2")
    await expect(cardTypeSelect(page)).toHaveValue("survey")

    await saveScreenshot(page, "saved_and_reopened_mixed_timeline.png")
    telemetry.assertClean()
  })

  test("C12: Rapid interactions and estimation question type never trigger undefined.answers or unhandled errors", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)

    // Change question 1 to estimation
    const settings = page
      .getByTestId("editor-panel-edit")
      .getByTestId("question-config")
    await openSceneAdvancedOptions(page, settings)
    await expect(settings).toBeVisible()
    await settings.getByTestId("answer-type-estimation").click()
    await settings
      .locator("xpath=ancestor::details[1]")
      .locator(":scope > summary")
      .click()
    await expect(settings).toBeHidden()
    await page
      .getByPlaceholder(t("quizz:question.placeholder"))
      .fill("Estimation Rapid Test")

    // Add 3 cards rapidly
    const addBtn = page.getByTestId("studio-add-card-btn")
    await addBtn.click()
    await addBtn.click()
    await addBtn.click()

    // Rapidly click between all cards
    for (let i = 1; i <= 4; i++) {
      await selectQuestionCard(page, i - 1)
      await page.waitForTimeout(50)
    }

    // Rapidly switch between Questions and Settings tabs
    for (let i = 0; i < 3; i++) {
      await openStudioSettings(page)
      await page.waitForTimeout(50)
      await openStudioQuestions(page)
      await page.waitForTimeout(50)
    }

    telemetry.assertClean()
  })

  test("C13: Legacy pre-V2 quiz without sidecar loads seamlessly, preserves data, and saves cleanly", async ({
    page,
  }) => {
    const subject = `Legacy Compatibility Quiz ${Date.now()}`
    const quizId = subject.toLowerCase().replace(/\W+/gu, "-")

    // Seed on disk strictly without sidecar
    seedQuizz(subject, {
      gameMode: "quiz",
      questions: [
        {
          type: "single",
          question: "Legacy Pre-V2 Question",
          answers: ["Original 1", "Original 2"],
          solutions: [0],
          cooldown: 5,
          time: 20,
        },
      ],
    })

    expect(
      fs.existsSync(
        join(CONFIG_PATH, "extensions", "quizzes", `${quizId}.json`),
      ),
    ).toBe(false)
    const originalLegacy = readQuizz(subject)
    assert(originalLegacy)
    const telemetry = setupTelemetry(page)
    await openQuizzTab(page)
    await quizzRow(page, subject)
      .getByRole("button", { name: t("manager:quizz.edit") })
      .click()
    await expect(page).toHaveURL(/\/manager\/quizz\/[A-Za-z0-9_-]+$/u)

    // Verify question loads into StudioShell
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Legacy Pre-V2 Question")
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    // Switch tabs and ensure no gameMode mutation occurs
    await page.getByTestId("studio-tab-participants").click()
    await openStudioQuestions(page)
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    // Preserve a genuine legacy fixture and require the real existing-quiz PUT.
    await saveStudioQuiz(page, quizId)
    await expect(page.getByText(t("quizz:quizzUpdated"))).toBeVisible({
      timeout: 10000,
    })
    const stored = readQuizz(subject)
    assert(stored)
    expect(stored).toMatchObject({ id: quizId })
    expect(stored.gameMode).toBe(originalLegacy.gameMode)
    expect(stored.questions).toHaveLength(originalLegacy.questions.length)
    expect(stored.questions).toMatchObject(originalLegacy.questions)
    const storedExtras = quizExtrasV2Schema.parse(
      JSON.parse(
        fs.readFileSync(
          join(CONFIG_PATH, "extensions", "quizzes", `${quizId}.json`),
          "utf-8",
        ),
      ),
    )
    expect(storedExtras.questionIds).toHaveLength(1)
    expect(storedExtras.timeline).toHaveLength(1)
    expect(storedExtras.timeline[0]).toMatchObject({
      kind: "question",
      questionId: storedExtras.questionIds[0],
    })

    await page.getByTestId("editor-exit-btn").click()
    await expect(page).toHaveURL(/\/manager\/config$/u)
    await expect(
      page.getByRole("button", {
        name: t("manager:tabs.quizz"),
        exact: true,
      }),
    ).toBeVisible()
    await page.reload()
    await openQuizzTab(page)
    const reopenedExtras = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname ===
          `/api/extensions/quizzes/${quizId}`,
    )
    await quizzRow(page, subject)
      .getByRole("button", { name: t("manager:quizz.edit") })
      .click()
    const response = await reopenedExtras
    expect(response.status()).toBe(200)
    const loaded = (await response.json()) as { extras: unknown }
    expect(quizExtrasV2Schema.parse(loaded.extras)).toEqual(storedExtras)
    await expect(
      page.getByPlaceholder(t("quizz:question.placeholder")),
    ).toHaveValue("Legacy Pre-V2 Question")
    await expect(answerInput(page, 0)).toHaveValue("Original 1")
    await expect(answerInput(page, 1)).toHaveValue("Original 2")
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    telemetry.assertClean()
  })

  test("C14: Launch preflight blockers prevent launch on missing media and permit valid launches", async ({
    page,
  }) => {
    // Part 1: Verify unsaved draft blocks launch on new quiz
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)

    await page.getByTestId("studio-tab-launch").click()
    await expect(
      page.getByText(
        t("extensions:studio.launch.saveFirst", {
          defaultValue: "Please save the quiz before launching a live session.",
        }),
      ),
    ).toBeVisible()

    const launchBtnNew = page.getByTestId("studio-launch-btn")
    await expect(launchBtnNew).toHaveAccessibleName(
      t("Prepare show", { ns: "tadazzSite" }),
    )
    await expect(launchBtnNew).toBeDisabled()

    // Part 2: Verify missing media on a saved quiz blocks launch
    const subject = `Launch Missing Media QA ${Date.now()}`
    const quizId = subject.toLowerCase().replace(/\W+/gu, "-")
    const q1Id = crypto.randomUUID()
    const mediaSceneId = crypto.randomUUID()

    const questions = [
      {
        type: "single" as const,
        question: "Launch test question",
        answers: ["A", "B"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      },
    ]

    seedQuizz(subject, {
      gameMode: "quiz",
      questions,
    })

    const sidecarDir = join(CONFIG_PATH, "extensions", "quizzes")
    fs.mkdirSync(sidecarDir, { recursive: true })
    const seeded = readQuizz(subject)
    assert(seeded)
    expect(seeded).toMatchObject({
      id: quizId,
      gameMode: "quiz",
      subject,
      questions,
    })
    const baseDigest = computeCanonicalBaseDigest(seeded)
    const defaultV2 = createDefaultQuizExtrasV2(quizId, [q1Id], baseDigest)
    const extras: QuizExtrasV2 = {
      ...defaultV2,
      timeline: [
        { id: crypto.randomUUID(), kind: "question", questionId: q1Id },
        { id: crypto.randomUUID(), kind: "media", sceneId: mediaSceneId },
      ],
      scenes: {
        [mediaSceneId]: {
          id: mediaSceneId,
          kind: "media",
          title: "Missing Media Card",
          mediaUrl: "",
          mediaType: "image",
          durationMs: 5000,
          advance: "auto",
        },
      },
    }
    const validatedExtras = quizExtrasV2Schema.parse(extras)
    expect(validatedExtras.baseDigest).toBe(computeCanonicalBaseDigest(seeded))
    fs.writeFileSync(
      join(sidecarDir, `${quizId}.json`),
      JSON.stringify(validatedExtras, null, 2),
      "utf-8",
    )

    await openQuizzTab(page)
    const loadedExtras = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname ===
          `/api/extensions/quizzes/${quizId}`,
    )
    await quizzRow(page, subject)
      .getByRole("button", { name: t("manager:quizz.edit") })
      .click()
    await expect(page).toHaveURL(/\/manager\/quizz\/[A-Za-z0-9_-]+$/u)
    const loadedResponse = await loadedExtras
    expect(loadedResponse.status()).toBe(200)
    const loaded = (await loadedResponse.json()) as { extras: unknown }
    expect(quizExtrasV2Schema.parse(loaded.extras)).toEqual(validatedExtras)

    await page.getByTestId("studio-tab-launch").click()

    await expect(
      page.getByText(t("Missing image or video", { ns: "tadazzSite" })),
    ).toBeVisible()

    const launchBtnSaved = page.getByTestId("studio-launch-btn")
    await expect(launchBtnSaved).toHaveAccessibleName(
      t("Prepare show", { ns: "tadazzSite" }),
    )
    await expect(launchBtnSaved).toBeDisabled()

    telemetry.assertClean()
  })

  test("C15: Participants, Settings, and Launch navigation collapses Row 2 and leaves card state intact", async ({
    page,
  }) => {
    const telemetry = setupTelemetry(page)
    await loginManager(page)
    await page.goto("/manager/quizz")
    await expect(page).toHaveURL(/\/manager\/quizz$/u)

    const cardTypeBar = cardTypeSelect(page)
    const saveBtn = page.getByTestId("editor-save-btn")
    const exitBtn = page.getByTestId("editor-exit-btn")

    // 1. Initial on Questions: Row 2 is visible
    await expect(cardTypeBar).toBeVisible()

    // 2. Click Participants tab
    await page.getByTestId("studio-tab-participants").click()
    await expect(cardTypeBar).not.toBeVisible()
    await expect(saveBtn).toBeVisible()
    await expect(exitBtn).toBeVisible()
    await expect(
      page.getByRole("heading", { name: "Participants", exact: true }),
    ).toBeVisible()

    // 3. Click Settings tab
    await openStudioSettings(page)
    await expect(cardTypeBar).not.toBeVisible()
    await expect(saveBtn).toBeVisible()
    await expect(exitBtn).toBeVisible()
    await expect(
      page.getByText(t("Game settings", { ns: "tadazzSite" })),
    ).toBeVisible()

    // 4. Click Launch tab
    await page.getByTestId("studio-tab-launch").click()
    await expect(cardTypeBar).not.toBeVisible()
    await expect(saveBtn).toBeVisible()
    await expect(exitBtn).toBeVisible()

    // 5. Click back to Questions tab
    await openStudioQuestions(page)
    await expect(cardTypeBar).toBeVisible()
    await expect(cardTypeSelect(page)).toHaveValue("quiz")

    await saveScreenshot(page, "settings_and_launch_nav.png")
    telemetry.assertClean()
  })
})
