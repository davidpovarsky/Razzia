import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { activityMetadataSchemas } from "@razzia/common/validators/activity"
import {
  ACTIVITY_PREFERENCE_KEY,
  activityPageKey,
  activityPageIdentity,
  activityPageMetadata,
  createBrowserActivity,
} from "./browser-telemetry"

function fixture(preference: string | null = null) {
  const storage = { getItem: vi.fn(() => preference), setItem: vi.fn() }
  const fetcher = vi.fn<typeof fetch>(async (_path, options) =>
    options?.method === "POST"
      ? new Response(null, { status: 202 })
      : Response.json({
          enabled: true,
          consentRequired: true,
          allowedCampaigns: ["public_launch"],
        }),
  )
  const uuid = vi.fn(() => "11111111-1111-4111-8111-111111111111")
  const token = vi.fn((): string | null => null)
  const managed = vi.fn(() => false)
  const client = createBrowserActivity({
    storage,
    fetch: fetcher,
    uuid,
    token,
    managed,
    now: () => Date.parse("2026-12-04T00:00:00.000Z"),
  })

  return { client, storage, fetcher, uuid, token, managed }
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("consent boundary", () => {
  it("creates no ID, event, write or telemetry request before an explicit grant", async () => {
    const f = fixture()
    expect(f.client.observe("page.viewed", { pageKey: "landing" })).toBe(false)
    await f.client.initialize()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(f.uuid).not.toHaveBeenCalled()
    expect(f.storage.setItem).not.toHaveBeenCalled()
    expect(f.fetcher).toHaveBeenCalledTimes(1)
    expect(f.fetcher.mock.calls[0][1]?.method).toBeUndefined()
    f.client.discard()
  })
  it("does not replay pre-consent activity and sends only strict browser fields", async () => {
    const f = fixture()
    await f.client.initialize()
    f.client.observe("page.viewed", { pageKey: "landing" })
    await f.client.choose("granted")
    f.client.observe("editor.previewed", { pageKey: "gallery" })
    await f.client.flush()
    const body = JSON.parse(String(f.fetcher.mock.calls.at(-1)?.[1]?.body))
    expect(body).toEqual({
      schemaVersion: 1,
      consent: "granted",
      events: [
        {
          eventId: "11111111-1111-4111-8111-111111111111",
          name: "editor.previewed",
          occurredAt: "2026-12-04T00:00:00.000Z",
          metadata: { pageKey: "gallery" },
        },
      ],
    })
    expect(f.storage.setItem).toHaveBeenCalledWith(
      ACTIVITY_PREFERENCE_KEY,
      "granted",
    )
    f.client.discard()
  })
  it("deletes the server cookie and clears the entire queue when consent is revoked", async () => {
    const f = fixture("granted")
    await f.client.initialize()
    f.client.observe("page.viewed", { pageKey: "studio" })
    await f.client.choose("denied")
    await vi.advanceTimersByTimeAsync(10_000)
    expect(
      f.fetcher.mock.calls.filter(([, options]) => options?.method === "POST"),
    ).toHaveLength(0)
    expect(
      f.fetcher.mock.calls.some(([, options]) => options?.method === "DELETE"),
    ).toBe(true)
    expect(f.client.observe("error.client", { reasonCode: "unknown" })).toBe(
      false,
    )
    f.client.discard()
  })
  it("honours saved denial, disabled collection and cross-tab denial", async () => {
    const denied = fixture("denied")
    await denied.client.initialize()
    expect(denied.client.observe("page.viewed")).toBe(false)
    const disabled = fixture("granted")
    disabled.fetcher.mockResolvedValue(
      Response.json({ enabled: false, consentRequired: true }),
    )
    await disabled.client.initialize()
    expect(disabled.client.observe("page.viewed")).toBe(false)
    const granted = fixture("granted")
    await granted.client.initialize()
    await granted.client.choose("denied", false)
    expect(granted.storage.setItem).not.toHaveBeenCalled()
    expect(granted.client.observe("page.viewed")).toBe(false)
  })
  it("never attributes a queued observation to an account that signed in later", async () => {
    const f = fixture("granted")
    await f.client.initialize()
    f.client.observe("page.viewed", { pageKey: "landing" })
    f.token.mockReturnValue("new-account-token")
    await f.client.flush()
    expect(
      f.fetcher.mock.calls.filter(([, options]) => options?.method === "POST"),
    ).toHaveLength(0)
    f.client.discard()
  })
  it("bounds events and retries using the same idempotency identifier", async () => {
    const f = fixture("granted")
    await f.client.initialize()
    f.fetcher.mockResolvedValue(new Response(null, { status: 503 }))
    for (let index = 0; index < 110; index++) {
      f.client.observe("page.viewed", { pageKey: "landing" })
    }
    expect(f.uuid).toHaveBeenCalledTimes(100)
    await f.client.flush()
    await f.client.flush()
    await f.client.flush()
    const posts = f.fetcher.mock.calls.filter(
      ([, options]) => options?.method === "POST",
    )
    expect(posts).toHaveLength(3)
    expect(JSON.parse(String(posts[0][1]?.body)).events).toHaveLength(25)
    expect(posts[0][1]?.body).toBe(posts[1][1]?.body)
    f.client.discard()
  })
})

describe("data minimization", () => {
  it("accepts only the declared owned/demo preview classification", () => {
    const schema = activityMetadataSchemas["editor.previewed"]
    expect(
      schema.safeParse({ previewKind: "demo", pageKey: "gallery" }).success,
    ).toBe(true)
    expect(
      schema.safeParse({ previewKind: "owned", pageKey: "editor" }).success,
    ).toBe(true)
    expect(schema.safeParse({ previewKind: "live" }).success).toBe(false)
  })
  it("uses the isolated managed-client cookie instead of a residual owner bearer", async () => {
    const f = fixture("granted")
    f.token.mockReturnValue("residual-owner-token")
    f.managed.mockReturnValue(true)
    await f.client.initialize()
    f.client.observe("page.viewed", { pageKey: "client_games" })
    await f.client.flush()
    const headers = f.fetcher.mock.calls.at(-1)?.[1]?.headers as Headers
    expect(headers.has("Authorization")).toBe(false)
    expect(headers.get("X-Tadazz-Session")).toBe("managed-client")
    f.client.discard()
  })
  it("maps routes to coarse keys without invitation codes or document IDs", () => {
    expect(activityPageKey("/manager/quizz/private-quiz-id")).toBe("editor")
    expect(activityPageKey("/client/private-access-code")).toBe("client_games")
    expect(activityPageKey("/party/manager/private-room-id")).toBe("game")
    expect(activityPageKey("/studio/activity")).toBe("studio")
  })
  it("distinguishes marketing views and signup without forwarding catalogue IDs or queries", () => {
    expect(activityPageKey("/", "?view=pricing")).toBe("pricing")
    expect(activityPageKey("/", "?view=product&game=family-quiz")).toBe(
      "game_details",
    )
    expect(activityPageKey("/site", "?view=preview&game=family-quiz")).toBe(
      "design_preview",
    )
    expect(activityPageKey("/", "?view=demo")).toBe("design_preview")
    expect(activityPageKey("/", "?view=store")).toBe("gallery")
    expect(activityPageKey("/signup", "?returnTo=/studio/create")).toBe(
      "signup",
    )
    expect(activityPageKey("/verify")).toBe("signup_verify")
    expect(activityPageKey("/site/login")).toBe("login")
    expect(activityPageKey("/manager/checkout")).toBe("checkout")
    expect(activityPageIdentity("/", "?view=pricing")).not.toBe(
      activityPageIdentity("/", "?view=product"),
    )
    expect(activityPageIdentity("/", "?view=product&game=one")).not.toBe(
      activityPageIdentity("/", "?view=product&game=two"),
    )
    expect(
      activityPageIdentity("/", "?view=product&game=one&token=private"),
    ).toBe(activityPageIdentity("/", "?view=product&game=one"))
    expect(
      activityPageMetadata(
        "game_details",
        "",
        "?view=product&game=private-game&returnTo=private",
        [],
      ),
    ).toEqual({ pageKey: "game_details" })
  })
  it("captures explicit create/registration-exit only after consent", async () => {
    const f = fixture()
    await f.client.initialize()
    expect(
      f.client.observe("editor.create.requested", { pageKey: "pricing" }),
    ).toBe(false)
    await f.client.choose("granted")
    expect(
      f.client.observe("editor.create.requested", { pageKey: "pricing" }),
    ).toBe(true)
    expect(
      f.client.observe("auth.signup.abandoned", {
        step: "register",
        definition: "explicit_exit_before_verification",
      }),
    ).toBe(true)
    await f.client.flush()
    const body = JSON.parse(String(f.fetcher.mock.calls.at(-1)?.[1]?.body))
    expect(body.events.map((e: { name: string }) => e.name)).toEqual([
      "editor.create.requested",
      "auth.signup.abandoned",
    ])
    f.client.discard()
  })
  it("strips referrer path/query and allows only vetted campaign tokens", () => {
    expect(
      activityPageMetadata(
        "landing",
        "https://example.test/private?token=secret",
        "?utm_source=public_launch&utm_campaign=person@example.test&utm_medium=unapproved",
        ["public_launch"],
      ),
    ).toEqual({
      pageKey: "landing",
      referrerOrigin: "https://example.test",
      utmSource: "public_launch",
    })
    expect(
      activityPageMetadata(
        "landing",
        "https://user:password@example.test/secret",
        "",
        [],
      ),
    ).toEqual({ pageKey: "landing" })
  })
})
