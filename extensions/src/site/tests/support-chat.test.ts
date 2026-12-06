import { describe, expect, it } from "vitest"
import {
  allowSupportChat,
  crispChatUrl,
} from "../web/shared/support-chat-policy"

describe("Tadazz support chat policy", () => {
  it.each([
    "/",
    "/site",
    "/studio",
    "/site/studio",
    "/studio/dashboard",
    "/studio/games",
    "/studio/themes",
    "/studio/explore",
    "/studio/events",
    "/studio/clients",
    "/studio/account",
    "/studio/create",
    "/studio/prepare",
    "/studio/legacy",
    "/manager/quizz",
    "/manager/quizz/abc",
    "/party/manager/abc",
  ])("allows intended customer surface %s", (pathname) => {
    expect(allowSupportChat({ pathname })).toBe(true)
  })
  it.each([
    "/game",
    "/game/abc",
    "/party/abc",
    "/display/abc",
    "/display/abc/",
    "/party/manager",
    "/party/manager/abc/player",
    "/manager/checkout",
    "/manager/config",
    "/oauth",
    "/login",
    "/client",
    "/studio/unknown",
    "/studio/package-preview/abc",
    "/api",
    "/mcp",
    "/manager/quizz/abc/preview",
  ])("excludes private, payment and game surfaces %s", (pathname) => {
    expect(allowSupportChat({ pathname })).toBe(false)
  })
  it.each([
    "?pin=123",
    "?client=1",
    "?preview=1",
    "?embed=1",
    "?token=secret",
    "?returnTo=%2Fgame",
    "?view=demo",
    "?view=privacy",
    "?view=unknown",
  ])("excludes sensitive or game query %s", (search) => {
    expect(allowSupportChat({ pathname: "/", search })).toBe(false)
  })
  it.each(["?view=pricing", "?view=product&game=demo", "?view=support"])(
    "allows public page %s",
    (search) => {
      expect(allowSupportChat({ pathname: "/", search })).toBe(true)
    },
  )
  it("excludes embedded, managed and fullscreen contexts independently", () => {
    for (const flags of [
      { embedded: true },
      { managedClient: true },
      { fullscreen: true },
    ]) {
      expect(
        allowSupportChat({ pathname: "/party/manager/abc", ...flags }),
      ).toBe(false)
    }
  })
  it.each([
    undefined,
    "",
    "test",
    "https://example.com",
    "12345678-1234-1234-1234-123456789abz",
  ])("rejects missing or malformed ID %s", (id) => {
    expect(crispChatUrl(id)).toBeNull()
  })
  it("constructs a fixed provider URL containing only the public workspace ID and language", () => {
    const url = new URL(
      crispChatUrl("12345678-1234-1234-1234-123456789abc", "he-IL")!,
    )
    expect(url.origin).toBe("https://go.crisp.chat")
    expect(url.pathname).toBe("/chat/embed/")
    expect([...url.searchParams.entries()]).toEqual([
      ["website_id", "12345678-1234-1234-1234-123456789abc"],
      ["locale", "he"],
    ])
  })
})
