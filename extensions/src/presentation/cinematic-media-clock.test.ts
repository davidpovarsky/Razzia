import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  CinematicLayerStack,
  type CinematicLayerStackProps,
} from "./cinematic-layer-stack"

interface VideoProps {
  "data-testid"?: string
  onLoadedMetadata?: (event: React.SyntheticEvent<HTMLVideoElement>) => void
}
const captured = vi.hoisted(() => ({
  video: undefined as VideoProps | undefined,
}))

// Transparent instrumentation of JSX construction. React and the production
// component still render normally; this unit test has no browser/media decoder.
vi.mock("react/jsx-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react/jsx-runtime")>()

  return {
    ...actual,
    jsx: (...args: Parameters<typeof actual.jsx>) => {
      if (
        args[0] === "video" &&
        (args[1] as VideoProps | undefined)?.["data-testid"] === "scene-video"
      ) {
        captured.video = args[1] as VideoProps
      }

      return actual.jsx(...args)
    },
    jsxs: (...args: Parameters<typeof actual.jsxs>) => {
      if (
        args[0] === "video" &&
        (args[1] as VideoProps | undefined)?.["data-testid"] === "scene-video"
      ) {
        captured.video = args[1] as VideoProps
      }

      return actual.jsxs(...args)
    },
  }
})
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react/jsx-dev-runtime")>()

  return {
    ...actual,
    jsxDEV: (...args: Parameters<typeof actual.jsxDEV>) => {
      if (
        args[0] === "video" &&
        (args[1] as VideoProps | undefined)?.["data-testid"] === "scene-video"
      ) {
        captured.video = args[1] as VideoProps
      }

      return actual.jsxDEV(...args)
    },
  }
})

afterEach(() => {
  captured.video = undefined
  vi.restoreAllMocks()
})

function loadMetadata(props: Partial<CinematicLayerStackProps>) {
  vi.spyOn(Date, "now").mockReturnValue(107000)
  renderToStaticMarkup(
    React.createElement(CinematicLayerStack, {
      sceneId: "synthetic-paused-reconnect",
      sceneKind: "opening",
      serverStartedAt: 100000,
      mediaUrl: "/media/unit-fixture.mp4",
      mediaType: "video",
      muted: true,
      ...props,
    }),
  )
  expect(captured.video?.onLoadedMetadata).toEqual(expect.any(Function))
  const media = {
    currentTime: 0,
    duration: 16,
    loop: Boolean(props.loop),
    paused: Boolean(props.controlledPaused),
  }
  captured.video!.onLoadedMetadata!({
    currentTarget: media as HTMLVideoElement,
  } as React.SyntheticEvent<HTMLVideoElement>)

  return media
}

describe("TQL09 actual cinematic metadata callback", () => {
  it("keeps ordinary unpaused late-join seeking to wall elapsed time", () => {
    const media = loadMetadata({ controlledPaused: false })
    expect(media.currentTime).toBeCloseTo(7, 6)
  })

  it("preserves the authoritative paused 2-second frame despite 7 seconds of wall time", () => {
    const media = loadMetadata({
      controlledPaused: true,
      controlledTimeMs: 2000,
    })
    expect(media.currentTime).toBeCloseTo(2, 6)
  })

  it("preserves a pause at frame zero when metadata arrives after wall time advanced", () => {
    const media = loadMetadata({ controlledPaused: true, controlledTimeMs: 0 })
    expect(media.currentTime).toBe(0)
  })

  it("wraps an authoritative paused loop position within the actual media duration", () => {
    const media = loadMetadata({
      controlledPaused: true,
      controlledTimeMs: 35000,
      loop: true,
    })
    expect(media.currentTime).toBe(3)
  })

  it("clamps an authoritative paused non-loop position to the actual media end", () => {
    const media = loadMetadata({
      controlledPaused: true,
      controlledTimeMs: 35000,
      loop: false,
    })
    expect(media.currentTime).toBe(16)
  })
})
