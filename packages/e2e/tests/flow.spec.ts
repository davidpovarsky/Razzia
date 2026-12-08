import { EVENTS } from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import { observeLiveFlow } from "@razzia/e2e/utils/extension-manager"
import { BASIC_QUIZZ } from "@razzia/e2e/utils/constants"
import { readQuizz, seedQuizz } from "@razzia/e2e/utils/editor"
import { expect, test } from "@razzia/e2e/utils/fixtures"
import { t } from "@razzia/e2e/utils/i18n"
import {
  createGame,
  getHostRoomPin,
  next,
  startGame,
} from "@razzia/e2e/utils/manager"
import { answer, confirm, joinGame } from "@razzia/e2e/utils/player"

/** Exercise the original automatic-completion capability explicitly; manual hosting remains available. */
const createAutomaticGame = async (
  manager: import("@playwright/test").Page,
  subject = BASIC_QUIZZ,
) => {
  const pin = await createGame(manager, subject)
  await manager.getByRole("button", { name: t("game:settings.title") }).click()
  const dialog = manager.getByRole("dialog")
  const completion = dialog.getByTestId("settings-end-on-all-answered")

  if ((await completion.getAttribute("aria-checked")) !== "true") {
    await completion.click()
  }

  await dialog
    .getByRole("button", { name: t("common:save"), exact: true })
    .click()
  await expect(dialog).toBeHidden()

  return pin
}

const question = (overrides: Partial<Question>): Question => ({
  type: "single",
  question: "Capital of France?",
  answers: ["Paris", "Lyon"],
  solutions: [0],
  cooldown: 3,
  time: 30,
  ...overrides,
})

const uniqueSubject = (name: string) => `${name} ${Date.now()}`

test("restores the manager screen after a reload", async ({
  page: manager,
  newPage,
}) => {
  const subject = uniqueSubject("Manager reload quiz")
  const basic = readQuizz(BASIC_QUIZZ)
  expect(basic).toBeDefined()
  seedQuizz(subject, {
    questions: basic!.questions.map((item) => ({ ...item, time: 120 })),
  })
  const hostWire = observeLiveFlow(manager)
  const pin = await createAutomaticGame(manager, subject)
  const player = await newPage()

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)
  await expect(manager.getByTestId("host-end-timer-btn")).toBeVisible()
  await expect
    .poll(
      () =>
        hostWire.findLast((row) => row.name === STATUS.SELECT_ANSWER)?.data
          .questionId,
    )
    .toEqual(expect.any(String))
  const initialVoting = hostWire.findLast(
    (row) => row.name === STATUS.SELECT_ANSWER,
  )
  expect(initialVoting).toBeDefined()
  const replayStart = hostWire.length

  await manager.reload()

  await expect(manager.getByText("1 / 2", { exact: true })).toBeVisible()
  await expect(manager.getByTestId("host-end-timer-btn")).toBeVisible()
  await expect
    .poll(
      () =>
        hostWire
          .slice(replayStart)
          .findLast((row) => row.name === EVENTS.MANAGER.SUCCESS_RECONNECT)
          ?.data,
    )
    .toMatchObject({
      currentQuestion: { current: 1, total: 2 },
      status: {
        name: STATUS.SELECT_ANSWER,
        data: { questionId: initialVoting!.data.questionId },
      },
    })

  await answer(player, "Paris")
  await expect(
    manager.getByRole("button", { name: t("common:next"), exact: true }).or(
      manager.getByRole("button", {
        name: t("extensions:host.nextScreen"),
        exact: true,
      }),
    ),
  ).toBeVisible()
})

test("marks a player who did not answer in time as wrong", async ({
  page: manager,
  newPage,
}) => {
  const subject = uniqueSubject("Timeout quizz")

  // Six real voting seconds at this suite's GAME_SPEED=10 leave a visible
  // answer window while still requiring natural expiry with no host command.
  seedQuizz(subject, { questions: [question({ time: 60 })] })

  const pin = await createAutomaticGame(manager, subject)
  const player = await newPage()

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)
  await expect(player.getByRole("button", { name: /^1 Paris$/u })).toBeVisible()

  await expect(player.getByText(t("game:wrong"))).toBeVisible()
  await expect(
    manager.getByRole("button", { name: t("common:next"), exact: true }).or(
      manager.getByRole("button", {
        name: t("extensions:host.nextScreen"),
        exact: true,
      }),
    ),
  ).toBeVisible()
})

test("reveals the answers without waiting for a player who left", async ({
  page: manager,
  newPage,
}) => {
  const pin = await createAutomaticGame(manager)
  const alice = await newPage()
  const bob = await newPage()

  await joinGame(alice, pin, "Alice")
  await joinGame(bob, pin, "Bob")
  await expect(manager.getByText("Bob")).toBeVisible()
  await startGame(manager)
  await expect(alice.getByText(BASIC_QUIZZ)).toBeVisible()

  await bob.goto("/game")
  await expect(bob.getByText(t("game:reconnectTitle"))).toBeVisible()

  await answer(alice, "Paris")
  await expect(alice.getByText(t("game:correct"))).toBeVisible()

  await bob.getByRole("button", { name: t("game:reconnect") }).click()
  await expect(bob.getByText(t("game:wrong"))).toBeVisible()
})

test("scores an estimation answered with the slider", async ({
  page: manager,
  newPage,
}) => {
  const subject = uniqueSubject("Slider quizz")

  seedQuizz(subject, {
    questions: [
      question({
        type: "estimation",
        question: "Pick 50",
        answers: [],
        solutions: [50],
        options: { inputMode: "slider", min: 0, max: 100, step: 1, margin: 10 },
      }),
    ],
  })

  const pin = await createAutomaticGame(manager, subject)
  const player = await newPage()

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)

  await player
    .getByRole("slider", { name: t("game:estimation.yourAnswer") })
    .fill("55")
  await confirm(player)

  await expect(player.getByText("+750")).toBeVisible()
})

test("lets the manager skip the auto-advance countdown", async ({
  page: manager,
  newPage,
}) => {
  const subject = `Auto advance board ${crypto.randomUUID()}`
  const basic = readQuizz(BASIC_QUIZZ)
  expect(basic).toBeDefined()
  seedQuizz(subject, {
    questions: basic!.questions.map((item) => ({ ...item, time: 120 })),
    leaderboard: "upstream",
  })
  const hostWire = observeLiveFlow(manager)
  const pin = await createAutomaticGame(manager, subject)

  await manager.getByRole("button", { name: t("game:settings.title") }).click()

  const dialog = manager.getByRole("dialog")

  await dialog
    .getByRole("switch", {
      name: t("game:settings.autoAdvance.label"),
      exact: true,
    })
    .click()
  await dialog
    .getByLabel(t("game:settings.autoAdvance.responsesDelay"))
    .fill("600")
  // Both countdowns must remain active while the real Next button is exercised.
  // GAME_SPEED=10 makes the default leaderboard delay only half a real second.
  await dialog
    .getByLabel(t("game:settings.autoAdvance.leaderboardDelay"))
    .fill("600")
  await dialog.getByRole("button", { name: t("common:save") }).click()
  await expect(dialog).toBeHidden()

  const player = await newPage()

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()
  await startGame(manager)
  await answer(player, "Paris")
  await expect(player.getByText(t("game:correct"))).toBeVisible()

  const expectActiveCountdown = async (since = 0) => {
    await expect
      .poll(
        () =>
          hostWire
            .slice(since)
            .findLast((row) => row.name === EVENTS.MANAGER.AUTO_ADVANCE)?.data,
      )
      .toMatchObject({ total: 600, seconds: expect.any(Number) })
    const seconds = hostWire
      .slice(since)
      .findLast((row) => row.name === EVENTS.MANAGER.AUTO_ADVANCE)?.data.seconds
    expect(seconds).toBeGreaterThan(0)
  }
  await expectActiveCountdown()
  const beforeLeaderboard = hostWire.length
  await next(manager)

  await expect(
    manager.getByRole("heading", { name: t("game:leaderboard"), exact: true }),
  ).toBeVisible()
  await expectActiveCountdown(beforeLeaderboard)

  await next(manager)
  await expect(manager.getByText("2 / 2", { exact: true })).toBeVisible()
  await answer(player, "4")
  await expect(player.getByText(t("game:correct"))).toBeVisible()
  await next(manager)

  await expect(
    player.getByText(t("game:rank", { count: 1, ordinal: true })),
  ).toBeVisible()
})

test("keeps the waiting room when the manager reloads the page", async ({
  page: manager,
  newPage,
}) => {
  const pin = await createAutomaticGame(manager)
  const player = await newPage()

  await joinGame(player, pin, "Alice")
  await expect(manager.getByText("Alice")).toBeVisible()

  await manager.reload()

  await expect(manager.getByText("Alice")).toBeVisible()
  await expect(getHostRoomPin(manager)).toBeVisible()
  await expect(getHostRoomPin(manager)).toHaveText(pin)
  await expect(manager.getByTestId("room-pin")).toBeVisible()
  await expect(manager.getByTestId("room-pin")).toHaveText(pin)
  await expect(player.getByText(t("game:waitingForPlayers"))).toBeVisible()

  await startGame(manager)
  await answer(player, "Paris")
  await expect(player.getByText(t("game:correct"))).toBeVisible()
})
