import { SESSION_ROLES } from "@razzia/common/constants"
import { managerAuthBeforeLoad } from "@razzia/web/features/manager/account-route-guard"
import { isRedirect } from "@tanstack/react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

interface RestoredSession {
  token: string
  clientId: string
  role: "manager" | "player"
  expiresAt: number
}

const session = vi.hoisted(() => ({
  token: null as string | null,
  ensureSession: vi.fn<() => Promise<RestoredSession>>(),
  clearToken: vi.fn(),
  setToken: vi.fn<(token: string) => void>(),
}))

vi.mock("@razzia/web/lib/session", () => ({
  ensureSession: session.ensureSession,
  getToken: () => session.token,
  clearToken: session.clearToken,
  setToken: session.setToken,
}))

function deferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => {
    throw new Error("Deferred promise is not initialized")
  }
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })

  return { promise, resolve }
}

const restored = (role: RestoredSession["role"]): RestoredSession => ({
  token: "restored-session",
  clientId: "isolated-client",
  role,
  expiresAt: 4_000_000_000,
})

beforeEach(() => {
  vi.resetAllMocks()
  session.token = null
  session.setToken.mockImplementation((token) => {
    session.token = token
  })
  session.clearToken.mockImplementation(() => {
    session.token = null
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("public native login during session restoration", () => {
  it("keeps restoration pending until the original response settles without accepting a manager", async () => {
    const pending = deferred<RestoredSession>()
    session.ensureSession.mockReturnValue(pending.promise)
    const fetch = vi.fn<typeof globalThis.fetch>()
    vi.stubGlobal("fetch", fetch)
    let completed = false
    const loading = managerAuthBeforeLoad().then(() => {
      completed = true
    })
    await Promise.resolve()
    expect(completed).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(session.setToken).not.toHaveBeenCalled()
    expect(session.clearToken).not.toHaveBeenCalled()
    pending.resolve(restored(SESSION_ROLES.PLAYER))
    await loading
    expect(completed).toBe(true)
  })

  it("keeps cookie-based manager restoration and server validation before redirecting", async () => {
    const pending = deferred<RestoredSession>()
    session.ensureSession.mockReturnValue(pending.promise)
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          role: SESSION_ROLES.MANAGER,
          token: "validated-manager",
        }),
      ),
    )
    vi.stubGlobal("fetch", fetch)
    const loading = managerAuthBeforeLoad()
    expect(fetch).not.toHaveBeenCalled()
    session.token = "restored-session"
    pending.resolve(restored(SESSION_ROLES.MANAGER))
    const outcome = await loading.then(
      () => null,
      (error: unknown) => error,
    )
    expect(isRedirect(outcome)).toBe(true)
    expect(fetch).toHaveBeenCalledWith("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "restored-session" }),
      cache: "no-store",
    })
    expect(session.setToken).toHaveBeenCalledWith("validated-manager")
  })

  it("clears a revoked manager without redirecting to protected content", async () => {
    session.token = "revoked-manager"
    session.ensureSession.mockResolvedValue(restored(SESSION_ROLES.MANAGER))
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(
          new Response(JSON.stringify({ role: SESSION_ROLES.PLAYER })),
        ),
    )
    await expect(managerAuthBeforeLoad()).resolves.toBeUndefined()
    expect(session.clearToken).toHaveBeenCalledOnce()
    expect(session.setToken).not.toHaveBeenCalled()
  })

  it("cannot restore or redirect a manager after explicit logout during validation", async () => {
    session.token = "old-manager"
    session.ensureSession.mockResolvedValue(restored(SESSION_ROLES.MANAGER))
    const validation = deferred<Response>()
    const requested = deferred<undefined>()
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(() => {
      requested.resolve(undefined)

      return validation.promise
    })
    vi.stubGlobal("fetch", fetch)
    const loading = managerAuthBeforeLoad()
    await requested.promise
    expect(fetch).toHaveBeenCalledOnce()
    session.token = null
    validation.resolve(
      new Response(
        JSON.stringify({ role: SESSION_ROLES.MANAGER, token: "late-manager" }),
      ),
    )
    await expect(loading).resolves.toBeUndefined()
    expect(session.setToken).not.toHaveBeenCalled()
    expect(session.clearToken).not.toHaveBeenCalled()
  })
})
