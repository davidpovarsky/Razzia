import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { createDefaultOverlayAnimation } from "../core/cinematic-overlays"
import { CinematicLayerStack } from "./cinematic-layer-stack"

describe("cinematic editor position capability", () => {
  it.each(["behindTitle", "aboveTitle"] as const)(
    "keeps %s geometry and selection without a move affordance when editing position is unavailable",
    (layer) => {
      const html = renderToStaticMarkup(
        React.createElement(CinematicLayerStack, {
          sceneId: "saved-scene",
          sceneKind: "opening",
          interactiveEditorMode: true,
          controlledTimeMs: 1000,
          controlledPaused: true,
          selectedOverlayId: "saved-overlay",
          overlayAnimations: [
            createDefaultOverlayAnimation({
              id: "saved-overlay",
              assetUrl: "/media/original.json",
              label: "Saved layer",
              layer,
              position: { x: 0.37, y: 0.62 },
              rotationDeg: 15,
              durationMs: 10000,
              timeBase: "scene",
            }),
          ],
        }),
      )
      expect(html).toContain('data-testid="cinematic-overlay-saved-overlay"')
      expect(html).toContain(
        'data-testid="cinematic-overlay-handle-saved-overlay"',
      )
      expect(html).toMatch(/left:37(?:\.0+)?%/u)
      expect(html).toMatch(/top:62(?:\.0+)?%/u)
      expect(html).toContain("rotate(15deg)")
      expect(html).toContain("cursor-pointer")
      expect(html).not.toContain("cursor-move")
    },
  )

  it("retains the explicit optional renderer capability for compatible callers", () => {
    const html = renderToStaticMarkup(
      React.createElement(CinematicLayerStack, {
        sceneId: "compatible-scene",
        sceneKind: "opening",
        interactiveEditorMode: true,
        controlledTimeMs: 1000,
        controlledPaused: true,
        selectedOverlayId: "compatible-overlay",
        onUpdateOverlayPosition: () => undefined,
        overlayAnimations: [
          createDefaultOverlayAnimation({
            id: "compatible-overlay",
            assetUrl: "/media/original.json",
            durationMs: 10000,
            timeBase: "scene",
          }),
        ],
      }),
    )
    expect(html).toContain("cursor-move")
  })
})
