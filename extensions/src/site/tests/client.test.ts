import { beforeEach, describe, expect, it, vi } from "vitest"
vi.mock("@razzia/web/lib/session", () => ({
  clearToken: vi.fn(),
  ensureSession: vi.fn(
    () =>
      new Promise<never>((_resolve, reject) => {
        reject(new Error("Unexpected session renewal in valid-session fixture"))
      }),
  ),
  isExpired: vi.fn(() => false),
  getClientId: () => "alice",
  getRole: () => "manager",
  getToken: vi.fn(() => "secret-test-token"),
}))
import { clearToken, getToken } from "@razzia/web/lib/session"
import {
  catalogueEditSelection,
  installCatalogueCopy,
  safeReturnTo,
  siteKey,
  siteRequest,
} from "../adapters/client"

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.mocked(getToken).mockReturnValue("secret-test-token")
})
describe("site security boundaries", () => {
  it("allows only local Studio and existing editor return routes", () => {
    for (const path of [
      "/studio",
      "/studio/games",
      "/studio/create",
      "/manager/quizz",
      "/manager/quizz/quiz-123",
    ]) {
      expect(safeReturnTo(path)).toBe(path)
    }
    for (const path of [
      "//evil.test",
      "/\\evil.test",
      "https://evil.test",
      "/login",
      "/studio?token=secret",
      "/manager/config",
      "/studio#token",
      "/studio\r\nhttps://evil.test",
    ]) {
      expect(safeReturnTo(path)).toBe("/studio")
    }
  })
  it("retains only an editable-copy intent and a single safe prepare selection", () => {
    expect(safeReturnTo("/?view=product&game=great-guessoff&intent=edit")).toBe(
      "/?view=product&game=great-guessoff&intent=edit",
    )
    expect(safeReturnTo("/studio/prepare?quiz=quiz-123")).toBe(
      "/studio/prepare?quiz=quiz-123",
    )
    for (const value of [
      "/?view=product&game=great-guessoff&intent=pay",
      "/studio/prepare?quiz=a&quiz=b",
      "/studio/prepare?quiz=a&token=secret",
      "/studio/prepare?quiz=//evil.test",
      "/?view=product&game=great-guessoff&intent=edit&intent=edit",
    ]) {
      expect(safeReturnTo(value)).toBe("/studio")
    }
  })
  it("preserves only exact public catalogue product selections after sign-in", () => {
    expect(safeReturnTo("/?view=product&game=great-guessoff")).toBe(
      "/?view=product&game=great-guessoff",
    )
    expect(safeReturnTo("/?game=family-mixup&view=product")).toBe(
      "/?view=product&game=family-mixup",
    )
    for (const path of [
      "/?view=product&game=unknown",
      "/?view=product&game=family-files",
      "/?view=product&game=quiz",
      "/?view=demo&game=great-guessoff",
      "/?view=product&game=great-guessoff&token=secret",
      "/?view=product&game=great-guessoff#token",
      "/?view=product&view=product&game=great-guessoff",
      "/?view=product&game=great-guessoff&game=family-mixup",
      "//evil.test/?view=product&game=great-guessoff",
    ]) {
      expect(safeReturnTo(path)).toBe("/studio")
    }
  })
  it("recognises only validated selected-game edit intents", () => {
    expect(
      catalogueEditSelection("/?view=product&game=family-mixup&intent=edit")
        ?.id,
    ).toBe("family-mixup")
    for (const target of [
      "/?view=product&game=family-mixup",
      "/studio/create",
      "/?view=product&game=unknown&intent=edit",
      "//evil.test/?view=product&game=great-guessoff&intent=edit",
      "/?view=product&game=great-guessoff&intent=edit&token=x",
    ]) {
      expect(catalogueEditSelection(target)).toBeUndefined()
    }
  })
  it("installs the verified selected copy and accepts only a valid local editor identity", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ quizzId: "safe-quiz" })))
    vi.stubGlobal("fetch", fetch)
    await expect(installCatalogueCopy("family-mixup")).resolves.toBe(
      "/manager/quizz/safe-quiz",
    )
    expect(fetch.mock.calls[0][0]).toBe(
      "/api/extensions/catalogue/family-mixup/install",
    )
    await expect(installCatalogueCopy("unknown")).rejects.toThrow(
      "Invalid catalogue selection",
    )
    expect(fetch).toHaveBeenCalledTimes(1)
    fetch.mockResolvedValue(
      new Response(JSON.stringify({ quizzId: "//evil.test" })),
    )
    await expect(installCatalogueCopy("family-mixup")).rejects.toThrow(
      "Invalid installed game",
    )
    vi.unstubAllGlobals()
  })
  it("partitions every private resource by account", () => {
    expect(siteKey("alice", "games")).not.toEqual(siteKey("bob", "games"))
    expect(siteKey("alice")).toEqual(["tadazz-site", "alice"])
  })
  it("does not send a resumed catalogue installation under another account", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)

    try {
      await expect(installCatalogueCopy("family-mixup", "bob")).rejects.toThrow(
        "account-session-changed",
      )
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it("uses the existing bearer session only on same-origin API paths", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ quizz: [] })))
    vi.stubGlobal("fetch", fetch)
    await siteRequest("/api/quizz")
    const init = fetch.mock.calls[0][1] as RequestInit
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer secret-test-token",
    )
    expect(init.cache).toBe("no-store")
    expect(init.credentials).toBe("same-origin")
    await expect(siteRequest("https://evil.test/api/quizz")).rejects.toThrow(
      "Invalid API path",
    )
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
  it("retires local credentials on 401 and never reports failed writes as success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
        }),
      ),
    )
    await expect(
      siteRequest("/api/quizz", { method: "POST", body: "{}" }),
    ).rejects.toMatchObject({ status: 401 })
    expect(clearToken).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
  it("does not erase a new login when an older session request returns 401 late", async () => {
    let finish: (response: Response) => void = () => undefined
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
      ),
    )
    const oldRequest = siteRequest("/api/quizz")
    vi.mocked(getToken).mockReturnValue("new-account-session")
    finish(
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    )
    await expect(oldRequest).rejects.toMatchObject({ status: 401 })
    expect(clearToken).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
