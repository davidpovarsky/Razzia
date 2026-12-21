import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import { tadaShowV1Schema } from "../../core/show-authoring-schema"
import { publishedPackagePreviewFixture } from "../../core/show-library/published-package-preview.fixture"
import { createPublicPreviewProvider } from "../components/game-preview/public-provider"
import { loadApplicationPreviewRuntime } from "../components/game-preview/application-runtime"
import type { GamePreviewSession } from "../components/game-preview/contracts"

vi.mock("../components/game-preview/application-runtime", () => ({
  loadApplicationPreviewRuntime: vi.fn(),
}))

const sessions: GamePreviewSession[] = []

beforeEach(() => {
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }))
  vi.stubGlobal("location", { origin: "https://tadazz.example" })
})

afterEach(async () => {
  for (const session of sessions.splice(0)) {
    await session.dispose()
  }

  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function nativeContractFixture() {
  const frames: ApplicationPreviewFrame[] = []
  const mount = vi.fn(() => ({
    update: (frame: ApplicationPreviewFrame) => {
      frames.push(frame)

      return Promise.resolve()
    },
    mediaElement: () => null,
    dispose: () => undefined,
  }))
  vi.mocked(loadApplicationPreviewRuntime).mockResolvedValue({
    mount,
    dispose: () => undefined,
  })

  return { mount, frames }
}

function respondWith(value: unknown) {
  const request = vi.fn<typeof fetch>().mockImplementation(
    () =>
      new Promise((resolve) => {
        resolve(
          new Response(JSON.stringify(value), {
            headers: { "Content-Type": "application/json" },
          }),
        )
      }),
  )
  vi.stubGlobal("fetch", request)

  return request
}

describe("published SDK context through the public provider", () => {
  it.each(["number-quest", "time-travellers"] as const)(
    "mounts %s through the real session with its exact publication context",
    async (catalogueId) => {
      const input = publishedPackagePreviewFixture(catalogueId)
      const request = respondWith(input)
      const { mount, frames } = nativeContractFixture()
      const { signal } = new AbortController()
      const result = await createPublicPreviewProvider().open(
        { kind: "published-demo", catalogueId },
        signal,
      )

      expect(result.status).toBe("ready")

      if (result.status !== "ready") {
        throw new Error("Expected the published package session")
      }

      sessions.push(result.session)
      expect(mount).not.toHaveBeenCalled()
      expect(request).toHaveBeenCalledOnce()
      expect(request.mock.calls[0][0]).toBe(
        `/api/extensions/preview/public/${catalogueId}`,
      )
      expect(request.mock.calls[0][1]).toMatchObject({
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      })
      expect(loadApplicationPreviewRuntime).toHaveBeenCalledWith(signal, true)
      await result.session.mount({} as HTMLElement, { muted: true })
      expect(frames.at(-1)).toMatchObject({
        show: input.show,
        packageContext: input.packageContext,
        role: "spectator",
        audioContext: "gallery-preview",
      })
      expect(result.session.source).toEqual(input.source)
      await expect(result.session.setRole!("manager", signal)).rejects.toThrow(
        "Preview role unavailable",
      )
    },
  )

  it.each(["same-origin", "missing-parent"] as const)(
    "rejects %s before loading or mounting a publication",
    async (isolation) => {
      respondWith(
        publishedPackagePreviewFixture(
          "number-quest",
          isolation === "same-origin"
            ? "https://tadazz.example"
            : "https://published-sdk.example",
        ),
      )

      if (isolation === "missing-parent") {
        vi.stubGlobal("location", undefined)
      }

      const { mount } = nativeContractFixture()
      const result = await createPublicPreviewProvider().open(
        { kind: "published-demo", catalogueId: "number-quest" },
        new AbortController().signal,
      )

      expect(result).toEqual({
        status: "unavailable",
        reason: "source-unavailable",
      })
      expect(loadApplicationPreviewRuntime).not.toHaveBeenCalled()
      expect(mount).not.toHaveBeenCalled()
    },
  )

  it("rejects a valid receipt returned for a different catalogue selection", async () => {
    respondWith(publishedPackagePreviewFixture("number-quest"))
    nativeContractFixture()
    const result = await createPublicPreviewProvider().open(
      { kind: "published-demo", catalogueId: "time-travellers" },
      new AbortController().signal,
    )

    expect(result).toEqual({
      status: "unavailable",
      reason: "source-unavailable",
    })
    expect(loadApplicationPreviewRuntime).not.toHaveBeenCalled()
  })

  it("retains the original context-free public path and native session", async () => {
    const show = tadaShowV1Schema.parse(getPublicDemo("number-quest")!.show)
    respondWith({
      source: {
        kind: "published-demo",
        catalogueId: "number-quest",
        immutableRevision: "a".repeat(64),
      },
      show,
      assets: [],
    })
    const { frames } = nativeContractFixture()
    const result = await createPublicPreviewProvider().open(
      { kind: "published-demo", catalogueId: "number-quest" },
      new AbortController().signal,
    )

    expect(result.status).toBe("ready")

    if (result.status !== "ready") {
      throw new Error("Expected the existing public native session")
    }

    sessions.push(result.session)
    await result.session.mount({} as HTMLElement, { muted: true })
    expect(frames.at(-1)?.show).toEqual(show)
    expect(frames.at(-1)?.packageContext).toBeUndefined()
  })

  it("refuses a context downgrade on revalidation even with the same source revision", async () => {
    const input = publishedPackagePreviewFixture()
    const request = respondWith(input)
    const { frames } = nativeContractFixture()
    const result = await createPublicPreviewProvider().open(
      { kind: "published-demo", catalogueId: "number-quest" },
      new AbortController().signal,
    )

    expect(result.status).toBe("ready")

    if (result.status !== "ready") {
      throw new Error("Expected the published package session")
    }

    sessions.push(result.session)
    await result.session.mount({} as HTMLElement, { muted: true })
    const count = frames.length
    request.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          source: input.source,
          show: getPublicDemo("number-quest")!.show,
          assets: [],
        }),
      ),
    )
    await expect(result.session.play()).rejects.toThrow(
      "Public example changed",
    )
    expect(frames).toHaveLength(count)
    expect(result.session.snapshot().clock.paused).toBe(true)
    expect(
      request.mock.calls.every(([, init]) => init?.credentials === "omit"),
    ).toBe(true)
  })
})
