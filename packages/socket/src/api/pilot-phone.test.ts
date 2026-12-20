import { once } from "node:events"
import type { Server } from "node:http"
import { createRequire } from "node:module"
import { createAdaptorServer } from "@hono/node-server"
import {
  QUESTION_LEAD_IN_MS,
  QUIZZ_MODES,
  SESSION_ROLES,
} from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import {
  EXTENSION_EVENTS,
  readPlatformOpening,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import { STATUS } from "@razzia/common/types/game/status"
import { app } from "@razzia/socket/app"
import { mintToken } from "@razzia/socket/services/auth"
import { getPath, initConfig, saveQuizz } from "@razzia/socket/services/config"
import { setIo } from "@razzia/socket/services/io"
import Registry from "@razzia/socket/services/registry"
import Game from "@razzia/socket/services/game"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import {
  createEstimationQuestion,
  createQuestion,
  createQuizz,
} from "@razzia/socket/test/fixtures"
import {
  FIRST_QUESTION_DELAY_MS,
  NEXT_QUESTION_DELAY_MS,
} from "@razzia/socket/test/game-setup"
import fs from "fs"
import { StatusCodes } from "http-status-codes"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
const TEST_PILOT_SECRET = "isolated-pilot-phone-test-secret"
const runtimeIo = createFakeIo()
let managerToken = ""
const request = (
  path: string,
  {
    method = "GET",
    token,
    body,
    headers = {},
    pilotSecret = TEST_PILOT_SECRET,
  }: {
    method?: string
    token?: string
    body?: unknown
    headers?: Record<string, string>
    pilotSecret?: string | null
  } = {},
) =>
  app.request(`/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(path === "/games/pilot-phone" && pilotSecret
        ? { "x-tada-pilot-secret": pilotSecret }
        : {}),
      ...(token
        ? {
            Authorization: `Bearer ${token}`,
          }
        : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const json = async <T = Record<string, unknown>>(response: Response) =>
  (await response.json()) as T
beforeAll(async () => {
  setIo(runtimeIo.io)
  managerToken = (await mintToken("manager", SESSION_ROLES.MANAGER)).token
})
beforeEach(() => {
  vi.stubEnv("TADA_PILOT_SECRET", TEST_PILOT_SECRET)
  fs.rmSync(getPath(), {
    recursive: true,
    force: true,
  })
  initConfig()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  Registry.getInstance()
    .getAllGames()
    .forEach((game) => {
      Registry.getInstance().removeGame(game.gameId)
    })
})
async function startPersistedGame(game: Game, question: Question) {
  const manager = runtimeIo.createSocket("manager")
  game.reconnect(manager)
  const launchStage = () => {
    const state = runtimeIo.lastEvent(manager.id, EXTENSION_EVENTS.STATE)
      ?.data as ExtensionStateEnvelope | undefined

    return readPlatformOpening(state?.extras.presentationLaunch)?.stage
  }
  expect(launchStage()).toBe("standby")
  await game.start(manager)
  expect(launchStage()).toBe("opening")
  expect(game.started).toBe(false)
  // The host's second start skips the opening to the lobby, not the questions.
  await game.start(manager)
  expect(launchStage()).toBe("lobby")
  expect(game.started).toBe(false)
  const started = game.start(manager)
  await vi.advanceTimersByTimeAsync(
    FIRST_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
  )
  await started
  expect(game.started).toBe(true)
  expect(game.roundManager.isCurrentlyAcceptingAnswers).toBe(true)
  expect(runtimeIo.lastStatus(game.gameId)).toMatchObject({
    name: STATUS.SELECT_ANSWER,
    data: { time: question.time, votingStartsAt: Date.now() },
  })
}
describe("POST /api/games/pilot-phone (PSTN DTMF 1-5 Acceptance)", () => {
  it("re-prompts the same Yemot call for a new PIN after its joined room closes", async () => {
    vi.useRealTimers()
    vi.stubEnv("TADAZZ_ACTIVITY_HMAC_KEY", "")
    vi.stubEnv("TADA_PILOT_INTERNAL_SECRET", TEST_PILOT_SECRET)
    vi.stubEnv("TADA_YEMOT_GLOBAL_JOIN", "1")
    vi.stubEnv("TADA_ACTIVE_INVITE_CODE", "")
    vi.stubEnv("TADA_ACTIVE_GAME_ID", "")

    // Hono returns a broad server union; its default factory here is node:http.
    const backend = createAdaptorServer({ fetch: app.fetch }) as Server
    const listen = async (server: Server) => {
      server.listen(0, "127.0.0.1")
      await once(server, "listening")
      const address = server.address()

      if (!address || typeof address === "string") {
        throw new Error("Expected a loopback TCP server")
      }

      return `http://127.0.0.1:${address.port}`
    }
    const close = async (server: Server) => {
      const closed = new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
      server.closeAllConnections()
      await closed
    }
    const origin = await listen(backend)
    vi.stubEnv("TADA_RAZZIA_API_URL", `${origin}/api/games/pilot-phone`)
    const { server: gateway } = createRequire(import.meta.url)(
      "../../../../extensions/src/telephony/pilot-runtime/tada-pilot-gateway.cjs",
    ) as { server: Server }

    try {
      const callbackUrl = `${await listen(gateway)}/yemot/${TEST_PILOT_SECRET}`
      const callId = "synthetic-switch-room"
      const dial = async (digits: Record<string, string> = {}, id = callId) => {
        const response = await fetch(callbackUrl, {
          method: "POST",
          signal: AbortSignal.timeout(8000),
          body: new URLSearchParams({
            ApiCallId: id,
            ApiDID: "443306131984",
            ApiPhone: "+12025550112",
            ...digits,
          }),
        })
        expect(response.status).toBe(StatusCodes.OK)

        return response.text()
      }
      const question = createQuestion({
        answers: ["First", "Second"],
        solutions: [1],
        time: 20,
        cooldown: 3,
      })
      const { id: quizzId } = saveQuizz(
        createQuizz([question], QUIZZ_MODES.QUIZ),
      )
      const openRoom = async () => {
        const response = await request("/games", {
          method: "POST",
          token: managerToken,
          body: { quizzId },
        })
        expect(response.ok).toBe(true)

        return json<{ gameId: string; inviteCode: string }>(response)
      }

      const first = await openRoom()
      expect(await dial()).toMatch(/^read=f-\/9\/910=gameCode1,/)
      expect(await dial({ gameCode1: first.inviteCode })).toMatch(
        /^read=f-\/9\/001=td1,/,
      )
      expect(
        Registry.getInstance().getGameById(first.gameId)?.players,
      ).toHaveLength(1)
      expect(Registry.getInstance().removeGame(first.gameId)).toBe(true)

      // A digit sent for the old room must produce a new PIN prompt.
      expect(await dial({ td1: "1" })).toMatch(/^read=f-\/9\/910=gameCode3,/)
      expect(await dial({ gameCode1: first.inviteCode })).toMatch(
        /^read=f-\/9\/910=gameCode3,/,
      )
      const unknown = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "join_or_poll",
          gameId: first.gameId,
          callId: "never-joined",
        },
      })
      expect(unknown.status).toBe(StatusCodes.NOT_FOUND)
      expect(await json(unknown)).not.toHaveProperty("reason", "room_closed")
      const fresh = "fresh-synthetic-unknown-pin"
      expect(await dial({}, fresh)).toMatch(/=gameCode1,/)
      expect(await dial({ gameCode1: first.inviteCode }, fresh)).toMatch(
        /^read=f-\/9\/911=gameCode2,/,
      )
      await dial({ hangup: "yes" }, fresh)

      const second = await openRoom()
      const game = Registry.getInstance().getGameById(second.gameId)!
      expect(second.gameId).not.toBe(first.gameId)
      expect(await dial({ gameCode3: second.inviteCode, td1: "1" })).toMatch(
        /^read=f-\/9\/001=td2,/,
      )
      expect(game.players).toHaveLength(1)
      expect(game.players[0].points).toBe(0)
      const manager = runtimeIo.createSocket("manager")
      game.reconnect(manager)
      await game.start(manager)
      await game.start(manager)
      await game.start(manager)
      await vi.waitFor(
        () => expect(game.roundManager.isCurrentlyAcceptingAnswers).toBe(true),
        { timeout: FIRST_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS + 2000 },
      )
      const prompted = await dial({ td1: "1" })
      const answerKey = /=(td\d+),/.exec(prompted)?.[1]
      expect(answerKey).toBeDefined()
      expect(answerKey).not.toBe("td1")
      await dial({ [answerKey!]: "2" })

      game.roundManager.endTimer()
      await vi.waitFor(() => expect(game.players[0].points).toBeGreaterThan(0))
      await dial({ hangup: "yes" })
    } finally {
      await close(gateway)
      await close(backend)
    }
  }, 30000)
  it("A01: accepts answerIndex 4 for 5-answer survey and tallies 5th vote correctly", async () => {
    const q1 = createQuestion({
      answers: ["Card 1", "Card 2", "Card 3", "Card 4", "Card 5"],
      playMode: "survey",
      solutions: [],
      cooldown: 3,
      time: 15,
    })
    const quizz = createQuizz([q1], QUIZZ_MODES.SURVEY)
    const { id: quizzId } = saveQuizz(quizz)
    const createRes = await request("/games", {
      method: "POST",
      token: managerToken,
      body: {
        quizzId,
      },
    })
    const { gameId, inviteCode } = await json<{
      gameId: string
      inviteCode: string
    }>(createRes)
    const game = Registry.getInstance().getGameById(gameId)!
    expect(game).toBeDefined()
    // 1. Join phone caller via join_or_poll
    const joinRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "join_or_poll",
        inviteCode,
        callId: "call-001",
        phone: "+972501234567",
      },
    })
    expect(joinRes.status).toBe(StatusCodes.OK)
    const joinData = await json<{
      ok: boolean
      joined: boolean
      rosterPlayerId: string
      state: {
        acceptingAnswers: boolean
      }
    }>(joinRes)
    expect(joinData.ok).toBe(true)
    expect(joinData.joined).toBe(true)
    expect(joinData.rosterPlayerId).toBeDefined()
    expect(joinData.state.acceptingAnswers).toBe(false)
    // Polling an existing roster identity requires the verified caller phone.
    for (const phone of [undefined, "+972509999998"]) {
      const mismatchedCaller = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "join_or_poll",
          gameId,
          rosterPlayerId: joinData.rosterPlayerId,
          callId: "call-001",
          phone,
        },
      })
      expect(mismatchedCaller.status).toBe(StatusCodes.FORBIDDEN)
      expect(await json(mismatchedCaller)).toMatchObject({
        ok: false,
        reason: "caller_binding_mismatch",
      })
    }
    // 2. Start game and reach answering
    await startPersistedGame(game, q1)
    // 3. Poll question state
    const pollRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "join_or_poll",
        gameId,
        rosterPlayerId: joinData.rosterPlayerId,
        callId: "call-001",
        phone: "+972501234567",
      },
    })
    const pollData = await json<{
      state: {
        acceptingAnswers: boolean
        answersCount: number
        maxAnswerIndex: number
        isSurvey: boolean
      }
    }>(pollRes)
    expect(pollData.state.acceptingAnswers).toBe(true)
    expect(pollData.state.answersCount).toBe(5)
    expect(pollData.state.maxAnswerIndex).toBe(4)
    expect(pollData.state.isSurvey).toBe(true)
    // 4. Submit DTMF key 5 -> answerIndex 4
    const answerRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId: joinData.rosterPlayerId,
        callId: "call-001",
        phone: "+972501234567",
        answerIndex: 4,
      },
    })
    expect(answerRes.status).toBe(StatusCodes.OK)
    const answerData = await json<{
      ok: boolean
      accepted: boolean
      isSurvey?: boolean
    }>(answerRes)
    expect(answerData.ok).toBe(true)
    expect(answerData.accepted).toBe(true)
    expect(answerData.isSurvey).toBe(true)
    ;(
      game as unknown as {
        round: {
          endTimer(): void
        }
      }
    ).round.endTimer()
    await vi.advanceTimersByTimeAsync(1000)
    const revealStatus = ((
      game as unknown as {
        managerStatus?: unknown
      }
    ).managerStatus ??
      (
        game as unknown as {
          lastBroadcastStatus?: unknown
        }
      ).lastBroadcastStatus) as {
      name: string
      data: {
        responses: Record<number, number>
      }
    }
    expect(revealStatus.name).toBe(STATUS.SHOW_RESPONSES)
    expect(revealStatus.data.responses[4]).toBe(1)
  })
  it("phone multiselect submits an atomic scored answer and rejects stale or malformed selections", async () => {
    const q = createQuestion({
      type: "multi",
      answers: ["One", "Two", "Three", "Four"],
      solutions: [0, 2],
      options: { scoringMode: "strict" },
      time: 20,
    })
    const { id: quizzId } = saveQuizz(createQuizz([q]))
    const { gameId, inviteCode } = await json<{ gameId: string; inviteCode: string }>(
      await request("/games", { method: "POST", token: managerToken, body: { quizzId } }),
    )
    const game = Registry.getInstance().getGameById(gameId)!
    const caller = { callId: "multi-test-1", phone: "+972501234567" }
    const joined = await json<{ rosterPlayerId: string }>(
      await request("/games/pilot-phone", {
        method: "POST", body: { action: "join_or_poll", inviteCode, ...caller },
      }),
    )
    await startPersistedGame(game, q)
    const identity = { gameId, rosterPlayerId: joined.rosterPlayerId, ...caller }
    const poll = await json<{ state: { epoch: number; isSupportedOnPstn: boolean; isMultipleSelection: boolean } }>(
      await request("/games/pilot-phone", {
        method: "POST", body: { action: "join_or_poll", ...identity },
      }),
    )
    expect(poll.state).toMatchObject({ isSupportedOnPstn: true, isMultipleSelection: true })
    const epoch = poll.state.epoch
    const vote = async (body: Record<string, unknown>) =>
      json(await request("/games/pilot-phone", {
        method: "POST", body: { action: "answer", ...identity, ...body },
      }))
    expect(await vote({ epoch, answerIndex: 0 })).toMatchObject({ accepted: false })
    expect(await vote({ epoch, answerIndexes: [0, 0] })).toMatchObject({ accepted: false })
    expect(await vote({ epoch: epoch - 1, answerIndexes: [0, 2] })).toMatchObject({ accepted: false, reason: "stale_question_epoch" })
    expect(await vote({ epoch, answerIndexes: [0, 2] })).toMatchObject({ accepted: true })
    expect(await vote({ epoch, answerIndexes: [0, 2] })).toMatchObject({ accepted: false })
    ;(game as unknown as { round: { endTimer(): void } }).round.endTimer()
    await vi.advanceTimersByTimeAsync(1000)
    expect(game.players[0]?.points).toBeGreaterThan(0)
  })
  it("A02: bounds validation (2..5), rejects invalid indices, unsupported types, and enforces phone limits", async () => {
    const q5 = createQuestion({
      answers: ["Option 1", "Option 2", "Option 3", "Option 4", "Option 5"],
      playMode: "survey",
      solutions: [],
      cooldown: 3,
      time: 15,
    })
    const q4 = createQuestion({
      answers: ["Option 1", "Option 2", "Option 3", "Option 4"],
      playMode: "quiz",
      solutions: [0],
      cooldown: 3,
      time: 15,
    })
    const qEst = createEstimationQuestion()
    const quizz = createQuizz([q5, q4, qEst])
    const { id: quizzId } = saveQuizz(quizz)
    const createRes = await request("/games", {
      method: "POST",
      token: managerToken,
      body: {
        quizzId,
      },
    })
    const { gameId, inviteCode } = await json<{
      gameId: string
      inviteCode: string
    }>(createRes)
    const game = Registry.getInstance().getGameById(gameId)!
    // Keep voting open after this sole caller votes so duplicate detection is exercised.
    game.updateSettings({ endOnAllAnswered: false })
    // Join caller
    const joinRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "join_or_poll",
        inviteCode,
        callId: "call-002",
        phone: "+972509999999",
      },
    })
    expect(joinRes.status).toBe(StatusCodes.OK)
    const { rosterPlayerId } = await json<{
      rosterPlayerId: string
    }>(joinRes)
    // Start Question 1 (5 options)
    await startPersistedGame(game, q5)
    // Test out-of-bounds: index 5 (would be key 6) on 5-option question
    const outOfBounds = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 5,
      },
    })
    const oobData = await json<{
      ok: boolean
      accepted: boolean
      reason: string
    }>(outOfBounds)
    expect(oobData.accepted).toBe(false)
    expect(oobData.reason).toBe("invalid_answer_index")
    // Test negative index: index -1 rejected by schema validator
    const negativeRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: -1,
      },
    })
    expect(negativeRes.status).toBe(StatusCodes.BAD_REQUEST)
    // Test non-integer index: 2.7 rejected by schema validator
    const floatRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 2.7,
      },
    })
    expect(floatRes.status).toBe(StatusCodes.BAD_REQUEST)
    // Vote valid index 2
    const validVote = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 2,
      },
    })
    const validData = await json<{
      ok: boolean
      accepted: boolean
    }>(validVote)
    expect(validData.accepted).toBe(true)
    // Duplicate answer in same question -> duplicate_answer
    const dupVote = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 3,
      },
    })
    const dupData = await json<{
      ok: boolean
      accepted: boolean
      reason: string
    }>(dupVote)
    expect(dupData.accepted).toBe(false)
    expect(dupData.reason).toBe("duplicate_answer")
    ;(
      game as unknown as {
        round: {
          endTimer(): void
        }
      }
    ).round.endTimer()
    await vi.advanceTimersByTimeAsync(1000)
    // A survey has no score leaderboard between its reveal and the next question.
    expect(game.roundManager.currentStepName).toBe("reveal")
    game.advance()
    expect(game.roundManager.currentQuestionIndex).toBe(1)
    await vi.advanceTimersByTimeAsync(
      NEXT_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
    )
    // In 4-option question: verify maxAnswerIndex is 3
    const pollQ4 = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "join_or_poll",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
      },
    })
    const q4Data = await json<{
      state: {
        answersCount: number
        maxAnswerIndex: number
      }
    }>(pollQ4)
    expect(q4Data.state.answersCount).toBe(4)
    expect(q4Data.state.maxAnswerIndex).toBe(3)
    // In 4-option question: answerIndex 4 (key 5) MUST be rejected!
    const rejectKey5On4Options = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 4,
      },
    })
    const rejectData = await json<{
      ok: boolean
      accepted: boolean
      reason: string
    }>(rejectKey5On4Options)
    expect(rejectData.accepted).toBe(false)
    expect(rejectData.reason).toBe("invalid_answer_index")
    // In 4-option question: answerIndex 3 (key 4) is accepted
    const acceptKey4On4Options = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 3,
      },
    })
    const acceptData = await json<{
      ok: boolean
      accepted: boolean
    }>(acceptKey4On4Options)
    expect(acceptData.accepted).toBe(true)
    ;(
      game as unknown as {
        round: {
          endTimer(): void
        }
      }
    ).round.endTimer()
    await vi.advanceTimersByTimeAsync(1000)
    const state = runtimeIo.lastEvent("manager", EXTENSION_EVENTS.STATE)
      ?.data as ExtensionStateEnvelope | undefined
    expect(state?.extras).toMatchObject({
      defaults: { leaderboardPolicy: "cardOnly" },
    })
    expect(game.roundManager.currentStepName).toBe("reveal")
    // No authored leaderboard card: one host advance starts the estimation.
    game.advance()
    expect(game.roundManager.currentQuestionIndex).toBe(2)
    expect(game.roundManager.currentStepName).toBeNull()
    await vi.advanceTimersByTimeAsync(
      NEXT_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
    )
    // Estimation is not single-choice PSTN supported
    const estVote = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-002",
        phone: "+972509999999",
        answerIndex: 1,
      },
    })
    const estData = await json<{
      ok: boolean
      accepted: boolean
      reason: string
    }>(estVote)
    expect(estData.accepted).toBe(false)
    expect(estData.reason).toContain("not supported via telephone keypad")
  })
  it("enforces TADA_PILOT_SECRET when configured", async () => {
    process.env.TADA_PILOT_SECRET = "super-secret-token"

    try {
      const q = createQuestion({
        cooldown: 3,
      })
      const quizz = createQuizz([q])
      const { id: quizzId } = saveQuizz(quizz)
      const createRes = await request("/games", {
        method: "POST",
        token: managerToken,
        body: {
          quizzId,
        },
      })
      const { inviteCode } = await json<{
        inviteCode: string
      }>(createRes)
      // Request without secret -> 401
      const noSecretRes = await request("/games/pilot-phone", {
        method: "POST",
        pilotSecret: null,
        body: {
          action: "join_or_poll",
          inviteCode,
          phone: "+972501111111",
          callId: "sec-01",
        },
      })
      expect(noSecretRes.status).toBe(StatusCodes.UNAUTHORIZED)
      // Request with wrong secret -> 401
      const wrongSecretRes = await request("/games/pilot-phone", {
        method: "POST",
        headers: {
          "x-tada-pilot-secret": "wrong",
        },
        body: {
          action: "join_or_poll",
          inviteCode,
          phone: "+972501111111",
          callId: "sec-01",
        },
      })
      expect(wrongSecretRes.status).toBe(StatusCodes.UNAUTHORIZED)
      // Request with correct secret -> 200
      const correctSecretRes = await request("/games/pilot-phone", {
        method: "POST",
        headers: {
          "x-tada-pilot-secret": "super-secret-token",
        },
        body: {
          action: "join_or_poll",
          inviteCode,
          phone: "+972501111111",
          callId: "sec-01",
        },
      })
      expect(correctSecretRes.status).toBe(StatusCodes.OK)
      // An unset server secret must remain fail-closed, even with a supplied header.
      delete process.env.TADA_PILOT_SECRET
      const unconfiguredRes = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "join_or_poll",
          inviteCode,
          phone: "+972501111111",
          callId: "sec-unconfigured",
        },
      })
      expect(unconfiguredRes.status).toBe(StatusCodes.UNAUTHORIZED)
    } finally {
      delete process.env.TADA_PILOT_SECRET
    }
  })
  it("allows telephone participant to revote after Previous Screen reopens question in new epoch", async () => {
    const q1 = createQuestion({
      answers: ["A", "B", "C", "D", "E"],
      solutions: [0],
      cooldown: 3,
      time: 15,
    })
    const quizz = createQuizz([q1])
    const { id: quizzId } = saveQuizz(quizz)
    const createRes = await request("/games", {
      method: "POST",
      token: managerToken,
      body: {
        quizzId,
      },
    })
    const { gameId, inviteCode } = await json<{
      gameId: string
      inviteCode: string
    }>(createRes)
    const game = Registry.getInstance().getGameById(gameId)!
    // This scenario advances manually and submits a second vote in the same epoch.
    game.updateSettings({ endOnAllAnswered: false })
    // Join phone participant
    const joinRes = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "join_or_poll",
        inviteCode,
        callId: "call-revote-1",
        phone: "+972509998888",
      },
    })
    const { rosterPlayerId } = await json<{
      rosterPlayerId: string
    }>(joinRes)
    // Start game
    await startPersistedGame(game, q1)
    const initialEpoch = game.getCurrentQuestionPstnSupport().epoch
    // 1. Initial vote: DTMF 2 (answerIndex 1 - wrong)
    const vote1 = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-revote-1",
        phone: "+972509998888",
        answerIndex: 1,
        epoch: initialEpoch,
      },
    })
    const vote1Data = await json<{
      ok: boolean
      accepted: boolean
    }>(vote1)
    expect(vote1Data.accepted).toBe(true)
    // Advance to reveal
    game.advance()
    await vi.advanceTimersByTimeAsync(1000)
    expect(game.roundManager.currentStepName).toBe("reveal")
    // 2. Host clicks Previous Screen to reopen question for fresh vote
    const canPrev = game.roundManager.canPrevious()
    expect(canPrev.can).toBe(true)
    expect(canPrev.willReopenQuestion).toBe(true)
    const reopened = game.roundManager.previousScreen()
    expect(reopened).toBe(true)
    // A reopened question uses the same platform-owned reading interval.
    await vi.advanceTimersByTimeAsync(
      NEXT_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
    )
    expect(game.roundManager.isCurrentlyAcceptingAnswers).toBe(true)
    expect(game.roundManager.getAnswerCount()).toBe(0)
    const newEpoch = game.getCurrentQuestionPstnSupport().epoch
    expect(newEpoch).toBeGreaterThan(initialEpoch)
    // 3. Stale epoch vote is rejected
    const staleVote = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-revote-1",
        phone: "+972509998888",
        answerIndex: 0,
        // Stale!
        epoch: initialEpoch,
      },
    })
    const staleData = await json<{
      ok: boolean
      accepted: boolean
      reason: string
    }>(staleVote)
    expect(staleData.accepted).toBe(false)
    expect(staleData.reason).toBe("stale_question_epoch")
    // 4. Fresh revote with new epoch: DTMF 1 (answerIndex 0 - correct!)
    const revote = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-revote-1",
        phone: "+972509998888",
        answerIndex: 0,
        epoch: newEpoch,
      },
    })
    const revoteData = await json<{
      ok: boolean
      accepted: boolean
    }>(revote)
    expect(revoteData.accepted).toBe(true)
    expect(game.roundManager.getAnswerCount()).toBe(1)
    // 5. Duplicate vote in SAME epoch is rejected
    const dupVote = await request("/games/pilot-phone", {
      method: "POST",
      body: {
        action: "answer",
        gameId,
        rosterPlayerId,
        callId: "call-revote-1",
        phone: "+972509998888",
        answerIndex: 4,
        epoch: newEpoch,
      },
    })
    const dupData = await json<{
      ok: boolean
      accepted: boolean
      reason: string
    }>(dupVote)
    expect(dupData.accepted).toBe(false)
    expect(dupData.reason).toBe("duplicate_answer")
    // Advance to reveal: Option 0 has 1 count, Option 1 has 0 count
    game.advance()
    await vi.advanceTimersByTimeAsync(1000)
    expect(game.roundManager.currentStepName).toBe("reveal")
    const revealDist = game.roundManager.getRevealDistribution()
    expect(revealDist?.options?.[0].count).toBe(1)
    expect(revealDist?.options?.[1].count).toBe(0)
  })
  it.each([false, true])(
    "withholds phone verdict and points through the authoritative reveal, pause and redial boundary (endOnAllAnswered=%s)",
    async (endOnAllAnswered) => {
      const question = createQuestion({
        answers: ["Correct", "Other"],
        solutions: [0],
        cooldown: 3,
        time: 60,
      })
      const { id: quizzId } = saveQuizz(createQuizz([question]))
      const created = await request("/games", {
        method: "POST",
        token: managerToken,
        body: { quizzId },
      })
      expect(created.ok).toBe(true)
      const { gameId, inviteCode } = await json<{
        gameId: string
        inviteCode: string
      }>(created)
      const game = Registry.getInstance().getGameById(gameId)!
      const phone = "+972590000001"
      let callId = "phone-reveal-initial"
      const joined = await request("/games/pilot-phone", {
        method: "POST",
        body: { action: "join_or_poll", inviteCode, callId, phone },
      })
      expect(joined.status).toBe(StatusCodes.OK)
      const { rosterPlayerId } = await json<{
        rosterPlayerId: string
      }>(joined)
      game.updateSettings({ endOnAllAnswered })
      await startPersistedGame(game, question)
      const { epoch } = game.getCurrentQuestionPstnSupport()
      const vote = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "answer",
          gameId,
          rosterPlayerId,
          callId,
          phone,
          answerIndex: 0,
          epoch,
        },
      })
      expect(vote.status).toBe(StatusCodes.OK)
      const acknowledged = await json<{
        accepted: boolean
        correct?: boolean
        verdictPending?: boolean
      }>(vote)
      expect(acknowledged).toMatchObject({
        accepted: true,
        verdictPending: true,
      })
      expect(acknowledged.correct).toBeUndefined()

      if (!endOnAllAnswered) {
        game.advance()
      }

      await vi.advanceTimersByTimeAsync(1000)
      expect(game.roundManager.currentStepName).toBe("reveal")
      const snapshot = () =>
        runtimeIo.lastEvent("manager", EXTENSION_EVENTS.STATE)
          ?.data as ExtensionStateEnvelope
      expect(snapshot().phase).toBe("responses")
      expect(
        (
          snapshot().extras.resultPlayback as {
            elapsedMs: number
          }
        ).elapsedMs,
      ).toBeLessThan(3000)
      const poll = async () => {
        const response = await request("/games/pilot-phone", {
          method: "POST",
          body: {
            action: "join_or_poll",
            gameId,
            rosterPlayerId,
            callId,
            phone,
          },
        })
        expect(response.status).toBe(StatusCodes.OK)

        return json<{
          state: {
            points: number
            lastVerdict: {
              epoch: number
              correct: boolean
              points: number
            } | null
          }
        }>(response)
      }
      const beforeReveal = await poll()
      expect(beforeReveal.state.lastVerdict).toBeNull()
      expect(beforeReveal.state.points).toBe(0)
      const command = (action: "PAUSE_GAME" | "RESUME_GAME") =>
        game.handleExtensionCommand({
          v: 1,
          gameId,
          requestId: crypto.randomUUID(),
          action,
          payload: { epoch },
        })
      command("PAUSE_GAME")
      expect(game.roundManager.isPaused).toBe(true)
      const pausedElapsed = (
        snapshot().extras.resultPlayback as {
          elapsedMs: number
        }
      ).elapsedMs
      await vi.advanceTimersByTimeAsync(9000)
      expect((await poll()).state.lastVerdict).toBeNull()
      const hungUp = await request("/games/pilot-phone", {
        method: "POST",
        body: { action: "hangup", gameId, rosterPlayerId, callId, phone },
      })
      expect(hungUp.status).toBe(StatusCodes.OK)
      callId = "phone-reveal-redial"
      const redialed = await poll()
      expect(redialed.state.lastVerdict).toBeNull()
      expect(redialed.state.points).toBe(0)
      command("RESUME_GAME")
      await vi.advanceTimersByTimeAsync(2999 - pausedElapsed)
      expect((await poll()).state.lastVerdict).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      const revealed = await poll()
      expect(revealed.state.lastVerdict).toMatchObject({ correct: true, epoch })
      expect(revealed.state.points).toBeGreaterThan(0)
    },
  )
  it.each(["legacy quiz", "survey"] as const)(
    "preserves %s phone result semantics",
    async (kind) => {
      const survey = kind === "survey"
      const question = createQuestion({
        answers: ["First", "Second"],
        solutions: survey ? [] : [0],
        ...(survey ? { playMode: "survey" as const } : {}),
        cooldown: 3,
        time: 60,
      })
      let game: Game | undefined = undefined

      if (survey) {
        const { id: quizzId } = saveQuizz(
          createQuizz([question], QUIZZ_MODES.SURVEY),
        )
        const created = await request("/games", {
          method: "POST",
          token: managerToken,
          body: { quizzId },
        })
        expect(created.ok).toBe(true)
        const room = await json<{
          gameId: string
        }>(created)
        game = Registry.getInstance().getGameById(room.gameId)!
      } else {
        game = new Game(runtimeIo.io, "manager", createQuizz([question]))
        Registry.getInstance().addGame(game)
      }

      const phone = survey ? "+972590000002" : "+972590000003"
      const callId = survey ? "survey-reveal" : "legacy-reveal"
      const joined = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "join_or_poll",
          inviteCode: game.inviteCode,
          callId,
          phone,
        },
      })
      expect(joined.status).toBe(StatusCodes.OK)
      const { rosterPlayerId } = await json<{
        rosterPlayerId: string
      }>(joined)
      game.updateSettings({ endOnAllAnswered: false })

      if (survey) {
        await startPersistedGame(game, question)
      } else {
        const started = game.start(runtimeIo.createSocket("manager"))
        await vi.advanceTimersByTimeAsync(
          FIRST_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
        )
        await started
      }

      const { epoch } = game.getCurrentQuestionPstnSupport()
      const response = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "answer",
          gameId: game.gameId,
          rosterPlayerId,
          callId,
          phone,
          answerIndex: 0,
          epoch,
        },
      })
      expect(response.status).toBe(StatusCodes.OK)
      expect(await json(response)).toMatchObject({
        accepted: true,
        ...(survey ? { isSurvey: true } : {}),
      })
      game.advance()
      await vi.advanceTimersByTimeAsync(survey ? 4000 : 1000)
      const polled = await request("/games/pilot-phone", {
        method: "POST",
        body: {
          action: "join_or_poll",
          gameId: game.gameId,
          rosterPlayerId,
          callId,
          phone,
        },
      })
      expect(polled.status).toBe(StatusCodes.OK)
      const { state } = await json<{
        state: {
          points: number
          isSurvey: boolean
          lastVerdict: {
            correct: boolean
          } | null
        }
      }>(polled)

      if (survey) {
        expect(state.isSurvey).toBe(true)
        expect(state.lastVerdict).toBeNull()
        expect(state.points).toBe(0)
      } else {
        expect(state.lastVerdict).toMatchObject({ correct: true })
        expect(state.points).toBeGreaterThan(0)
      }
    },
  )
})
