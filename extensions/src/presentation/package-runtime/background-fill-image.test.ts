import { describe, expect, it, vi } from "vitest"
import type { BackgroundFill } from "../../core/background-fill"
import { runtimeSnapshotSchema } from "../../core/packages/protocol"
import {
  createPackageBackgroundFillRasterizer,
  isPackageBackgroundFillImage,
  packageBackgroundFillKey,
  type PackageFillCanvas,
} from "./background-fill-image"
import { projectPackageScene } from "./projection"
import {
  createPackageSceneContinuity,
  type PackageScenePresentation,
} from "./scene-continuity"

const solid: BackgroundFill = { kind: "solid", color: "#16335a" }
const gradient: BackgroundFill = {
  kind: "linear-gradient",
  from: "#112233",
  to: "#abcdef",
  angle: 135,
}

/** Header fixtures exercise bounds; real browser decoding is a separate gate. */
function png(width: number, height: number, extraBytes = 0) {
  const bytes = new Uint8Array(33 + extraBytes)
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10])
  const view = new DataView(bytes.buffer)
  view.setUint32(8, 13)
  bytes.set([73, 72, 68, 82], 12)
  view.setUint32(16, width)
  view.setUint32(20, height)
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return `data:image/png;base64,${btoa(binary)}`
}

function canvasFixture(
  encode = (canvas: PackageFillCanvas) => png(canvas.width, canvas.height),
) {
  const coordinates: number[][] = []
  const stops: Array<[number, string]> = []
  const draws: Array<{ width: number; height: number; fill: unknown }> = []
  const create = vi.fn((): PackageFillCanvas => {
    const context = {
      fillStyle: "" as CanvasRenderingContext2D["fillStyle"],
      createLinearGradient: (...values: [number, number, number, number]) => {
        coordinates.push(values)

        return {
          addColorStop: (offset: number, color: string) =>
            stops.push([offset, color]),
        }
      },
      fillRect: (...values: [number, number, number, number]) => {
        const [, , width, height] = values
        draws.push({ width, height, fill: context.fillStyle })
      },
    }
    const canvas: PackageFillCanvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toDataURL: () => encode(canvas),
    }

    return canvas
  })

  return { create, coordinates, stops, draws }
}

function question(): PackageScenePresentation {
  return {
    scene: {
      kind: "question",
      key: "question:q1",
      question: {
        key: "q1",
        question: "Synthetic question",
        number: 1,
        totalQuestions: 2,
        options: [],
      },
    },
    questionId: "q1",
    epoch: 1,
    sequence: 1,
    remainingMs: 20_000,
    deadline: 30_000,
    backgroundFill: gradient,
  }
}

describe("trusted package background PNGs", () => {
  it("does not allocate canvas for absent or invalid colors and never accepts raw CSS or assets", () => {
    const fixture = canvasFixture()
    const painter = createPackageBackgroundFillRasterizer(fixture.create)
    expect(painter.render(undefined, null)).toEqual({ status: "none" })
    for (const value of [
      { kind: "solid", color: "url(https://example.com)" },
      { kind: "solid", color: "#ffffff; background:red" },
      { ...solid, url: "https://example.com" },
      { ...gradient, angle: Number.NaN },
      { ...gradient, angle: 361 },
      { ...gradient, angle: 0.5 },
    ]) {
      expect(painter.render(value, { width: 640, height: 360 })).toEqual({
        status: "unavailable",
        reason: "BACKGROUND_FILL_INVALID",
      })
    }
    expect(fixture.create).not.toHaveBeenCalled()
  })

  it("waits for a real box and rejects malformed geometry", () => {
    const fixture = canvasFixture()
    const painter = createPackageBackgroundFillRasterizer(fixture.create)
    expect(painter.render(solid, null)).toEqual({ status: "pending" })
    expect(painter.render(solid, { width: 0, height: 720 })).toEqual({
      status: "pending",
    })
    for (const width of [-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
      expect(painter.render(solid, { width, height: 720 })).toEqual({
        status: "unavailable",
        reason: "BACKGROUND_FILL_GEOMETRY_INVALID",
      })
    }
    expect(fixture.create).not.toHaveBeenCalled()
  })

  it("draws an exact solid and bounds canvas pixels without assuming a widescreen stage", () => {
    const fixture = canvasFixture()
    const painter = createPackageBackgroundFillRasterizer(fixture.create)
    expect(painter.render(solid, { width: 3840, height: 2160 })).toMatchObject({
      status: "ready",
      width: 512,
      height: 288,
    })
    expect(painter.render(solid, { width: 360, height: 800 })).toMatchObject({
      status: "ready",
      width: 230,
      height: 512,
    })
    expect(fixture.draws).toEqual([
      { width: 512, height: 288, fill: "#16335a" },
      { width: 230, height: 512, fill: "#16335a" },
    ])
  })

  it.each([0, 90, 135])(
    "uses CSS gradient geometry at %s degrees in portrait and landscape",
    (angle) => {
      const fixture = canvasFixture()
      const painter = createPackageBackgroundFillRasterizer(fixture.create)
      for (const viewport of [
        { width: 512, height: 288 },
        { width: 288, height: 512 },
      ]) {
        painter.render({ ...gradient, angle }, viewport)
        const line = fixture.coordinates.at(-1)!
        expect((line[0] + line[2]) / 2).toBeCloseTo(viewport.width / 2)
        expect((line[1] + line[3]) / 2).toBeCloseTo(viewport.height / 2)
        const length = Math.hypot(line[2] - line[0], line[3] - line[1])
        const radians = (angle * Math.PI) / 180
        expect(length).toBeCloseTo(
          Math.abs(viewport.width * Math.sin(radians)) +
            Math.abs(viewport.height * Math.cos(radians)),
        )
        expect((line[2] - line[0]) / length).toBeCloseTo(Math.sin(radians))
        expect((line[3] - line[1]) / length).toBeCloseTo(-Math.cos(radians))
      }
      expect(fixture.stops).toEqual([
        [0, "#112233"],
        [1, "#abcdef"],
        [0, "#112233"],
        [1, "#abcdef"],
      ])
    },
  )

  it("reuses equivalent snapshots and normalized colors instead of rasterizing on clock ticks", () => {
    const fixture = canvasFixture()
    const painter = createPackageBackgroundFillRasterizer(fixture.create)
    const first = painter.render(gradient, { width: 1920, height: 1080 })
    for (let tick = 0; tick < 120; tick += 1) {
      expect(
        painter.render({ ...gradient }, { width: 1920, height: 1080 }),
      ).toBe(first)
    }
    expect(fixture.create).toHaveBeenCalledTimes(1)
    expect(
      packageBackgroundFillKey({ ...gradient, from: "#AABBCC", angle: 360 }),
    ).toBe(packageBackgroundFillKey({ ...gradient, from: "#aabbcc", angle: 0 }))
  })

  it("bounds retained entries and never shares a cache between owners", () => {
    const fixture = canvasFixture()
    const painter = createPackageBackgroundFillRasterizer(fixture.create)
    for (let value = 0; value < 9; value += 1) {
      painter.render(
        { kind: "solid", color: `#${value.toString(16).padStart(6, "0")}` },
        { width: 20, height: 20 },
      )
    }
    painter.render(
      { kind: "solid", color: "#000008" },
      { width: 20, height: 20 },
    )
    expect(fixture.create).toHaveBeenCalledTimes(9)
    painter.render(
      { kind: "solid", color: "#000000" },
      { width: 20, height: 20 },
    )
    expect(fixture.create).toHaveBeenCalledTimes(10)
    createPackageBackgroundFillRasterizer(fixture.create).render(solid, {
      width: 20,
      height: 20,
    })
    expect(fixture.create).toHaveBeenCalledTimes(11)
  })

  it("bounds cache bytes as well as entry count", () => {
    const fixture = canvasFixture((canvas) =>
      png(canvas.width, canvas.height, 800_000),
    )
    const painter = createPackageBackgroundFillRasterizer(fixture.create)
    for (let angle = 0; angle < 3; angle += 1) {
      painter.render({ ...gradient, angle }, { width: 20, height: 20 })
    }
    painter.render({ ...gradient, angle: 0 }, { width: 20, height: 20 })
    expect(fixture.create).toHaveBeenCalledTimes(4)
  })

  it("records unavailable canvas and encoding rather than inventing a successful image", () => {
    const missing = createPackageBackgroundFillRasterizer(() => ({
      width: 0,
      height: 0,
      getContext: () => null,
      toDataURL: () => "",
    }))
    expect(missing.render(solid, { width: 20, height: 20 })).toMatchObject({
      status: "unavailable",
      reason: "BACKGROUND_FILL_CANVAS_UNAVAILABLE",
    })
    const throwing = createPackageBackgroundFillRasterizer(() => {
      throw new Error("denied")
    })
    expect(throwing.render(solid, { width: 20, height: 20 })).toMatchObject({
      status: "unavailable",
      reason: "BACKGROUND_FILL_CANVAS_UNAVAILABLE",
    })
    const fixture = canvasFixture(() => {
      throw new Error("encode failed")
    })
    expect(
      createPackageBackgroundFillRasterizer(fixture.create).render(solid, {
        width: 20,
        height: 20,
      }),
    ).toMatchObject({
      status: "unavailable",
      reason: "BACKGROUND_FILL_ENCODING_UNAVAILABLE",
    })
  })

  it.each([
    "data:image/svg+xml;base64,PHN2Zy8+",
    "https://example.com/picture.png",
    "linear-gradient(red, blue)",
    "data:image/png;base64,AAAA",
    png(1024, 1024),
    png(1, 1),
    png(20, 20, 1_200_000),
  ])(
    "rejects invalid, oversized or dimension-mismatched encodings",
    (encoded) => {
      const fixture = canvasFixture(() => encoded)
      expect(
        createPackageBackgroundFillRasterizer(fixture.create).render(solid, {
          width: 20,
          height: 20,
        }),
      ).toMatchObject({
        status: "unavailable",
        reason: "BACKGROUND_FILL_ENCODING_UNAVAILABLE",
      })
    },
  )

  it("projects a bounded PNG through the existing protocol, and preserves ordinary image projection", () => {
    const presentation = question()
    const original = png(10, 10)
    const fill = png(20, 20)
    const input = {
      scene: presentation.scene,
      serverTime: 10,
      paused: false,
      backgroundUrl: "/media/existing.png",
      images: { "/media/existing.png": original },
    }
    expect(projectPackageScene(input).backgroundImage).toBe(original)
    const projected = projectPackageScene({
      ...input,
      backgroundFillImage: fill,
    })
    expect(projected.backgroundImage).toBe(fill)
    expect(projected).not.toHaveProperty("backgroundFill")
    expect(isPackageBackgroundFillImage(fill)).toBe(true)
    expect(
      runtimeSnapshotSchema.safeParse({
        ...projected,
        roomId: "synthetic",
        questionId: "q1",
        epoch: 1,
        sequence: 1,
        role: "manager",
        locale: "en",
        reducedMotion: true,
        serverTime: 10,
        remainingMs: 0,
        deadline: null,
        paused: false,
        canAnswer: false,
        labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
      }).success,
    ).toBe(true)
    expect(() =>
      projectPackageScene({
        ...input,
        backgroundFillImage: "url(https://example.com)",
      }),
    ).toThrow("BACKGROUND_FILL_ENCODING_UNAVAILABLE")
  })

  it("holds the fill with the complete question, then admits a new image without leaking across scope", () => {
    const owner = createPackageSceneContinuity()
    const first = question()
    owner.select("room/theme/manager", first)
    const incomplete: PackageScenePresentation = {
      ...first,
      backgroundFill: solid,
      epoch: 2,
      sequence: 2,
      scene: { kind: "wait", key: "wait:question-content", text: "" },
    }
    expect(
      owner.select("room/theme/manager", incomplete).presentation
        .backgroundFill,
    ).toEqual(gradient)
    const image = {
      ...first,
      backgroundFill: undefined,
      backgroundUrl: "/media/new.png",
      epoch: 2,
    }
    expect(owner.select("room/theme/manager", image).presentation).toBe(image)
    expect(
      owner.select("other-room/theme/manager", incomplete).presentation,
    ).toBe(incomplete)
  })

  it("keeps the voted question background while the WAIT acknowledgement refreshes its clock", () => {
    const first = question()

    if (first.scene.kind !== "question") {
      throw new Error("fixture")
    }

    const voting: PackageScenePresentation = {
      ...first,
      scene: {
        ...first.scene,
        kind: "voting",
        questionType: "single",
        seconds: 20,
        remainingSeconds: 20,
        totalPlayers: 1,
        answers: ["A", "B"],
      },
    }
    const owner = createPackageSceneContinuity()
    owner.select("room/theme/player", voting)
    const next: PackageScenePresentation = {
      ...voting,
      backgroundFill: solid,
      backgroundUrl: "/media/lobby.png",
      remainingMs: 18_000,
      sequence: 2,
      scene: {
        kind: "wait",
        key: "wait:submitted",
        text: "game:waitingForAnswers",
      },
    }
    expect(owner.select("room/theme/player", next).presentation).toMatchObject({
      scene: voting.scene,
      backgroundFill: gradient,
      backgroundUrl: undefined,
      remainingMs: 18_000,
      sequence: 2,
    })
  })
})
