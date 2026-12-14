import { SESSION_ROLES } from "@razzia/common/constants"
import type { SessionResponse } from "@razzia/common/types/auth"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const now = () => Math.floor(Date.now() / 1000)

const createToken = (claims: Record<string, unknown>) =>
  `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`

const validToken = (role: string = SESSION_ROLES.MANAGER) =>
  createToken({ sub: "client", role, exp: now() + 3600 })

const expiredToken = () =>
  createToken({ sub: "client", role: SESSION_ROLES.MANAGER, exp: now() - 1 })

const storage = new Map<string, string>()

const fetchMock = vi.fn<typeof fetch>()

const loadSession = () => import("@razzia/web/lib/session")

const mockSessionResponse = (session: SessionResponse) =>
  fetchMock.mockResolvedValue(Response.json(session))

beforeEach(() => {
  vi.resetModules()
  storage.clear()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("session", () => {
  it("reads the role from a valid stored token", async () => {
    storage.set("token", validToken())

    const { getClientId, getRole } = await loadSession()

    expect(getClientId()).toBe("client")
    expect(getRole()).toBe(SESSION_ROLES.MANAGER)
  })

  it("falls back to the player role once the token expired", async () => {
    storage.set("token", expiredToken())

    const { getRole, isExpired } = await loadSession()

    expect(isExpired()).toBe(true)
    expect(getRole()).toBe(SESSION_ROLES.PLAYER)
  })

  it("reuses a valid token without calling the server", async () => {
    storage.set("token", validToken())

    const { ensureSession } = await loadSession()

    await expect(ensureSession()).resolves.toMatchObject({ clientId: "client" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("renews an expired token once for concurrent callers", async () => {
    const token = expiredToken()
    const renewed = validToken(SESSION_ROLES.PLAYER)

    storage.set("token", token)
    mockSessionResponse({
      token: renewed,
      clientId: "client",
      role: SESSION_ROLES.PLAYER,
      expiresAt: now() + 3600,
    })

    const { ensureSession, getToken } = await loadSession()

    await Promise.all([ensureSession(), ensureSession()])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1]?.body).toBe(JSON.stringify({ token }))
    expect(getToken()).toBe(renewed)
    expect(storage.get("token")).toBe(renewed)
  })

  it("fails when the server refuses to create a session", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))

    const { ensureSession } = await loadSession()

    await expect(ensureSession()).rejects.toThrow("errors:auth.sessionFailed")
  })
})

const deferred = <Value>() => {
  const unavailable = () => {
    throw new Error("Deferred resolver was not initialized")
  }
  let resolve: (value: Value) => void = unavailable
  let reject: (reason?: unknown) => void = unavailable
  const promise = new Promise<Value>((accept, refuse) => {
    resolve = accept
    reject = refuse
  })

  return { promise, resolve, reject }
}

const playerSession = (clientId: string): SessionResponse => {
  const expiresAt = now() + 3600

  return {
    token: createToken({
      sub: clientId,
      role: SESSION_ROLES.PLAYER,
      exp: expiresAt,
    }),
    clientId,
    role: SESSION_ROLES.PLAYER,
    expiresAt,
  }
}

describe("session response ownership", () => {
  it("keeps an explicit manager login when an older guest response arrives", async () => {
    const response = deferred<Response>()
    fetchMock.mockReturnValue(response.promise)
    const session = await loadSession()
    const pending = session.ensureSession()
    const manager = validToken()

    session.setToken(manager)
    response.resolve(Response.json(playerSession("older-guest")))

    await expect(pending).resolves.toMatchObject({
      token: manager,
      clientId: "client",
      role: SESSION_ROLES.MANAGER,
    })
    expect(session.getToken()).toBe(manager)
    expect(storage.get("token")).toBe(manager)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each(["refused", "network", "invalid-json"] as const)(
    "keeps a newer login when an older session request ends with %s",
    async (kind) => {
      const response = deferred<Response>()
      fetchMock.mockReturnValue(response.promise)
      const session = await loadSession()
      const pending = session.ensureSession()
      const manager = validToken()

      session.setToken(manager)

      if (kind === "network") {
        response.reject(new TypeError("Synthetic network failure"))
      } else {
        response.resolve(
          kind === "refused"
            ? new Response(null, { status: 500 })
            : new Response("invalid JSON"),
        )
      }

      await expect(pending).resolves.toMatchObject({
        token: manager,
        role: SESSION_ROLES.MANAGER,
      })
      expect(session.getToken()).toBe(manager)
      expect(storage.get("token")).toBe(manager)
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )

  it("starts and deduplicates a new request after clearing a pending session", async () => {
    const oldResponse = deferred<Response>()
    const newResponse = deferred<Response>()
    fetchMock
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise)
    const session = await loadSession()
    const oldPending = session.ensureSession()

    session.clearToken()
    const newPending = session.ensureSession()
    expect(newPending).not.toBe(oldPending)
    expect(session.ensureSession()).toBe(newPending)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const fresh = playerSession("fresh-after-clear")
    newResponse.resolve(Response.json(fresh))
    await expect(newPending).resolves.toEqual(fresh)
    oldResponse.resolve(Response.json(playerSession("stale-before-clear")))
    await expect(oldPending).resolves.toEqual(fresh)
    expect(session.getToken()).toBe(fresh.token)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not await itself when clearing is followed by the old response", async () => {
    const oldResponse = deferred<Response>()
    const newResponse = deferred<Response>()
    fetchMock
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise)
    const session = await loadSession()
    const pending = session.ensureSession()

    session.clearToken()
    oldResponse.resolve(Response.json(playerSession("discarded")))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const fresh = playerSession("after-clear")
    newResponse.resolve(Response.json(fresh))
    await expect(pending).resolves.toEqual(fresh)
    expect(session.getToken()).toBe(fresh.token)
  })

  it("does not clear a newer pending request when an older promise finishes", async () => {
    const oldBody = deferred<SessionResponse>()
    const newResponse = deferred<Response>()
    const firstResponse = new Response()
    const readBody = vi
      .spyOn(firstResponse, "json")
      .mockReturnValue(oldBody.promise)
    fetchMock
      .mockResolvedValueOnce(firstResponse)
      .mockReturnValueOnce(newResponse.promise)
    const session = await loadSession()
    let newer: Promise<SessionResponse> | undefined = undefined
    // Schedule explicit clearing after the old body is consumed but before
    // that request's completion callbacks run.
    const scheduled = oldBody.promise.then(() => {
      queueMicrotask(() => {
        session.clearToken()
        newer = session.ensureSession()
      })
    })
    const first = session.ensureSession()

    await vi.waitFor(() => expect(readBody).toHaveBeenCalledOnce())
    oldBody.resolve(playerSession("first"))
    await first
    await scheduled
    expect(newer).toBeDefined()
    const deduplicated = session.ensureSession()
    void deduplicated.catch(() => undefined)
    expect(deduplicated).toBe(newer)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const fresh = playerSession("newer")
    newResponse.resolve(Response.json(fresh))
    await expect(newer).resolves.toEqual(fresh)
    expect(session.getToken()).toBe(fresh.token)
  })
})

describe("returning account session", () => {
  it("persists a renewed manager after the original access token expires", async () => {
    const old = expiredToken()
    const renewed = validToken()
    storage.set("token", old)
    mockSessionResponse({
      token: renewed,
      clientId: "client",
      role: SESSION_ROLES.MANAGER,
      expiresAt: now() + 3600,
    })
    const session = await loadSession()
    await expect(session.ensureSession()).resolves.toMatchObject({
      role: SESSION_ROLES.MANAGER,
    })
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe("same-origin")
    expect(session.getRole()).toBe(SESSION_ROLES.MANAGER)
    expect(storage.get("token")).toBe(renewed)
  })

  it("prevents silent cookie restoration following offline sign-out", async () => {
    storage.set("token", validToken())
    const session = await loadSession()
    session.markExplicitLogout()
    expect(session.getToken()).toBeNull()
    mockSessionResponse(playerSession("after-offline-logout"))
    await session.ensureSession()
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe("omit")
    expect(session.getRole()).toBe(SESSION_ROLES.PLAYER)
    session.setToken(validToken())
    expect(session.getRole()).toBe(SESSION_ROLES.MANAGER)
    expect(storage.has("tadazz.explicit-sign-out")).toBe(false)
  })

  it("does not let a pending renewal undo explicit logout", async () => {
    storage.set("token", expiredToken())
    const first = deferred<Response>()
    const guest = playerSession("after-sign-out")
    fetchMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(Response.json(guest))
    const session = await loadSession()
    const pending = session.ensureSession()
    session.markExplicitLogout()
    first.resolve(
      Response.json({
        token: validToken(),
        clientId: "client",
        role: SESSION_ROLES.MANAGER,
        expiresAt: now() + 3600,
      }),
    )
    await expect(pending).resolves.toMatchObject({ role: SESSION_ROLES.PLAYER })
    expect(fetchMock.mock.calls[1][1]?.credentials).toBe("omit")
    expect(session.getToken()).toBe(guest.token)
  })
})
