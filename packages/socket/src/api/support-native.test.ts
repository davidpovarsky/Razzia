import { afterEach, describe, expect, it, vi } from "vitest"
import { Buffer } from "node:buffer"
import { createHmac } from "node:crypto"
import {
  fixture,
  http,
  createOwnedQuiz,
} from "@razzia/socket/test/tql-commercial-runtime"
import { requireBilling } from "@razzia/socket/services/billing"
import { mintToken } from "@razzia/socket/services/auth"
import { SESSION_ROLES } from "@razzia/common/constants"
import { readNativeEvents } from "@razzia/extensions/core"
const key = "synthetic-native-site-key-012345678901234567890"
const base = "http://127.0.0.1:29999"
const route = "/support/native/v1/"
const frame = (event: string, data: unknown) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const reply = {
  ok: true,
  handoff: false,
  answer: {
    text: "Use the game title control.",
    generated: true,
    uncertain: true,
    verificationRequired: true,
    citations: [{ id: "editor-title", title: "Game title" }],
    navigationTargetIds: ["editor.title"],
    openUi: 'root = SupportCard("Title", [Navigate("editor.title")])',
  },
}
afterEach(() => vi.restoreAllMocks())

function requestAddress(value: Parameters<typeof globalThis.fetch>[0]) {
  if (typeof value === "string") {
    return value
  }

  return value instanceof URL ? value.href : value.url
}

function requestText(body: RequestInit["body"]) {
  if (typeof body === "string") {
    return body
  }

  if (Buffer.isBuffer(body)) {
    return body.toString("utf8")
  }

  throw new TypeError("Expected a serialized support request body")
}

function setup() {
  vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")
  vi.stubEnv("TADAZZ_SUPPORT_NATIVE_ENABLED", "true")
  vi.stubEnv("TADAZZ_SUPPORT_SITE_KEY", key)
  vi.stubEnv("TADAZZ_SUPPORT_SERVICE_URL", base)
  vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "true")
  vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS", "editor.title")
}
describe("mounted native conversation API", () => {
  it("requires the feature, manager, owned saved game and existing paid entitlement before any bridge call", async () => {
    setup()
    const own = await fixture(20),
      other = await fixture(20)
    const body = {
      gameId: own.quiz,
      text: "game title",
      eventId: crypto.randomUUID(),
    }
    vi.stubEnv("TADAZZ_SUPPORT_NATIVE_ENABLED", "false")
    expect((await http(`${route}turn`, own.token, body)).status).toBe(404)
    vi.stubEnv("TADAZZ_SUPPORT_NATIVE_ENABLED", "true")
    const player = await mintToken(crypto.randomUUID(), SESSION_ROLES.PLAYER)
    expect((await http(`${route}turn`, player.token, body)).status).toBe(401)
    expect((await http(`${route}turn`, other.token, body)).status).toBe(404)
    const unpaid = await createOwnedQuiz(
      own.tenant,
      "Synthetic unpaid native game",
    )
    expect(
      (await http(`${route}turn`, own.token, { ...body, gameId: unpaid }))
        .status,
    ).toBe(403)
    expect(
      (
        await http(`${route}turn`, own.token, {
          ...body,
          accountId: other.tenant,
        })
      ).status,
    ).toBe(400)
  }, 30000)
  it("signs server-owned context, streams validated output and resolves only admitted targets", async () => {
    setup()
    const own = await fixture(20)
    const real = globalThis.fetch
    const calls: Array<Record<string, unknown>> = []
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const address = requestAddress(url)

      if (!address.startsWith(`${base}/`)) {
        return real(url, init)
      }

      const raw = requestText(init?.body),
        body = JSON.parse(raw) as Record<string, unknown>
      const headers = new Headers(init?.headers),
        path = new URL(address).pathname
      const expected = createHmac("sha256", key)
        .update(
          `tadazz-support-v1\nsite\nPOST\n${path}\n${headers.get("x-tas-time")}\n${headers.get("x-tas-nonce")}\n${raw}`,
        )
        .digest("hex")
      expect(headers.get("x-tas-signature")).toBe(expected)
      calls.push(body)

      return new Response(
        frame("progress", { kind: "compose" }) + frame("answer", reply),
        { headers: { "content-type": "text/event-stream" } },
      )
    })
    const res = await http(`${route}turn`, own.token, {
      gameId: own.quiz,
      text: "How do I change the title?",
      eventId: crypto.randomUUID(),
      locale: "he",
    })
    expect(res.status).toBe(200)
    const events = []
    for await (const event of readNativeEvents(res)) {
      events.push(event)
    }
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      accountId: own.tenant,
      gameId: own.quiz,
      lang: "he",
    })
    expect(calls[0].navigationTargetIds).toContain("editor.title")
    const last = events.at(-1)
    expect(last?.event).toBe("answer")

    if (last?.event !== "answer") {
      throw Error("Missing answer")
    }

    expect(last.data.answer?.text).toBe(reply.answer.text)
    expect(last.data.navigation).toEqual([
      expect.objectContaining({
        targetId: "editor.title",
        href: `/manager/quizz/${own.quiz}#tdz=editor.title`,
      }),
    ])
  }, 30000)
  it("withholds an otherwise valid generated answer after entitlement changes during the pending request", async () => {
    setup()
    const own = await fixture(20),
      real = globalThis.fetch
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const address = requestAddress(url)

      if (!address.startsWith(`${base}/`)) {
        return real(url, init)
      }

      requireBilling()
        .database.sql.prepare(
          "UPDATE billing_grants SET expires_at=? WHERE id=?",
        )
        .run(Date.now() - 1, own.grantId)

      return new Response(frame("answer", reply), {
        headers: { "content-type": "text/event-stream" },
      })
    })
    const response = await http(`${route}turn`, own.token, {
      gameId: own.quiz,
      text: "game title",
      eventId: crypto.randomUUID(),
    })
    const text = await response.text()
    expect(text).toContain('"ok":false')
    expect(text).not.toContain(reply.answer.text)
    expect(text).not.toContain("SupportCard")
  }, 30000)
})
