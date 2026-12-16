import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { quizExtrasV2Schema } from "../../../../extensions/src/core/studio-timeline-schema"
import { expect, test } from "../../utils/fixtures"
import { createGame, startGame } from "../../utils/manager"
import { t } from "../../utils/i18n"
import { answer, joinGame } from "../../utils/player"
import {
  endRecordedVote,
  latestState,
  liveRecord,
  observeLiveFlow,
  setManualProgression,
  waitForRecordedVoting,
  type LiveObservation,
} from "../../utils/extension-manager"
import {
  observeReveal,
  schoolFrame,
  schoolQuestionFrame,
  armSchoolObservation,
  type SchoolObservationRecord,
  type SchoolFrame,
} from "./browser-observation"
import { readSchoolRun } from "./owned-run"
import {
  array,
  assertAuthoredSchool,
  assertFinalLedger,
  assertNativeQuestions,
  assertPersonalResult,
  countsFor,
  finite,
  percentagesFor,
  questionAt,
  rankedPlayers,
  record,
  SCHOOL_PLAYERS,
  SCHOOL_THEME,
  SCHOOL_TIMELINE_KINDS,
  SCHOOL_TITLE,
  text,
  type VoteWindow,
} from "./oracles"

function readImportedSchool() {
  const path = join(readSchoolRun().config, "school-seed.json")
  const stat = lstatSync(path)
  assert(
    stat.isFile() &&
      !stat.isSymbolicLink() &&
      stat.uid === process.getuid?.() &&
      (stat.mode & 0o777) === 0o600,
  )
  const seed = record(JSON.parse(readFileSync(path, "utf8")))
  assertAuthoredSchool(seed.authoredShow)
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify(seed.authoredShow))
      .digest("hex"),
    seed.authoredShowSha256,
  )
  const quiz = quizzValidator.parse(seed.quiz)
  const extras = quizExtrasV2Schema.parse(seed.extras)
  assertNativeQuestions(quiz)
  assert.deepEqual(
    extras.timeline.map((step) => step.kind),
    SCHOOL_TIMELINE_KINDS,
  )
  assert.deepEqual(extras.defaults.showTheme, {
    ...SCHOOL_THEME,
    overrides: {},
  })
  assert.equal(extras.quizId, seed.quizId)
  assert.equal(extras.baseDigest, seed.importedBaseDigest)

  return {
    quiz,
    extras,
    quizId: text(seed.quizId),
    authoredShowSha256: text(seed.authoredShowSha256),
  }
}

const activeStep = (wire: LiveObservation[]) =>
  liveRecord(liveRecord(latestState(wire)?.extras).activeTimelineStep)
const resultPlayback = (wire: LiveObservation[]) =>
  liveRecord(liveRecord(latestState(wire)?.extras).resultPlayback)
const recordedSteps = (wire: LiveObservation[]) => {
  const ids = wire
    .filter((row) => row.name === EVENTS.EXTENSIONS.STATE)
    .map((row) => liveRecord(liveRecord(row.data.extras).activeTimelineStep).id)
    .filter((id): id is string => typeof id === "string")

  return ids.filter((id, index) => id !== ids[index - 1])
}

function onlyClock(frame: SchoolFrame) {
  expect(frame.clocks).toHaveLength(1)
  const clock = frame.clocks.at(0)
  assert(
    clock && clock.currentTime !== null && Number.isFinite(clock.currentTime),
  )

  return { ...clock, currentTime: clock.currentTime }
}

function assertQuestionPaint(frame: SchoolFrame, index: number) {
  const expected = questionAt(index)
  expect(frame.theme).toBe(SCHOOL_THEME.id)
  expect(frame.version).toBe(SCHOOL_THEME.version)
  expect(frame.nativeQuestionKey).toBe(`${expected.question}#${index + 1}`)
  expect(frame.question).toBe(expected.question)
  expect(frame.schoolLayout).toBe("school-files-original-archive")
  expect(frame.documentVisibility).toBe("visible")
  expect(frame.stagePaint.presented).toBe(true)
  expect(frame.headingPaint.presented).toBe(true)
}

function assertFullCardPaint(frame: SchoolFrame, index: number) {
  assertQuestionPaint(frame, index)
  expect(frame.cards).toHaveLength(4)
  frame.cards.forEach((card, answerIndex) => {
    expect(card.index).toBe(String(answerIndex))
    expect(card.text).toBe(questionAt(index).answers.at(answerIndex))
    expect(card.paint.card.presented).toBe(true)
    expect(card.paint.layer.presented).toBe(true)
    expect(card.paint.label.presented).toBe(true)
    expect(card.paint.card.width).toBeGreaterThan(0)
    expect(card.paint.card.height).toBeGreaterThan(0)
    expect(card.paint.layer.width).toBeGreaterThanOrEqual(
      card.paint.card.width * 0.93,
    )
    expect(card.paint.layer.height).toBeGreaterThanOrEqual(
      card.paint.card.height * 0.93,
    )
    expect(card.target).toBe(String(percentagesFor(index).at(answerIndex)))
  })
}

function assertNoVerdict(frame: SchoolFrame) {
  frame.cards.forEach((card) => {
    expect(card.classes).not.toContain("is-correct")
    expect(card.classes).not.toContain("is-incorrect")
    expect(card.classes).not.toContain("is-favourite")
    expect(card.badge.hidden).not.toBe("false")
    expect(card.badge.paint.presented).toBe(false)
  })
}

function assertCompletedResult(frame: SchoolFrame, index: number) {
  const expected = questionAt(index)
  const counts = countsFor(index)
  const percentages = percentagesFor(index)
  assertFullCardPaint(frame, index)
  expect(onlyClock(frame).currentTime).toBeGreaterThanOrEqual(
    expected.solution === null ? 3000 : 5000,
  )
  frame.cards.forEach((card, answerIndex) => {
    const percentage = percentages.at(answerIndex)
    assert(percentage !== undefined && card.scaleX !== null)
    expect(card.percentage).toBe(`${percentage}%`)
    expect(Math.abs(card.scaleX - percentage / 100)).toBeLessThanOrEqual(0.015)

    if (percentage > 0) {
      expect(card.paint.fill.presented).toBe(true)
      expect(card.paint.fill.height).toBeGreaterThanOrEqual(
        card.paint.card.height * 0.93,
      )
      expect(
        Math.abs(
          card.paint.fill.width / card.paint.card.width - percentage / 100,
        ),
      ).toBeLessThanOrEqual(0.03)
    }

    const selected =
      expected.solution === null
        ? counts.at(answerIndex) === Math.max(...counts)
        : answerIndex === expected.solution
    expect(card.classes.includes("is-favourite")).toBe(selected)
    expect(card.classes.includes("is-correct")).toBe(
      expected.solution !== null && selected,
    )
    expect(card.classes.includes("is-incorrect")).toBe(
      expected.solution !== null && !selected,
    )
    expect(card.badge.hidden).toBe(String(!selected))
    expect(card.badge.paint.presented).toBe(selected)

    if (selected) {
      expect(card.badge.text).toBe(
        expected.solution === null ? "Audience favourite" : "Correct answer",
      )
    }
  })
}

function assertRevealHistory(samples: SchoolFrame[], index: number) {
  const expected = questionAt(index)
  const frames = samples.filter(
    (frame) =>
      frame.mode === "results" &&
      frame.nativeQuestionKey === `${expected.question}#${index + 1}`,
  )
  expect(frames.length).toBeGreaterThan(2)
  const early = frames.filter((frame) => {
    const clock = onlyClock(frame)

    return clock.currentTime > 0 && clock.currentTime < 3000
  })
  expect(early.length).toBeGreaterThan(0)
  early.forEach(assertNoVerdict)

  if (expected.solution !== null) {
    const emphasis = frames.filter((frame) => {
      const clock = onlyClock(frame)

      return clock.currentTime >= 3000 && clock.currentTime < 5000
    })
    expect(emphasis.length).toBeGreaterThan(0)
    emphasis.forEach((frame) => {
      expect(frame.cards.map((card) => card.percentage)).toEqual(
        percentagesFor(index).map((percentage) => `${percentage}%`),
      )
    })
  } else {
    frames.forEach((frame) => {
      frame.cards.forEach((card) => {
        expect(card.classes).not.toContain("is-correct")
        expect(card.classes).not.toContain("is-incorrect")
      })
    })
  }
}

async function vote(
  page: Page,
  wire: LiveObservation[],
  { index, playerIndex }: { index: number; playerIndex: number },
): Promise<VoteWindow> {
  const expected = questionAt(index)
  const voting = wire.findLast(
    (row) =>
      row.name === STATUS.SELECT_ANSWER &&
      row.data.question === expected.question,
  )
  assert(voting)
  const votingStartsAt = finite(voting.data.votingStartsAt)
  expect(finite(voting.data.votingEndsAt) - votingStartsAt).toBe(25_000)
  expect(voting.data.time).toBe(25)
  expect(voting.data.playMode).toBe(
    expected.solution === null ? "survey" : "quiz",
  )
  const answerIndex = expected.votes.at(playerIndex)
  assert(answerIndex !== undefined)
  const label = expected.answers.at(answerIndex)
  assert(label)
  const before = wire.length
  await page.bringToFront()
  const clickStartedAt = Date.now()
  await answer(page, label)
  await expect
    .poll(() =>
      wire
        .slice(before)
        .some(
          (row) =>
            row.name === STATUS.WAIT &&
            row.data.text === "game:waitingForAnswers",
        ),
    )
    .toBe(true)
  const accepted = wire
    .slice(before)
    .find(
      (row) =>
        row.name === STATUS.WAIT && row.data.text === "game:waitingForAnswers",
    )
  assert(accepted)

  return {
    votingStartsAt,
    clickStartedAt,
    acceptedObservedAt: accepted.observedAt,
  }
}

async function requirePartialPaint(manager: Page, index: number) {
  const maximum = Math.max(...percentagesFor(index))
  const targetIndex = percentagesFor(index).indexOf(maximum)
  const observation: { frame?: SchoolFrame } = {}
  await expect
    .poll(
      async () => {
        const frame = await schoolFrame(manager)
        observation.frame = frame
        const clock = frame.clocks.length === 1 ? frame.clocks.at(0) : undefined
        const percentage = frame.cards.at(targetIndex)?.percentage ?? ""
        const integer = /^\d+%$/u.test(percentage)
          ? Number(percentage.slice(0, -1))
          : null

        if (
          clock?.currentTime !== null &&
          clock?.currentTime !== undefined &&
          clock.currentTime >= 3000
        ) {
          throw new Error(
            "The first visible partial School reveal was not observed before the actual 3000ms embargo ended",
          )
        }

        return (
          frame.mode === "results" &&
          frame.nativeQuestionKey ===
            `${questionAt(index).question}#${index + 1}` &&
          frame.documentVisibility === "visible" &&
          frame.headingPaint.presented &&
          frame.cards.length === 4 &&
          frame.cards.every(
            (card) =>
              card.paint.card.presented &&
              card.paint.layer.presented &&
              card.paint.label.presented,
          ) &&
          clock?.playState === "running" &&
          clock.currentTime !== null &&
          clock.currentTime >= 400 &&
          integer !== null &&
          integer > 0 &&
          integer < maximum
        )
      },
      { intervals: [25, 50, 100] },
    )
    .toBe(true)
  const observed = observation.frame
  assert(observed)
  assertFullCardPaint(observed, index)
  assertNoVerdict(observed)

  return observed
}

async function pauseReloadResume({
  manager,
  spectator,
  hostWire,
  spectatorWire,
  index,
  partialCapture,
}: {
  manager: Page
  spectator: Page
  hostWire: LiveObservation[]
  spectatorWire: LiveObservation[]
  index: number
  partialCapture: Awaited<ReturnType<typeof armSchoolObservation>>
}) {
  const captured = await partialCapture.result()
  const firstVisiblePartial = captured.first
  const beforePointer = captured.completed

  if (!firstVisiblePartial || !beforePointer) {
    throw new Error(
      "Missing the two original genuinely changing pre-pointer frames",
    )
  }

  const pointerStartedAt = Date.now()
  await manager.getByTestId("host-pause-resume-btn").click()
  // These original predicates inspect immutable pre-pointer frames. Run them
  // after the genuine pointer action so reporting cannot consume the 3s window.
  assertFullCardPaint(firstVisiblePartial, index)
  assertNoVerdict(firstVisiblePartial)
  const firstClock = onlyClock(firstVisiblePartial)
  const targetIndex = percentagesFor(index).indexOf(
    Math.max(...percentagesFor(index)),
  )
  const firstInteger = Number(
    firstVisiblePartial.cards[targetIndex].percentage?.replace("%", ""),
  )
  assert(Number.isFinite(firstInteger) && firstInteger > 0)
  assertFullCardPaint(beforePointer, index)
  assertNoVerdict(beforePointer)
  const secondClock = onlyClock(beforePointer)
  expect(firstClock.playState).toBe("running")
  expect(firstClock.currentTime).toBeGreaterThanOrEqual(400)
  expect(secondClock.playState).toBe("running")
  expect(secondClock.currentTime).toBeGreaterThan(firstClock.currentTime)
  expect(secondClock.currentTime).toBeLessThan(3000)
  const secondInteger = Number(
    beforePointer.cards[targetIndex].percentage?.replace("%", ""),
  )
  expect(secondInteger).toBeGreaterThan(firstInteger)
  expect(secondInteger).toBeLessThan(Math.max(...percentagesFor(index)))
  await expect
    .poll(() => liveRecord(latestState(hostWire)?.pause).paused)
    .toBe(true)
  await expect(manager.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "true",
  )
  await expect
    .poll(async () => {
      const frame = await schoolFrame(manager)

      return frame.clocks.length === 1
        ? frame.clocks.at(0)?.playState
        : "missing-or-duplicate"
    })
    .toBe("paused")
  const hostPaused = await schoolFrame(manager)
  assertFullCardPaint(hostPaused, index)
  assertNoVerdict(hostPaused)
  const serverElapsed = finite(resultPlayback(hostWire).elapsedMs)
  expect(serverElapsed).toBeGreaterThanOrEqual(400)
  expect(serverElapsed).toBeLessThan(3000)
  const hostClock = onlyClock(hostPaused)
  expect(hostClock.playState).toBe("paused")
  expect(Math.abs(hostClock.currentTime - serverElapsed)).toBeLessThanOrEqual(
    150,
  )
  expect(hostPaused.schoolPaused).toBe("true")
  const beforeReloadWire = spectatorWire.length
  await spectator.bringToFront()
  await spectator.reload()
  await expect
    .poll(() => ({
      phase: latestState(spectatorWire.slice(beforeReloadWire))?.phase,
      questionId: latestState(spectatorWire.slice(beforeReloadWire))
        ?.questionId,
      paused: liveRecord(
        latestState(spectatorWire.slice(beforeReloadWire))?.pause,
      ).paused,
    }))
    .toEqual({
      phase: "responses",
      questionId: latestState(hostWire)?.questionId,
      paused: true,
    })
  await expect
    .poll(async () => {
      const frame = await schoolFrame(spectator)

      return frame.clocks.length === 1
        ? frame.clocks.at(0)?.playState
        : "missing-or-duplicate"
    })
    .toBe("paused")
  const reloaded = await schoolFrame(spectator)
  assertFullCardPaint(reloaded, index)
  assertNoVerdict(reloaded)
  expect(reloaded.schoolPaused).toBe("true")
  expect(reloaded.cards.map((card) => card.percentage)).toEqual(
    hostPaused.cards.map((card) => card.percentage),
  )
  const reloadedClock = onlyClock(reloaded)
  expect(
    Math.abs(reloadedClock.currentTime - serverElapsed),
  ).toBeLessThanOrEqual(150)
  await spectator.waitForTimeout(400)
  const held = await schoolFrame(spectator)
  assertFullCardPaint(held, index)
  assertNoVerdict(held)
  expect(onlyClock(held)).toEqual(reloadedClock)
  expect(held.cards.map((card) => card.percentage)).toEqual(
    reloaded.cards.map((card) => card.percentage),
  )
  expect(resultPlayback(hostWire).elapsedMs).toBe(serverElapsed)
  expect(resultPlayback(spectatorWire).elapsedMs).toBe(serverElapsed)
  await manager.bringToFront()
  await manager.getByTestId("host-pause-resume-btn").click()
  await expect
    .poll(() => liveRecord(latestState(hostWire)?.pause).paused)
    .toBe(false)
  await expect(manager.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "false",
  )

  return {
    firstVisiblePartial,
    beforePointer,
    pointerStartedAt,
    hostPaused,
    serverElapsed,
    reloaded,
    held,
    holdMs: 400,
    visiblyChangingBeforePointer: true,
    realReload: true,
    realResume: true,
  }
}

test("School Files 1.1: eight original public questions with real votes, paused reveal reconnect, scores and finale", async ({
  page: manager,
  newPage,
}, testInfo) => {
  const imported = readImportedSchool()
  const hostWire = observeLiveFlow(manager)
  const pin = await createGame(manager, SCHOOL_TITLE)
  await setManualProgression(manager)
  const match = /\/party\/manager\/([^/?#]+)/u.exec(manager.url())
  assert(match?.[1])
  const [, gameId] = match
  const token = await manager.evaluate(() => localStorage.getItem("token"))
  assert(token)
  const headers = { Authorization: `Bearer ${token}` }
  const settings = await manager.request.patch(
    `/api/games/${gameId}/settings`,
    {
      headers,
      data: {
        lobbyPresentation: { joinMode: "both", showPin: true, showQr: true },
      },
    },
  )
  expect(settings.status()).toBe(200)
  const oldResultsResponse = await manager.request.get("/api/results", {
    headers,
  })
  expect(oldResultsResponse.status()).toBe(200)
  const previousResults = new Set(
    array(record(await oldResultsResponse.json()).results).map((row) =>
      text(record(row).id),
    ),
  )
  const audienceOptions = { baseURL: "http://127.0.0.1:3010", locale: "en-US" }
  const spectator = await newPage({
    ...audienceOptions,
    viewport: { width: 1280, height: 720 },
  })
  const alice = await newPage({
    ...audienceOptions,
    viewport: { width: 390, height: 844 },
  })
  const bob = await newPage({
    ...audienceOptions,
    viewport: { width: 390, height: 844 },
  })
  const cara = await newPage({
    ...audienceOptions,
    viewport: { width: 390, height: 844 },
  })
  const spectatorWire = observeLiveFlow(spectator)
  const players = [alice, bob, cara]
  const playerWires = players.map(observeLiveFlow)
  const allWires = [hostWire, spectatorWire, ...playerWires]
  const deltas: number[][] = []
  const totals = [0, 0, 0]
  const observations: Array<Record<string, unknown>> = []
  const finitePhaseObservations: SchoolObservationRecord[] = []
  let bodyAssertionsCompleted = false
  const errors: Array<{ page: string; message: string }> = []
  const trackedPages = [manager, spectator, ...players]
  trackedPages.forEach((page, index) => {
    page.on("pageerror", (error) =>
      errors.push({ page: String(index), message: error.message }),
    )
  })

  try {
    await spectator.goto(`/display/${gameId}`)
    await expect(spectator.getByTestId("tadazz-lobby-pin")).toHaveText(pin)
    await joinGame(alice, pin, SCHOOL_PLAYERS[0])
    await joinGame(bob, pin, SCHOOL_PLAYERS[1])
    await joinGame(cara, pin, SCHOOL_PLAYERS[2])
    await manager.bringToFront()
    await expect(manager.getByTestId("host-connected-counter")).toHaveText(
      /^3(?:\s*\/\s*3)?$/u,
    )
    await expect(manager.locator("iframe")).toHaveCount(0)
    await expect(spectator.locator("iframe")).toHaveCount(0)
    const introCapture = await armSchoolObservation(
      manager,
      manager.getByRole("button", { name: t("game:startGame"), exact: true }),
      { kind: "intro" },
    )

    try {
      await startGame(manager)
      const captured = await introCapture.result()
      const frame = captured.completed
      assert(frame)
      const intros = frame.screens.filter(
        (screen) => screen.id === "tadazz-intro-screen",
      )
      expect(intros).toHaveLength(1)
      const [intro] = intros
      expect(intro.opening.folderCount).toBe(1)
      expect(intro.opening.folder).toBe("Class Files")
      expect(intro.opening.count).toBe(1)
      expect(intro.opening.ariaLabel).toBe("Class Files")
      expect(intro.opening.headingCount).toBe(1)
      expect(intro.opening.heading).toMatch(
        /^THE MOST\s*QUIZZICAL\s*QUIZ\s*EVER!$/u,
      )
      expect(intro.opening.subtitleCount).toBe(1)
      expect(intro.opening.subtitle).toBe(
        "Choose your answer. Share the moment.",
      )
      expect(intro.opening.subtitlePaint.presented).toBe(true)
      expect(intro.paint.presented).toBe(true)
      expect(intro.headingPaint.presented).toBe(true)
      expect(intro.folderPaint.presented).toBe(true)
      expect(captured.trustedClickAt).not.toBeNull()
      expect(captured.completedAt).not.toBeNull()
      expect(captured.completedAt! - captured.trustedClickAt!).toBeLessThan(
        20_000,
      )
    } finally {
      try {
        finitePhaseObservations.push(await introCapture.dispose())
      } catch (error) {
        errors.push({ page: "manager", message: String(error) })
      }
    }

    const nextScreen = async () => {
      await manager.bringToFront()
      const button = manager.getByTestId("host-next-screen-btn")
      await expect(button).toBeVisible()
      await expect(button).toBeEnabled()
      await button.click()
    }

    const verifyQuestion = async (index: number) => {
      const expected = questionAt(index)
      const questionId = imported.extras.questionIds.at(index)
      assert(questionId)
      const stepIndex = index < 4 ? index + 1 : index + 2
      const step = imported.extras.timeline.at(stepIndex)
      assert(step?.kind === "question" && step.questionId === questionId)
      const [questionOnly] = await Promise.all([
        schoolQuestionFrame(manager, `${expected.question}#${index + 1}`),
        expect
          .poll(() => activeStep(hostWire))
          .toMatchObject({
            id: step.id,
            kind: "question",
            questionId,
            stepIndex,
            totalSteps: 12,
          }),
        expect(
          manager.getByTestId("tadazz-question-panel").locator(".q-text"),
        ).toHaveText(expected.question),
      ])
      assertQuestionPaint(questionOnly, index)
      expect(questionOnly.timer.frames).toBe(0)
      await waitForRecordedVoting(hostWire, questionId)
      await Promise.all(
        playerWires.map((wire) => waitForRecordedVoting(wire, questionId)),
      )
      await expect(manager.getByTestId("tadazz-stage")).toHaveAttribute(
        "data-v4-scene",
        "countdown",
      )
      await expect(
        manager
          .getByTestId("tadazz-stage")
          .locator('[data-v4="answer-cards"] [data-v4-choice]'),
      ).toHaveCount(4)
      const voting = await schoolFrame(manager)
      assertQuestionPaint(voting, index)
      expect(voting.cards.map((card) => card.text)).toEqual(expected.answers)
      expect(voting.timer).toMatchObject({
        frames: 1,
        digits: 1,
        contained: true,
        format: "mm:ss",
      })
      expect(voting.timer.framePaint.presented).toBe(true)
      expect(voting.timer.digitsPaint.presented).toBe(true)
      expect(voting.timer.text).toMatch(/^00:(?:0\d|1\d|2[0-5])$/u)
      const playerStarts = playerWires.map((wire) => wire.length)
      const windows = [
        await vote(alice, playerWires[0], { index, playerIndex: 0 }),
        await vote(bob, playerWires[1], { index, playerIndex: 1 }),
        await vote(cara, playerWires[2], { index, playerIndex: 2 }),
      ]
      await manager.bringToFront()
      const partialCapture =
        index === 0
          ? await armSchoolObservation(
              manager,
              manager.getByTestId("host-end-timer-btn"),
              {
                kind: "partial-reveal",
                expectedKey: `${expected.question}#${index + 1}`,
                targetIndex: percentagesFor(index).indexOf(
                  Math.max(...percentagesFor(index)),
                ),
                maximum: Math.max(...percentagesFor(index)),
              },
            )
          : undefined
      let pauseReceipt:
        Awaited<ReturnType<typeof pauseReloadResume>> | undefined = undefined

      try {
        await endRecordedVote(manager, hostWire, { questionId, count: 3 })

        if (partialCapture) {
          pauseReceipt = await pauseReloadResume({
            manager,
            spectator,
            hostWire,
            spectatorWire,
            index,
            partialCapture,
          })
        }
      } finally {
        if (partialCapture) {
          try {
            finitePhaseObservations.push(await partialCapture.dispose())
          } catch (error) {
            errors.push({ page: "manager", message: String(error) })
          }
        }
      }

      const result = hostWire.findLast(
        (row) =>
          row.name === STATUS.SHOW_RESPONSES &&
          row.data.questionId === questionId,
      )
      assert(result)
      const expectedResponses = Object.fromEntries(
        countsFor(index).flatMap((count, answerIndex) =>
          count ? [[String(answerIndex), count] as const] : [],
        ),
      )
      expect(result.data.responses).toEqual(expectedResponses)
      expect(result.data.solutions).toEqual(
        expected.solution === null ? undefined : [expected.solution],
      )
      const firstPartial = pauseReceipt
        ? pauseReceipt.beforePointer
        : await requirePartialPaint(manager, index)

      const remainingFrames = await observeReveal(
        manager,
        `${expected.question}#${index + 1}`,
        expected.solution === null ? 3000 : 5000,
      )
      const revealFrames = [firstPartial, ...remainingFrames]
      assertRevealHistory(revealFrames, index)
      const finalFrame = revealFrames.at(-1)
      assert(finalFrame)
      assertCompletedResult(finalFrame, index)
      const questionDeltas = [0, 0, 0]

      if (expected.solution === null) {
        playerWires.forEach((wire, playerIndex) => {
          const rows = wire.slice(playerStarts[playerIndex])
          expect(rows.some((row) => row.name === STATUS.SHOW_RESULT)).toBe(
            false,
          )
          expect(
            rows.some(
              (row) =>
                row.name === STATUS.WAIT &&
                row.data.text === "game:answerNoted",
            ),
          ).toBe(true)
        })
      } else {
        await Promise.all(
          playerWires.map((wire, playerIndex) =>
            expect
              .poll(() =>
                wire
                  .slice(playerStarts[playerIndex])
                  .some((row) => row.name === STATUS.SHOW_RESULT),
              )
              .toBe(true),
          ),
        )
        playerWires.forEach((wire, playerIndex) => {
          const actual = wire
            .slice(playerStarts[playerIndex])
            .findLast((row) => row.name === STATUS.SHOW_RESULT)
          assert(actual)
          const scored = assertPersonalResult({
            questionIndex: index,
            playerIndex,
            result: actual.data,
            vote: windows[playerIndex],
            previousTotal: totals[playerIndex],
          })
          questionDeltas[playerIndex] = scored.points
          totals[playerIndex] = scored.total
        })
        const rankings = rankedPlayers(totals)
        playerWires.forEach((wire, playerIndex) => {
          const actual = wire
            .slice(playerStarts[playerIndex])
            .findLast((row) => row.name === STATUS.SHOW_RESULT)
          assert(actual)
          const rankIndex = rankings.findIndex(
            (player) => player.username === SCHOOL_PLAYERS[playerIndex],
          )
          expect(actual.data.rank).toBe(rankIndex + 1)
          expect(actual.data.aheadOfMe).toBe(
            rankIndex > 0 ? rankings[rankIndex - 1].username : null,
          )
        })
      }

      deltas.push(questionDeltas)
      await spectator.bringToFront()
      await expect
        .poll(async () => {
          const frame = await schoolFrame(spectator)

          return (
            frame.nativeQuestionKey === `${expected.question}#${index + 1}` &&
            frame.cards.map((card) => card.percentage).join("|") ===
              percentagesFor(index)
                .map((percentage) => `${percentage}%`)
                .join("|")
          )
        })
        .toBe(true)
      const displayFrame = await schoolFrame(spectator)
      assertCompletedResult(displayFrame, index)
      observations.push({
        index,
        key: expected.key,
        questionId,
        questionOnly,
        voting,
        windows,
        counts: countsFor(index),
        deltas: questionDeltas,
        totals: [...totals],
        pauseReceipt,
        revealFrames,
        displayFrame,
      })
      await testInfo.attach(`school-${index + 1}-${expected.key}`, {
        body: await spectator.screenshot(),
        contentType: "image/png",
      })
    }

    await verifyQuestion(0)
    await nextScreen()
    await verifyQuestion(1)
    await nextScreen()
    await verifyQuestion(2)
    await nextScreen()
    await verifyQuestion(3)
    await nextScreen()
    const transition = imported.extras.timeline.at(5)
    assert(transition?.kind === "transition")
    await expect
      .poll(() => activeStep(hostWire))
      .toMatchObject({
        id: transition.id,
        kind: "transition",
        stepIndex: 5,
        totalSteps: 12,
      })
    await expect(
      manager
        .getByTestId("tadazz-screen-interlude")
        .getByRole("heading", { name: "Keep the momentum", exact: true }),
    ).toBeVisible()
    await verifyQuestion(4)
    await nextScreen()
    await verifyQuestion(5)
    await nextScreen()
    await verifyQuestion(6)
    await nextScreen()
    await verifyQuestion(7)
    await nextScreen()
    const boardStep = imported.extras.timeline.at(10)
    assert(boardStep?.kind === "leaderboard")
    const rankings = rankedPlayers(totals)
    await expect
      .poll(() => activeStep(hostWire))
      .toMatchObject({
        id: boardStep.id,
        kind: "leaderboard",
        stepIndex: 10,
        totalSteps: 12,
      })
    await expect
      .poll(
        () =>
          liveRecord(
            liveRecord(
              liveRecord(latestState(hostWire)?.extras).activeSceneData,
            ).leaderboard,
          ).entries,
      )
      .toEqual(
        rankings.map((player, index) => ({
          rank: index + 1,
          displayName: player.username,
          points: player.points,
        })),
      )
    const board = manager.getByTestId("tadazz-leaderboard-screen")
    await expect(
      board.getByRole("heading", { name: "Your moment to shine", exact: true }),
    ).toBeVisible()
    await expect
      .poll(async () =>
        (await schoolFrame(manager)).screens.some(
          (screen) =>
            screen.id === "tadazz-leaderboard-screen" &&
            screen.paint.presented &&
            screen.headingPaint.presented,
        ),
      )
      .toBe(true)
    await expect(board.locator(".tz-leader-row")).toHaveCount(3)
    await Promise.all(
      rankings.map(async (player, index) => {
        const row = board
          .locator(".tz-leader-row")
          .filter({ has: manager.getByText(player.username, { exact: true }) })
        await expect(row).toHaveCount(1)
        await expect(row).toBeVisible()
        await expect(row.locator(".tz-rank")).toHaveText(
          String(index + 1).padStart(2, "0"),
        )
        await expect
          .poll(async () =>
            Number.parseFloat(
              (await row.locator(".tz-team-score").textContent()) ?? "",
            ),
          )
          .toBe(player.points)
      }),
    )
    await testInfo.attach("school-final-scores", {
      body: await manager.screenshot(),
      contentType: "image/png",
    })
    await nextScreen()
    const closing = imported.extras.timeline.at(11)
    assert(closing?.kind === "closing")
    await expect
      .poll(() => activeStep(hostWire))
      .toMatchObject({
        id: closing.id,
        kind: "closing",
        stepIndex: 11,
        totalSteps: 12,
      })
    const finale = manager
      .getByTestId("tadazz-finale-screen")
      .and(manager.locator(".is-visible"))
    await expect(finale.locator(".bms-finale")).toBeVisible()
    await expect(
      finale.getByRole("heading", {
        name: "Thanks for playing together!",
        exact: true,
      }),
    ).toBeVisible()
    await expect(
      finale.getByText("Keep the laughter. Take the memories.", {
        exact: true,
      }),
    ).toHaveCount(0)
    await expect(finale.getByTestId("school-files-winner-score")).toHaveCount(0)
    await expect
      .poll(async () =>
        (await schoolFrame(manager)).screens.some(
          (screen) =>
            screen.id === "tadazz-finale-screen" &&
            screen.paint.presented &&
            screen.headingPaint.presented,
        ),
      )
      .toBe(true)
    await nextScreen()
    await Promise.all(
      allWires.map((wire) =>
        expect
          .poll(() => wire.some((row) => row.name === STATUS.FINISHED))
          .toBe(true),
      ),
    )
    await Promise.all(
      allWires.map((wire) =>
        expect.poll(() => latestState(wire)?.phase).toBe("finished"),
      ),
    )
    allWires.forEach((wire) => {
      expect(latestState(wire)?.phase).toBe("finished")
      expect(recordedSteps(wire)).toEqual(
        imported.extras.timeline.map((step) => step.id),
      )
      expect(
        wire.findLast((row) => row.name === STATUS.FINISHED)?.data.top,
      ).toEqual(rankings)
    })
    const winner = rankings.at(0)
    assert(winner)
    const winnerName = rankings
      .filter((player) => player.points === winner.points)
      .map((player) => player.username)
      .join(" & ")
    await expect(finale.getByTestId("tadazz-winner-name")).toHaveText(
      winnerName,
    )
    await expect
      .poll(async () =>
        Number(
          (
            (await finale
              .getByTestId("school-files-winner-score")
              .textContent()) ?? ""
          ).replaceAll(/[^\d]/gu, ""),
        ),
      )
      .toBe(winner.points)
    await expect
      .poll(async () =>
        (await schoolFrame(manager)).screens.some(
          (screen) =>
            screen.id === "tadazz-finale-screen" &&
            screen.paint.presented &&
            screen.headingPaint.presented &&
            screen.winnerPaint.presented &&
            screen.scorePaint.presented,
        ),
      )
      .toBe(true)
    playerWires.forEach((wire, playerIndex) => {
      const finish = wire.findLast((row) => row.name === STATUS.FINISHED)
      expect(finish?.data.rank).toBe(
        rankings.findIndex(
          (player) => player.username === SCHOOL_PLAYERS[playerIndex],
        ) + 1,
      )
    })
    const resultListResponse = await manager.request.get("/api/results", {
      headers,
    })
    expect(resultListResponse.status()).toBe(200)
    const newResults = array(record(await resultListResponse.json()).results)
      .map(record)
      .filter(
        (row) =>
          row.subject === SCHOOL_TITLE && !previousResults.has(text(row.id)),
      )
    expect(newResults).toHaveLength(1)
    const resultId = text(newResults[0].id)
    const finalResponse = await manager.request.get(
      `/api/results/${resultId}`,
      { headers },
    )
    expect(finalResponse.status()).toBe(200)
    const ledger: unknown = await finalResponse.json()
    expect(record(ledger).quizId).toBe(imported.quizId)
    const independent = assertFinalLedger(ledger, deltas)
    expect(independent.totals).toEqual(totals)
    expect(independent.rankings).toEqual(rankings)
    await testInfo.attach("school-final-ledger", {
      body: JSON.stringify(ledger, null, 2),
      contentType: "application/json",
    })
    // The finale and ledger are already verified. Capture the winner and read
    // the two independent frame counts without extra browser round trips.
    const [winnerCapture, ...frameChecks] = await Promise.allSettled([
      manager.screenshot(),
      expect(manager.locator("iframe")).toHaveCount(0),
      expect(spectator.locator("iframe")).toHaveCount(0),
    ])

    if (winnerCapture.status === "rejected") {
      const reason: unknown = winnerCapture.reason
      throw reason instanceof Error ? reason : new Error(String(reason))
    }

    await testInfo.attach("school-real-winner", {
      body: winnerCapture.value,
      contentType: "image/png",
    })
    expect(errors).toEqual([])
    for (const check of frameChecks) {
      if (check.status === "rejected") {
        const reason: unknown = check.reason
        throw reason instanceof Error ? reason : new Error(String(reason))
      }
    }
    bodyAssertionsCompleted = true
  } finally {
    await testInfo.attach("school-native-observations", {
      body: JSON.stringify(
        {
          source: "original public classroom; no private BMS quiz/audio",
          theme: SCHOOL_THEME,
          engines: testInfo.project.name,
          newCaseBounds: { caseMs: 180_000, expectMs: 20_000 },
          authoredShowSha256: imported.authoredShowSha256,
          gameId,
          inputContract:
            "three genuine UI players; real host End Voting/Next/Pause/Resume; real spectator reload",
          bodyAssertionsCompleted,
          observedQuestions: observations.length,
          noResultOrClockInjection: true,
          expectedTimeline: imported.extras.timeline,
          observations,
          finitePhaseObservations,
          errors,
          hostWire,
          spectatorWire,
          playerWires,
        },
        null,
        2,
      ),
      contentType: "application/json",
    })
  }
})
