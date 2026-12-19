import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { SESSION_ROLES } from "@razzia/common/constants"
import { app } from "@razzia/socket/app"
import { mintToken } from "@razzia/socket/services/auth"
import {
  registerAccount,
  issueCode,
  consumeCode,
} from "@razzia/socket/services/account-auth"
import { ensureAccountStorage } from "@razzia/socket/services/account-directory"
import { closeAccountDb } from "@razzia/socket/services/account-db"
import { withAccount } from "@razzia/socket/services/account-scope"
import { initConfig, saveQuizz } from "@razzia/socket/services/config"
import { setIo } from "@razzia/socket/services/io"
import Registry from "@razzia/socket/services/registry"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"

const root = mkdtempSync(join(tmpdir(), "tadazz-room-idempotency-"))
let tokenA = "",
  tokenB = "",
  playerToken = ""
let quizA = "",
  anotherQuizA = "",
  quizB = ""

const create = (body: unknown, token = tokenA, path = "/api/games") =>
  app.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })

beforeAll(async () => {
  vi.stubEnv("CONFIG_PATH", root)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  setIo(createFakeIo().io)
  const provision = async (email: string) => {
    const account = await registerAccount(
      email,
      "Disposable-room-test-password-2026",
    )
    consumeCode(email, "verify", issueCode(account.id, "verify"))
    ensureAccountStorage(account.id)
    const { token } = await mintToken(account.id, SESSION_ROLES.MANAGER)
    const quizzId = await withAccount(account.id, () => {
      initConfig()

      return saveQuizz(createQuizz([createQuestion()])).id
    })

    return { id: account.id, token, quizzId }
  }
  const authorA = await provision("room-a@example.invalid")
  const authorB = await provision("room-b@example.invalid")
  tokenA = authorA.token
  tokenB = authorB.token
  quizA = authorA.quizzId
  quizB = authorB.quizzId
  anotherQuizA = await withAccount(
    authorA.id,
    () => saveQuizz(createQuizz([createQuestion()])).id,
  )
  playerToken = (await mintToken(authorA.id, SESSION_ROLES.PLAYER)).token
})

afterEach(() => {
  for (const game of Registry.getInstance().getAllGames()) {
    Registry.getInstance().removeGame(game.gameId)
  }
})

afterAll(() => {
  Registry.getInstance().cleanup()
  closeAccountDb()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

describe("room creation retry identity", () => {
  it("replays the same live room after a lost response, including concurrent retries", async () => {
    const requestId = randomUUID()
    const body = { quizzId: quizA, requestId }
    const [first, concurrent] = await Promise.all([create(body), create(body)])
    expect(first.status).toBe(201)
    // Deliberately discard the first body, as a disconnected caller would.
    const [registered] = Registry.getInstance().getAllGames()
    const replies = [concurrent, await create(body)]
    for (const response of replies) {
      expect(response.status).toBe(201)
      expect(await response.json()).toEqual({
        gameId: registered.gameId,
        inviteCode: registered.inviteCode,
      })
    }
    expect(Registry.getInstance().getGameCount()).toBe(1)
  })

  it("binds the identity to the original quiz and rejects a different valid quiz", async () => {
    const requestId = randomUUID()
    expect((await create({ quizzId: quizA, requestId })).status).toBe(201)
    const conflict = await create({ quizzId: anotherQuizA, requestId })
    expect(conflict.status).toBe(409)
    expect(await conflict.json()).toEqual({
      error: "game-creation-request-conflict",
    })
    expect(Registry.getInstance().getGameCount()).toBe(1)
  })

  it("isolates identical identities by authenticated owner and preserves quiz authorization", async () => {
    const requestId = randomUUID()
    const ownA = await create({ quizzId: quizA, requestId })
    const ownB = await create({ quizzId: quizB, requestId }, tokenB)
    expect(ownA.status).toBe(201)
    expect(ownB.status).toBe(201)
    const a = (await ownA.json()) as { gameId: string }
    const b = (await ownB.json()) as { gameId: string }
    expect(b.gameId).not.toBe(a.gameId)
    expect((await create({ quizzId: quizA, requestId }, tokenB)).status).toBe(
      404,
    )
    expect(Registry.getInstance().getGameCount()).toBe(2)
  })

  it("keeps optional-key compatibility for existing clients", async () => {
    const first = await create({ quizzId: quizA })
    const second = await create({ quizzId: quizA })
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(await first.json()).not.toEqual(await second.json())
    expect(Registry.getInstance().getGameCount()).toBe(2)
  })

  it("rejects malformed identities and unauthorized callers without making rooms", async () => {
    expect(
      (await create({ quizzId: quizA, requestId: "not-a-uuid" })).status,
    ).toBe(400)
    expect(
      (await create({ quizzId: quizA, requestId: randomUUID() }, "")).status,
    ).toBe(401)
    expect(
      (await create({ quizzId: quizA, requestId: randomUUID() }, playerToken))
        .status,
    ).toBe(401)
    expect(Registry.getInstance().getGameCount()).toBe(0)
  })

  it("resumes a live room only for an opted-in launch by its owner", async () => {
    const first = await create({ quizzId: quizA, requestId: randomUUID() })
    expect(first.status).toBe(201)
    const room = (await first.json()) as { gameId: string; inviteCode: string }

    const secondDevice = await create({
      quizzId: quizA,
      requestId: randomUUID(),
      resumeActive: true,
    })
    expect(secondDevice.ok).toBe(true)
    expect(await secondDevice.json()).toMatchObject({
      ...room,
      resumed: true,
    })
    expect(
      (await create({ quizzId: quizA, resumeActive: true }, tokenB)).status,
    ).toBe(404)
    expect(Registry.getInstance().getGameCount()).toBe(1)

    const deliberateNewRoom = await create({
      quizzId: quizA,
      requestId: randomUUID(),
    })
    expect(deliberateNewRoom.status).toBe(201)
    const newRoom = (await deliberateNewRoom.json()) as { gameId: string }
    expect(newRoom.gameId).not.toBe(room.gameId)
    expect(Registry.getInstance().getGameCount()).toBe(2)
  })

  it("routes native resume and request retries to the retained generation", async () => {
    const shared = mkdtempSync(join(root, "launch-affinity-"))
    vi.stubEnv("TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR", shared)
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "template-a")

    try {
      const body = { quizzId: quizA, requestId: randomUUID() }
      const first = await create(body)
      expect(first.status).toBe(201)
      const original = (await first.json()) as {
        gameId: string
        inviteCode: string
      }
      const location = `/api/games?gameId=${original.gameId}`
      vi.stubEnv("TADAZZ_RELEASE_GENERATION", "template-b")

      const retry = await create(body)
      expect(retry.status).toBe(307)
      expect(retry.headers.get("Location")).toBe(location)
      const resumeBody = {
        quizzId: quizA,
        requestId: randomUUID(),
        resumeActive: true,
      }
      const resume = await create(resumeBody)
      expect(resume.status).toBe(307)
      expect(resume.headers.get("Location")).toBe(location)
      expect((await create(body, tokenB)).status).toBe(404)
      expect(Registry.getInstance().getGameCount()).toBe(1)

      vi.stubEnv("TADAZZ_RELEASE_GENERATION", "template-a")
      expect(await (await create(body, tokenA, location)).json()).toEqual(
        original,
      )
      expect(await (await create(resumeBody, tokenA, location)).json()).toEqual(
        {
          ...original,
          resumed: true,
        },
      )

      vi.stubEnv("TADAZZ_RELEASE_GENERATION", "template-b")
      const fresh = await create({ quizzId: quizA, requestId: randomUUID() })
      expect(fresh.status).toBe(201)
      expect(await fresh.json()).not.toMatchObject({ gameId: original.gameId })
      expect(Registry.getInstance().getGameCount()).toBe(2)
    } finally {
      vi.stubEnv("TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR", "")
      vi.stubEnv("TADAZZ_RELEASE_GENERATION", "")
    }
  })

  it("allows a fresh room once the original volatile room has been removed", async () => {
    const body = { quizzId: quizA, requestId: randomUUID() }
    const first = (await (await create(body)).json()) as { gameId: string }
    Registry.getInstance().removeGame(first.gameId)
    const second = await create(body)
    expect(second.status).toBe(201)
    expect(((await second.json()) as { gameId: string }).gameId).not.toBe(
      first.gameId,
    )
    expect(Registry.getInstance().getGameCount()).toBe(1)
  })
})
