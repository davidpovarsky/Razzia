import {
  createDefaultGameSettings,
  NO_TIME_LIMIT,
  QUIZZ_MODES,
} from "@razzia/common/constants"
import type { GameSettings, Question } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import { gameSettingsValidator } from "@razzia/common/validators/game"
import {
  extensionCommandSchema,
  studioDefaultsSchema,
} from "@razzia/extensions/core"
import Game from "@razzia/socket/services/game"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import { RoundManager } from "@razzia/socket/services/game/round-manager"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function roundFixture({
  settings = {},
  atelierEntrance = false,
  questions = [createQuestion({ time: 20 })],
}: {
  settings?: Partial<GameSettings>
  atelierEntrance?: boolean
  questions?: Question[]
} = {}) {
  const fake = createFakeIo()
  const manager = fake.createSocket("manager")
  const first = fake.createSocket("first")
  const second = fake.createSocket("second")
  const statuses: string[] = []
  const timingChange = vi.fn()
  const players = new PlayerManager({
    io: fake.io,
    gameId: "room",
    gameMode: QUIZZ_MODES.QUIZ,
    getManagerId: () => manager.id,
    isStarted: () => false,
  })
  players.join(first, "First")
  players.join(second, "Second")
  const config = { ...createDefaultGameSettings(), ...settings }
  const cooldown = new CooldownTimer(fake.io, "room")
  const round = new RoundManager({
    atelierEntrance,
    io: fake.io,
    gameId: "room",
    players,
    quizz: createQuizz(questions),
    cooldown,
    getManagerId: () => manager.id,
    getSettings: () => config,
    broadcast: (name) => {
      statuses.push(name)
    },
    send: (target, name) => {
      if (target === manager.id) {
        statuses.push(name)
      }
    },
    onNewQuestion: () => undefined,
    onGameFinished: () => undefined,
    onAnswerTimerChanged: timingChange,
    skipShowStartCountdown: () => true,
    onShowStart: (proceed) => proceed(),
  })
  void round.start(manager)

  return { round, config, players, statuses, timingChange, first, second, cooldown }
}

it("ends a default timed vote as soon as the last connected participant answers", async () => {
  const { round, first, second, statuses } = roundFixture()
  await vi.advanceTimersByTimeAsync(4000)
  expect(round.selectAnswer(first, [0]).accepted).toBe(true)
  expect(round.isCurrentlyAcceptingAnswers).toBe(true)
  expect(round.selectAnswer(second, [0]).accepted).toBe(true)
  expect(round.isCurrentlyAcceptingAnswers).toBe(false)
  expect(round.getVoteCompletionReason()).toBe("allAnswered")
  await vi.advanceTimersByTimeAsync(0)
  expect(statuses.at(-1)).toBe(STATUS.SHOW_RESPONSES)
  expect(round.currentQuestionIndex).toBe(0)
  round.dispose()
})

it("reports the configured duration despite a sub-second timer startup delay", async () => {
  const { round, cooldown } = roundFixture({
    questions: [createQuestion({ time: 600 })],
  })
  const start = cooldown.start.bind(cooldown)
  vi.spyOn(cooldown, "start").mockImplementationOnce((seconds) => {
    vi.setSystemTime(Date.now() + 17)
    return start(seconds)
  })

  await vi.advanceTimersByTimeAsync(4000)

  const timer = round.getAnswerTimerSnapshot()
  expect(timer?.durationSeconds).toBe(600)
  expect(timer?.deadline).toBe((timer?.startsAt ?? 0) + 600_000)
  round.dispose()
})

it("does not close early with zero connected participants", async () => {
  const { round, players, first, second } = roundFixture()
  await vi.advanceTimersByTimeAsync(4000)
  players.setDisconnected(first.id)
  players.setDisconnected(second.id)
  round.endIfEveryoneAnswered()
  expect(round.isCurrentlyAcceptingAnswers).toBe(true)
  expect(round.selectAnswer(first, [0]).accepted).toBe(false)
  expect(round.getVoteCompletionReason()).toBe(null)
  round.dispose()
})

it("preserves the Atelier entrance and adjusts only the admitted running vote", async () => {
  const { round, timingChange, statuses } = roundFixture({
    atelierEntrance: true,
    settings: { endOnAllAnswered: false },
  })
  await vi.advanceTimersByTimeAsync(4000)
  expect(round.getAnswerTimerSnapshot()).toBe(null)
  expect(round.adjustAnswerTimer(0, 7)).toBe(false)
  await vi.advanceTimersByTimeAsync(2000)
  expect(round.getRemainingSeconds()).toBe(20)
  expect(round.adjustAnswerTimer(1, 7)).toBe(false)
  await vi.advanceTimersByTimeAsync(2000)
  const adjustedAt = Date.now()
  expect(round.adjustAnswerTimer(0, 7)).toBe(true)
  expect(round.getAnswerTimerSnapshot()).toMatchObject({
    questionIndex: 0,
    durationSeconds: 9,
    remainingMs: 7000,
    deadline: adjustedAt + 7000,
    paused: false,
  })
  expect(timingChange).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(6999)
  expect(round.isCurrentlyAcceptingAnswers).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(round.adjustAnswerTimer(0, 7)).toBe(false)
  expect(statuses.at(-1)).toBe(STATUS.SHOW_RESPONSES)
  round.dispose()
})

it("edits a paused vote without restarting it and applies bulk timing on the next answerable question", async () => {
  const { round, config, first, second } = roundFixture({
    questions: [
      createQuestion({ time: 20 }),
      createQuestion({ time: NO_TIME_LIMIT }),
    ],
    settings: { endOnAllAnswered: false },
  })
  await vi.advanceTimersByTimeAsync(4000)
  config.answerTimerSeconds = 11
  expect(round.getRemainingSeconds()).toBe(20)
  expect(round.pauseGame()).toBe(true)
  expect(round.adjustAnswerTimer(0, 3)).toBe(true)
  expect(round.getAnswerTimerSnapshot()).toMatchObject({
    remainingMs: 3000,
    deadline: null,
    paused: true,
  })
  await vi.advanceTimersByTimeAsync(9000)
  expect(round.getRemainingSeconds()).toBe(3)
  expect(round.resumeGame()).toBe(true)
  expect(round.getAnswerTimerSnapshot()).toMatchObject({
    deadline: Date.now() + 3000,
    paused: false,
  })
  expect(round.selectAnswer(first, [0]).accepted).toBe(true)
  expect(round.selectAnswer(second, [0]).accepted).toBe(true)
  expect(round.isCurrentlyAcceptingAnswers).toBe(true)
  await vi.advanceTimersByTimeAsync(3000)
  expect(round.getVoteCompletionReason()).toBe("elapsed")
  round.startQuestionAtIndex(1)
  await vi.advanceTimersByTimeAsync(4000)
  expect(round.getAnswerTimerSnapshot()).toMatchObject({
    questionIndex: 1,
    durationSeconds: 11,
    remainingMs: 11000,
  })
  round.dispose()
})

it("persists a false host override and bulk time only for the matching saved game and host", () => {
  const fake = createFakeIo()
  const quiz = { ...createQuizz([createQuestion()]), id: "saved-timer-fixture" }
  const hostId = "timer-preferences-owner"
  const game = new Game(fake.io, hostId, quiz)
  expect(game.settings.endOnAllAnswered).toBe(true)
  game.updateSettings({ endOnAllAnswered: false, answerTimerSeconds: 23 })
  const reopened = new Game(fake.io, hostId, quiz)
  const otherHost = new Game(fake.io, "other-timer-preferences-owner", quiz)
  expect(reopened.settings).toMatchObject({
    endOnAllAnswered: false,
    answerTimerSeconds: 23,
  })
  expect(otherHost.settings.endOnAllAnswered).toBe(true)
  expect(otherHost.settings.answerTimerSeconds).toBeUndefined()
  game.dispose()
  reopened.dispose()
  otherHost.dispose()
})

it("validates the selected active question, timer bounds and authored false on the shared protocol", () => {
  expect(
    studioDefaultsSchema.parse({ endOnAllAnswered: false }).endOnAllAnswered,
  ).toBe(false)
  expect(
    gameSettingsValidator.safeParse({ answerTimerSeconds: 5 }).success,
  ).toBe(true)
  expect(
    gameSettingsValidator.safeParse({ answerTimerSeconds: 4 }).success,
  ).toBe(false)
  const command = {
    v: 1,
    action: "ADJUST_ANSWER_TIMER",
    gameId: "room",
    requestId: "timer-1",
    payload: { questionIndex: 0, epoch: 1, remainingSeconds: 1 },
  }
  expect(extensionCommandSchema.safeParse(command).success).toBe(true)
  expect(
    extensionCommandSchema.safeParse({
      ...command,
      payload: { questionIndex: 0, remainingSeconds: 1 },
    }).success,
  ).toBe(false)
  expect(
    extensionCommandSchema.safeParse({
      ...command,
      payload: { ...command.payload, remainingSeconds: 0 },
    }).success,
  ).toBe(false)
})
