import { REVEAL_QUIZZ } from "@razzia/e2e/utils/constants"
import { readQuizz, seedQuizz } from "@razzia/e2e/utils/editor"
import { expect, test } from "@razzia/e2e/utils/fixtures"
import { t } from "@razzia/e2e/utils/i18n"
import { createGame, startGame } from "@razzia/e2e/utils/manager"
import { answer, joinGame } from "@razzia/e2e/utils/player"

test("shows the answer explanation when revealing the answer", async ({
  page: manager,
  newPage,
}) => {
  const pin = await createGame(manager, REVEAL_QUIZZ)
  const player = await newPage()

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)

  const note = "Paris has been the capital of France since 987."

  await answer(player, "Paris")
  await expect(player.getByText(t("game:correct"))).toBeVisible()
  await expect(manager.getByText(note)).toBeVisible()
})

test("keeps the answers reachable on phones when the question has an image", async ({
  page: manager,
  newPage,
}) => {
  const subject = `Mobile reveal ${crypto.randomUUID()}`
  const original = readQuizz(REVEAL_QUIZZ)
  expect(original).toBeDefined()
  seedQuizz(subject, { questions: original!.questions })
  const pin = await createGame(manager, subject)
  const player = await newPage({
    viewport: { width: 390, height: 664 },
    isMobile: true,
    hasTouch: true,
  })

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)

  const showImage = player.getByRole("button", {
    name: t("game:media.showImage"),
  })
  const answerButton = player.getByRole("button", { name: /^1 Paris$/u })

  await expect(showImage).toBeVisible()
  await expect(answerButton).toBeInViewport()
  await expect(
    player.getByRole("img", { name: "Which city is shown?" }),
  ).toHaveCount(0)

  await showImage.click()
  await expect(
    player
      .getByRole("dialog")
      .getByRole("img", { name: "Which city is shown?" }),
  ).toBeVisible()
  await player.keyboard.press("Escape")

  await answerButton.click()
  await expect(player.getByText(t("game:correct"))).toBeVisible()
})

test("shows the question image inline on desktop", async ({
  page: manager,
  newPage,
}) => {
  const subject = `Desktop media ${crypto.randomUUID()}`
  const original = readQuizz(REVEAL_QUIZZ)
  expect(original).toBeDefined()
  // The approved desktop and compact-height paths share this disposable game.
  // Keep the original case deadline; allow the real resize, modal and focus actions.
  seedQuizz(subject, {
    questions: original!.questions.map((question) => ({
      ...question,
      time: 120,
    })),
  })
  const pin = await createGame(manager, subject)
  const player = await newPage({ viewport: { width: 1440, height: 900 } })

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)

  const answerButton = player.getByRole("button", { name: /^1 Paris$/u })
  const showImage = player.getByRole("button", {
    name: t("game:media.showImage"),
  })
  const questionImage = player.getByRole("img", {
    name: "Which city is shown?",
  })

  await expect(answerButton).toBeInViewport()
  await expect(questionImage).toBeInViewport()
  await expect(showImage).toHaveCount(0)

  // A short desktop has the approved compact-height popup, just like a narrow phone.
  await player.setViewportSize({ width: 1280, height: 720 })
  await expect(showImage).toBeVisible()
  await expect(answerButton).toBeInViewport()
  await expect(questionImage).toHaveCount(0)
  await showImage.click()
  const dialog = player.getByRole("dialog")
  await expect(
    dialog.getByRole("img", { name: "Which city is shown?" }),
  ).toBeVisible()
  await player.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(showImage).toBeFocused()
  await expect(answerButton).toBeInViewport()

  await player.setViewportSize({ width: 1440, height: 900 })
  await expect(questionImage).toBeInViewport()
  await expect(showImage).toHaveCount(0)
  await answer(player, "Paris")
  await expect(player.getByText(t("game:correct"))).toBeVisible()
})
