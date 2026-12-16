import { describe, expect, it } from "vitest"
import {
  createDefaultOverlayAnimation,
  type SceneConfig,
} from "@razzia/extensions/core"
import {
  overlayOpacityFromPercent,
  studioOverlayPatch,
} from "./studio-overlay-settings"

describe("overlay opacity input", () => {
  it.each([
    ["zero means fully transparent", 0, 0],
    ["ordinary percent remains editable", 70, 0.7],
    ["one hundred means fully opaque", 100, 1],
    ["negative input is bounded at zero", -5, 0],
    ["above one hundred is bounded at one", 125, 1],
    ["fractional percent retains existing precision", 33.333, 0.33],
    ["empty number input uses the existing default", Number.NaN, 1],
    ["positive infinity is invalid and bounded", Number.POSITIVE_INFINITY, 1],
    ["negative infinity is invalid and bounded", Number.NEGATIVE_INFINITY, 1],
  ] as const)("%s", (_label, input, expected) => {
    expect(overlayOpacityFromPercent(input)).toBe(expected)
  })
})

describe("overlay changes are applied to the latest committed scene", () => {
  const original = createDefaultOverlayAnimation({
    id: "native-edit-overlay",
    assetUrl: "/media/overlay.json",
    label: "Editable overlay",
  })
  const other = createDefaultOverlayAnimation({
    id: "another-layer",
    assetUrl: "/media/other.json",
  })
  const scene = {
    id: "5cc0b588-d43b-43bd-af12-3b9ecfda82e0",
    kind: "opening",
    title: "Native overlay controls",
    durationMs: 5000,
    advance: "manual",
    overlayAnimations: [
      { ...original, position: { x: 0.37, y: 0.62 }, rotationDeg: 15 },
      other,
    ],
  } as SceneConfig

  it("retains successive label, width and opacity edits without resetting geometry or unrelated layers", () => {
    const changes = [
      { label: "Geometry preserved layer" },
      { widthPct: 42 },
      { opacity: 0 },
      { opacity: 0.7 },
    ]
    const result = changes.reduce<SceneConfig>(
      (current, patch) =>
        ({
          ...current,
          ...studioOverlayPatch(current, original.id, patch),
        }) as SceneConfig,
      scene,
    )
    expect(result).toMatchObject({
      overlayAnimations: [
        {
          label: "Geometry preserved layer",
          widthPct: 42,
          opacity: 0.7,
          rotationDeg: 15,
          position: { x: 0.37, y: 0.62 },
        },
        { ...other, order: 1 },
      ],
    })
    expect(scene).toMatchObject({
      overlayAnimations: [
        { label: "Editable overlay", widthPct: 28, opacity: 1 },
        other,
      ],
    })
  })

  it("never reintroduces a deleted overlay from a stale event", () => {
    expect(
      studioOverlayPatch(scene, "removed-layer", { label: "stale" }),
    ).toEqual({})
  })
})
