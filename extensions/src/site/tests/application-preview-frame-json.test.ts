import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { applicationThemePreviewContextSchema } from "../../core/show-library/application-package-preview"
import { normalizeApplicationPreviewDraft } from "../../core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../core/show-library/application-preview-resolve"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import { authoredFixture } from "../../core/show-library/preview-fixtures"
import { assertBoundedJson } from "../../core/show-library/primitives"
import { createApplicationPreviewSession } from "../components/game-preview/application-session"
import type { GamePreviewSession } from "../components/game-preview/contracts"

const sessions: GamePreviewSession[] = []
beforeEach(() => {
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }))
})
afterEach(async () => {
  for (const session of sessions.splice(0)) {
    await session.dispose()
  }

  vi.unstubAllGlobals()
})

function fixture(
  getPackageContext?: () => ApplicationPreviewFrame["packageContext"],
) {
  const draft = normalizeApplicationPreviewDraft(
    {
      source: {
        kind: "account-owned",
        quizId: "frame-json-fixture",
        immutableRevision: "a".repeat(64),
      },
      show: authoredFixture(4, 2),
      assets: [],
    },
    { locale: "en", reducedMotion: false, role: "spectator" },
  )
  const frames: ApplicationPreviewFrame[] = []
  const session = createApplicationPreviewSession({
    source: draft.source,
    show: draft.show,
    fullPlayback: true,
    plan: resolveApplicationPreviewPlan(draft),
    preferences: { locale: "en", reducedMotion: false },
    revalidate: () => Promise.resolve(),
    authorizeMedia: () => Promise.resolve([]),
    ...(getPackageContext ? { getPackageContext } : {}),
    runtime: {
      mount: () => ({
        update: (frame) => {
          // Match the renderer boundary on the actual session object. A JSON
          // round trip would silently discard the defect this test must catch.
          assertBoundedJson(frame)
          frames.push(frame)

          return Promise.resolve()
        },
        mediaElement: () => null,
        dispose: () => undefined,
      }),
      dispose: () => undefined,
    },
  })
  sessions.push(session)

  return { session, frames }
}

function packageContext(revision: number) {
  return applicationThemePreviewContextSchema.parse({
    uploadId: "frame-json-package",
    revision,
    sourceDigest: "b".repeat(64),
    buildDigest: "c".repeat(64),
    definitions: [],
    runtimeUrls: {},
    assets: [],
  })
}

describe("stored preview frame JSON boundary", () => {
  it("omits an undefined context from a stored native frame", async () => {
    const getPackageContext = vi.fn(() => undefined)
    const { session, frames } = fixture(getPackageContext)
    await session.mount({} as HTMLElement, { muted: true })

    expect(getPackageContext).toHaveBeenCalledTimes(1)
    expect(frames).toHaveLength(1)
    expect(Object.getOwnPropertyDescriptor(frames[0], "packageContext")).toBe(
      undefined,
    )
  })

  it("reads the current context once per frame and preserves its replacement and removal", async () => {
    const first = packageContext(1)
    const replacement = packageContext(2)
    let current: ApplicationPreviewFrame["packageContext"] = first
    const getPackageContext = vi.fn(() => current)
    const { session, frames } = fixture(getPackageContext)
    await session.mount({} as HTMLElement, { muted: true })

    expect(getPackageContext).toHaveBeenCalledTimes(1)
    expect(frames).toHaveLength(1)
    expect(frames[0].packageContext).toBe(first)

    current = replacement
    await session.pause()

    expect(getPackageContext).toHaveBeenCalledTimes(2)
    expect(frames).toHaveLength(2)
    expect(frames[1].packageContext).toBe(replacement)
    expect(frames[0].packageContext).toBe(first)

    current = undefined
    await session.pause()

    expect(getPackageContext).toHaveBeenCalledTimes(3)
    expect(frames).toHaveLength(3)
    expect(Object.getOwnPropertyDescriptor(frames[2], "packageContext")).toBe(
      undefined,
    )
    expect(frames[1].packageContext).toBe(replacement)
  })

  it("keeps native frames JSON-valid when no context getter is provided", async () => {
    const { session, frames } = fixture()
    await session.mount({} as HTMLElement, { muted: true })

    expect(frames).toHaveLength(1)
    expect(Object.getOwnPropertyDescriptor(frames[0], "packageContext")).toBe(
      undefined,
    )
  })
})
