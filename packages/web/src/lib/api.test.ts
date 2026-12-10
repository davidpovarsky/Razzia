import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const storage = new Map<string, string>()
const fetchMock = vi.fn<typeof fetch>()

const token = (identity: string) =>
  `header.${Buffer.from(
    JSON.stringify({
      sub: identity,
      role: "manager",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url")}.signature`

const deferredResponse = () => {
  let resolve: (value: Response) => void = () => {
    throw new Error("Response resolver was not initialized")
  }
  const promise = new Promise<Response>((accept) => {
    resolve = accept
  })

  return { promise, resolve }
}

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
  vi.stubGlobal("sessionStorage", { getItem: () => null })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("unauthorized response ownership", () => {
  it("preserves a newer login while rejecting an older request's 401", async () => {
    const response = deferredResponse()
    fetchMock.mockReturnValue(response.promise)
    const session = await import("./session")
    const original = token("previous")
    const current = token("current")
    session.setToken(original)
    const { api } = await import("./api")
    const pending = api.quizz.$get()

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    expect(
      new Headers(fetchMock.mock.calls[0][1]?.headers).get("Authorization"),
    ).toBe(`Bearer ${original}`)
    session.setToken(current)
    response.resolve(new Response(null, { status: 401 }))
    await expect(pending).rejects.toMatchObject({
      status: 401,
      key: "errors:auth.unauthorized",
    })
    expect(session.getToken()).toBe(current)
    expect(storage.get("token")).toBe(current)
  })

  it("still clears the credential that the server actually rejected", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    const session = await import("./session")
    session.setToken(token("rejected"))
    const { api } = await import("./api")

    await expect(api.quizz.$get()).rejects.toMatchObject({
      status: 401,
      key: "errors:auth.unauthorized",
    })
    expect(session.getToken()).toBeNull()
    expect(storage.has("token")).toBe(false)
  })

  it("preserves managed-client expiration behavior and the separate owner token", async () => {
    const events = new EventTarget()
    const expired = vi.fn()
    const replace = vi.fn()
    vi.stubGlobal("window", {
      addEventListener: events.addEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
      location: { pathname: "/party/manager/isolated-room", replace },
    })
    const managed = await import("./managed-client-session")
    events.addEventListener(managed.MANAGED_CLIENT_EXPIRED_EVENT, expired)
    managed.enterManagedClientMode()
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    const session = await import("./session")
    const owner = token("separate-owner")
    session.setToken(owner)
    const { api } = await import("./api")

    await expect(api.quizz.$get()).rejects.toMatchObject({
      status: 401,
      key: "errors:auth.unauthorized",
    })
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers)
    expect(headers.has("Authorization")).toBe(false)
    expect(headers.get("X-Tadazz-Session")).toBe("managed-client")
    expect(expired).toHaveBeenCalledOnce()
    expect(replace).toHaveBeenCalledWith("/client?expired=1")
    expect(session.getToken()).toBe(owner)
    expect(storage.get("token")).toBe(owner)
  })

  it("does not clear a session for an unrelated non-401 response", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 403 }))
    const session = await import("./session")
    const current = token("current")
    session.setToken(current)
    const { api } = await import("./api")

    expect((await api.quizz.$get()).status).toBe(403)
    expect(session.getToken()).toBe(current)
  })
})
