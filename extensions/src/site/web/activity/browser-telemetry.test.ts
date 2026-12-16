import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  activityMetadataSchemas,
  browserActivityBatchSchema,
} from "@razzia/common/validators/activity"
import {
  ACTIVITY_PREFERENCE_KEY,
  activityPageKey,
  activityPageIdentity,
  activityPageMetadata,
  createBrowserActivity,
} from "./browser-telemetry"

function collectorBodyText(body: unknown): string {
  if (typeof body !== "string") {
    throw new TypeError("Collector request body must be a JSON string")
  }

  return body
}

function parseCollectorBatch(body: unknown) {
  const value: unknown = JSON.parse(collectorBodyText(body))

  return browserActivityBatchSchema.parse(value)
}

function fixture(preference: string | null = null) {
  const storage = { getItem: vi.fn(() => preference), setItem: vi.fn() }
  const fetcher = vi.fn<typeof fetch>(
    (_path, options) =>
      new Promise<Response>((resolve) => {
        resolve(
          options?.method === "POST"
            ? new Response(null, { status: 202 })
            : Response.json({
                enabled: true,
                consentRequired: true,
                allowedCampaigns: ["public_launch"],
              }),
        )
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
function holdCollectorPosts(f: ReturnType<typeof fixture>) {
  const posts: Array<{
    signal: AbortSignal
    body: string
    keepalive: boolean | undefined
    headers: Headers
  }> = []
  f.fetcher.mockImplementation((_path, options) => {
    if (options?.method !== "POST") {
      return Promise.resolve(new Response(null, { status: 204 }))
    }

    const { signal } = options

    if (!signal) {
      throw new Error("Collector request must remain abortable")
    }

    return new Promise<Response>((_resolve, reject) => {
      posts.push({
        signal,
        body: collectorBodyText(options.body),
        keepalive: options.keepalive,
        headers: new Headers(options.headers),
      })
      signal.addEventListener("abort", () => reject(new Error("aborted")), {
        once: true,
      })
    })
  })

  return posts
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
  it("fails closed when the browser throws before returning a configuration promise", async () => {
    const f = fixture("granted")
    f.fetcher.mockImplementation(() => {
      throw new TypeError("Document is navigating")
    })
    const initialized = f.client.initialize()
    expect(f.client.initialize()).toBe(initialized)
    await initialized
    expect(f.client.snapshot()).toMatchObject({
      configured: true,
      enabled: false,
    })
    expect(f.client.observe("page.viewed")).toBe(false)
    await f.client.flush()
    expect(f.fetcher).toHaveBeenCalledTimes(1)
    expect(f.uuid).not.toHaveBeenCalled()
    expect(f.storage.setItem).not.toHaveBeenCalled()
    f.client.discard()
  })
  it("fails closed when configuration fetch rejects", async () => {
    const f = fixture("granted")
    f.fetcher.mockRejectedValue(new TypeError("Configuration unavailable"))
    await f.client.initialize()
    expect(f.client.snapshot()).toMatchObject({
      configured: true,
      enabled: false,
    })
    expect(f.client.observe("page.viewed")).toBe(false)
    await f.client.flush()
    expect(f.fetcher).toHaveBeenCalledTimes(1)
    expect(f.uuid).not.toHaveBeenCalled()
    f.client.discard()
  })
  it("stays disabled when navigation interrupts the configuration response", async () => {
    const f = fixture("granted")
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new DOMException("Document unloaded", "AbortError"))
      },
    })
    f.fetcher.mockResolvedValueOnce(new Response(body))
    await f.client.initialize()
    expect(f.client.snapshot()).toMatchObject({
      configured: true,
      enabled: false,
    })
    expect(f.client.observe("page.viewed")).toBe(false)
    expect(f.fetcher).toHaveBeenCalledTimes(1)
    expect(f.uuid).not.toHaveBeenCalled()
    f.client.discard()
  })
  it("does not replay pre-consent activity and sends only strict browser fields", async () => {
    const f = fixture()
    await f.client.initialize()
    f.client.observe("page.viewed", { pageKey: "landing" })
    await f.client.choose("granted")
    f.client.observe("editor.previewed", { pageKey: "gallery" })
    await f.client.flush()
    const body = parseCollectorBatch(f.fetcher.mock.calls.at(-1)?.[1]?.body)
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
    for (let index = 0; index < 110; index += 1) {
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
    expect(parseCollectorBatch(posts[0][1]?.body).events).toHaveLength(25)
    expect(posts[0][1]?.body).toBe(posts[1][1]?.body)
    f.client.discard()
  })
  it("starts navigation observations before an older POST finishes and revokes every in-flight request", async () => {
    const f = fixture("granted")
    await f.client.initialize()
    f.token.mockReturnValue("synthetic-owned-session")
    const posts = holdCollectorPosts(f)
    f.client.observe("page.viewed", { pageKey: "pricing" })
    const first = f.client.flush()
    expect(posts).toHaveLength(1)
    f.client.observe("editor.create.requested", { pageKey: "pricing" })
    f.client.observe("auth.signup.abandoned", {
      step: "register",
      definition: "explicit_exit_before_verification",
    })
    const ordinary = f.client.flush()
    expect(posts).toHaveLength(1)
    const navigation = f.client.flushBeforeNavigation()
    // The old document can leave immediately; do not resolve the first POST.
    expect(posts).toHaveLength(2)
    expect(
      parseCollectorBatch(posts[1].body).events.map(
        (event: { name: string }) => event.name,
      ),
    ).toEqual(["editor.create.requested", "auth.signup.abandoned"])
    expect(posts.every(({ keepalive }) => keepalive)).toBe(true)
    expect(
      posts.every(
        ({ headers }) =>
          headers.get("Authorization") === "Bearer synthetic-owned-session",
      ),
    ).toBe(true)
    expect(posts.every(({ signal }) => !signal.aborted)).toBe(true)
    const revoked = f.client.choose("denied")
    expect(posts.every(({ signal }) => signal.aborted)).toBe(true)
    await Promise.all([first, ordinary, navigation, revoked])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(posts).toHaveLength(2)
    expect(
      f.fetcher.mock.calls.filter(
        ([, options]) => options?.method === "DELETE",
      ),
    ).toHaveLength(1)
    expect(
      f.client.observe("editor.create.requested", { pageKey: "pricing" }),
    ).toBe(false)
    f.client.discard()
  })

  it("bounds concurrent navigation bodies together and discards the unsent remainder on revocation", async () => {
    const f = fixture("granted")
    const campaign = "a".repeat(64)
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        enabled: true,
        consentRequired: true,
        allowedCampaigns: [campaign],
      }),
    )
    await f.client.initialize()
    const metadata = activityPageMetadata("pricing", {
      referrer: `https://${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(40)}.invalid`,
      search: `?utm_source=${campaign}&utm_medium=${campaign}&utm_campaign=${campaign}`,
      allowedCampaigns: f.client.campaigns(),
    })
    expect(
      activityMetadataSchemas["page.viewed"].safeParse(metadata).success,
    ).toBe(true)
    const posts = holdCollectorPosts(f)

    for (let index = 0; index < 25; index += 1) {
      expect(f.client.observe("page.viewed", metadata)).toBe(true)
    }

    const first = f.client.flush()

    for (let index = 0; index < 100; index += 1) {
      expect(f.client.observe("page.viewed", metadata)).toBe(true)
    }

    const navigation = f.client.flushBeforeNavigation()
    const bytes = posts.map(
      ({ body }) => new TextEncoder().encode(body).byteLength,
    )
    const total = bytes.reduce((sum, value) => sum + value, 0)
    expect(posts.length).toBeGreaterThan(1)
    expect(posts.length).toBeLessThan(5)
    expect(total).toBeLessThanOrEqual(64 * 1024)
    expect(total + bytes[0]).toBeGreaterThan(64 * 1024)
    expect(
      posts.every(({ body }) => parseCollectorBatch(body).events.length === 25),
    ).toBe(true)
    const countBeforeRetry = posts.length
    await f.client.flushBeforeNavigation()
    expect(posts).toHaveLength(countBeforeRetry)
    const revoked = f.client.choose("denied")
    expect(posts.every(({ signal }) => signal.aborted)).toBe(true)
    await Promise.all([first, navigation, revoked])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(posts).toHaveLength(countBeforeRetry)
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
      activityPageMetadata("game_details", {
        referrer: "",
        search: "?view=product&game=private-game&returnTo=private",
        allowedCampaigns: [],
      }),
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
    const body = parseCollectorBatch(f.fetcher.mock.calls.at(-1)?.[1]?.body)
    expect(body.events.map((e: { name: string }) => e.name)).toEqual([
      "editor.create.requested",
      "auth.signup.abandoned",
    ])
    f.client.discard()
  })
  it("strips referrer path/query and allows only vetted campaign tokens", () => {
    expect(
      activityPageMetadata("landing", {
        referrer: "https://example.test/private?token=secret",
        search:
          "?utm_source=public_launch&utm_campaign=person@example.test&utm_medium=unapproved",
        allowedCampaigns: ["public_launch"],
      }),
    ).toEqual({
      pageKey: "landing",
      referrerOrigin: "https://example.test",
      utmSource: "public_launch",
    })
    expect(
      activityPageMetadata("landing", {
        referrer: "https://user:password@example.test/secret",
        search: "",
        allowedCampaigns: [],
      }),
    ).toEqual({ pageKey: "landing" })
  })
})
