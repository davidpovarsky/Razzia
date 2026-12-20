import { describe, expect, it } from "vitest"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
  type ResolvedShowTheme,
} from "../../core/show-themes/resolve"
import {
  SHOW_THEME_SLOTS,
  updateScopedTheme,
  type ShowThemeRole,
  type ThemeOverrides,
} from "../../core/show-themes/selection"
import { elementStyleCss } from "../show-themes/element-style"
import type { TadazzV4Data } from "./types"
import {
  resolveNativeStageLayout,
  supportsNativeStagePortrait,
} from "./native-stage-layout"

const origin = "https://native-preview.tadazz.test/studio/show/123"
const selection = { id: "perfect-pair", version: "1.1.0", overrides: {} }
function resolved(
  overrides: ThemeOverrides = {},
  role: ShowThemeRole = "spectator",
  scope?: unknown,
) {
  return resolveShowTheme({
    selection: { ...selection, overrides },
    role,
    scope,
  })
}
function nativeData(
  theme: ResolvedShowTheme,
  authored?: Parameters<typeof resolveThemeBackdrop>[2],
): TadazzV4Data {
  const background = resolveThemeBackdrop(theme, "question", authored)

  return {
    backgroundUrl: background.url,
    backgroundFit: background.fit,
    backgroundPosition: background.position,
    backgroundOverlayOpacity: background.overlayOpacity,
    backgroundFill: background.fill,
    backgroundTreatment: background.treatment,
  }
}

describe("explicit native portrait layout", () => {
  it.each([
    [306, 580],
    [376, 660],
    [686, 900],
  ])("fills the local %ix%i supported portrait surface", (width, height) => {
    const result = resolveNativeStageLayout(width, height, true)
    expect(result.portrait).toBe(true)
    expect(result.width).toBe(960)
    expect(result.width * result.scale).toBeCloseTo(width)
    expect(result.height * result.scale).toBeCloseTo(height)
  })

  it.each([
    [1920, 1080],
    [376, 211.5],
    [844, 390],
    [834, 1194],
  ])("retains the canonical canvas on %ix%i", (width, height) => {
    const result = resolveNativeStageLayout(width, height, true)
    expect(result.portrait).toBe(false)
    expect([result.width, result.height]).toEqual([1920, 1080])
  })

  it("does not infer portrait support from viewport size alone", () => {
    expect(resolveNativeStageLayout(306, 580, false).portrait).toBe(false)
  })

  it.each([
    [0, 0],
    [-1, 600],
    [320, Number.NaN],
    [Infinity, 700],
  ])("keeps invalid or unmounted dimensions finite", (width, height) => {
    const result = resolveNativeStageLayout(width, height, true)
    expect(result.portrait).toBe(false)
    expect(Number.isFinite(result.scale)).toBe(true)
    expect(result.scale).toBeGreaterThan(0)
  })
})

describe("native portrait preserves the effective authored composition", () => {
  it.each(["perfect-pair", "birthday-spotlight"])(
    "supports the registered %s native default in all roles",
    (id) => {
      for (const role of ["manager", "spectator", "player"] as const) {
        const theme = resolveShowTheme({
          selection: { ...selection, id },
          role,
        })
        expect(theme.definition.id).toBe(id)
        expect(theme.diagnostics).toEqual([])
        expect(
          supportsNativeStagePortrait(theme, "question", {
            data: nativeData(theme),
          }),
        ).toBe(true)
      }
    },
  )

  it.each(["school-files", "unknown-theme"])(
    "does not opt %s into a composition it has not implemented",
    (id) => {
      const theme = resolveShowTheme({
        selection: { ...selection, id },
        role: "spectator",
      })
      expect(
        supportsNativeStagePortrait(theme, "question", {
          data: nativeData(theme),
        }),
      ).toBe(false)
    },
  )

  it("fits the stock anniversary lobby while preserving authored room art", () => {
    const theme = resolveShowTheme({
      selection: { ...selection, id: "through-the-years" },
      role: "spectator",
    })

    expect(supportsNativeStagePortrait(theme, "lobby")).toBe(true)
    expect(
      supportsNativeStagePortrait(theme, "lobby", {
        data: { backgroundUrl: "/retained-custom-join.jpg" },
      }),
    ).toBe(false)
  })

  it("keeps explicit native inheritance/default selections eligible", () => {
    const base = resolved()
    const theme = resolved({
      slots: {
        question: {
          inheritance: "inherited",
          variantId: base.definition.slots.question.defaultVariantId,
        },
      },
    })
    expect(
      supportsNativeStagePortrait(theme, "question", {
        data: nativeData(theme),
      }),
    ).toBe(true)
  })

  it("does not mistake retained typography for custom geometry", () => {
    const overrides: ThemeOverrides = {
      elements: {
        title: {
          color: "#654321",
          fontSize: 52,
          fontWeight: "700",
          textAlign: "end",
        },
      },
    }
    for (const role of ["manager", "spectator", "player"] as const) {
      const theme = resolved(
        {},
        role,
        updateScopedTheme(undefined, selection, overrides),
      )
      expect(theme.elements?.title).toEqual(overrides.elements?.title)
      expect(
        supportsNativeStagePortrait(theme, "question", {
          data: nativeData(theme),
        }),
      ).toBe(true)
      expect(
        elementStyleCss("native-portrait-contract", theme.elements),
      ).toContain("font-size:52px!important")
    }
  })

  it("preserves authored element positions without disabling neutral saved values", () => {
    for (const style of [{ width: 80 }, { offsetX: 12 }, { offsetY: -8 }]) {
      const theme = resolved({ elements: { title: style } })
      expect(theme.elements?.title).toEqual(style)
      expect(
        supportsNativeStagePortrait(theme, "question", {
          data: nativeData(theme),
        }),
      ).toBe(false)
    }
    const neutral = resolved({
      elements: { title: { width: 100, offsetX: 0, offsetY: 0 } },
    })
    expect(
      supportsNativeStagePortrait(neutral, "question", {
        data: nativeData(neutral),
      }),
    ).toBe(true)
  })

  it("reads accepted effective defaults after a rejected raw variant", () => {
    const theme = resolved({
      slots: { question: { variantId: "missing-native-variant" } },
    })
    expect(
      theme.diagnostics.some((item) => item.code === "invalid-variant"),
    ).toBe(true)
    expect(
      supportsNativeStagePortrait(theme, "question", {
        data: nativeData(theme),
      }),
    ).toBe(true)
  })

  it("recognizes only the same exact asset at the renderer document origin", () => {
    const theme = resolved()
    const data = nativeData(theme)
    expect(data.backgroundUrl).toBeTruthy()
    const original = new URL(data.backgroundUrl!, origin).href
    expect(
      supportsNativeStagePortrait(theme, "question", {
        data: { ...data, backgroundUrl: original },
        assetBaseUrl: origin,
      }),
    ).toBe(true)
    for (const url of [
      new URL(data.backgroundUrl!, "https://customer.example").href,
      `${original}?customer=1`,
      `${original}#customer`,
    ]) {
      expect(
        supportsNativeStagePortrait(theme, "question", {
          data: { ...data, backgroundUrl: url },
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
  })

  it("preserves actual card media, fill, treatment and image placement", () => {
    const theme = resolved()
    const baseline = nativeData(theme)
    for (const authored of [
      { url: "/media/customer-question.webp", fit: "contain" },
      { fill: { kind: "solid", color: "#123456" } },
      { url: baseline.backgroundUrl, treatment: { brightness: 0.8 } },
      { url: baseline.backgroundUrl, position: "top" },
      { url: baseline.backgroundUrl, overlayOpacity: 0.3 },
    ] satisfies Array<Parameters<typeof resolveThemeBackdrop>[2]>) {
      const data = nativeData(theme, authored)
      expect(
        supportsNativeStagePortrait(theme, "question", {
          data,
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
  })

  it("respects effective independent mode and original background element geometry", () => {
    const independent = resolved({
      slots: { question: { inheritance: "independent" } },
    })
    expect(
      supportsNativeStagePortrait(independent, "question", {
        data: nativeData(independent),
      }),
    ).toBe(false)
    const custom = resolved({
      elements: { background: { width: 80, offsetX: 5 } },
    })
    expect(
      supportsNativeStagePortrait(custom, "question", {
        data: nativeData(custom),
      }),
    ).toBe(false)
  })
})

describe("Big12 admits only implemented native portrait scenes", () => {
  const supportedSlots = [
    "interlude",
    "leaderboard",
    "question",
    "answerCards",
    "voting",
    "voteLock",
    "resultsReveal",
  ] as const
  function big12(
    slot: (typeof supportedSlots)[number],
    overrides: ThemeOverrides = {},
    role: ShowThemeRole = "spectator",
  ) {
    const theme = resolveShowTheme({
      selection: { id: "the-big-12", version: "1.1.0", overrides },
      role,
    })
    const background = resolveThemeBackdrop(theme, slot)
    const data: TadazzV4Data = {
      ...(slot === "leaderboard"
        ? {
            revealFromRank: 5 as const,
            teams: [{ id: "native-qa", name: "Native team", score: 1234567 }],
          }
        : {}),
      backgroundUrl: background.url,
      backgroundFit: background.fit,
      backgroundPosition: background.position,
      backgroundOverlayOpacity: background.overlayOpacity,
      backgroundFill: background.fill,
      backgroundTreatment: background.treatment,
    }

    return { theme, data }
  }

  it.each(supportedSlots)(
    "admits the exact native %s background in all roles",
    (slot) => {
      for (const role of ["manager", "spectator", "player"] as const) {
        const { theme, data } = big12(slot, {}, role)
        expect(theme.definition.id).toBe("the-big-12")
        expect(
          supportsNativeStagePortrait(theme, slot, {
            data,
            assetBaseUrl: origin,
          }),
        ).toBe(true)
      }
    },
  )

  it("keeps the registered legacy Big12 question layout outside portrait", () => {
    const theme = resolveShowTheme({
      selection: { id: "the-big-12", version: "1.0.0", overrides: {} },
      role: "spectator",
    })
    const backdrop = resolveThemeBackdrop(theme, "question")
    expect(theme.definition.version).toBe("1.0.0")
    expect(
      supportsNativeStagePortrait(theme, "question", {
        data: {
          backgroundUrl: backdrop.url,
          backgroundFill: backdrop.fill,
          backgroundFit: backdrop.fit,
          backgroundPosition: backdrop.position,
          backgroundTreatment: backdrop.treatment,
        },
        assetBaseUrl: origin,
      }),
    ).toBe(false)
  })

  it("keeps all unimplemented Big12 visual slots outside portrait", () => {
    const { theme } = big12("interlude")
    for (const slot of SHOW_THEME_SLOTS) {
      if (supportedSlots.some((supported) => supported === slot)) {
        continue
      }

      expect(
        supportsNativeStagePortrait(theme, slot, {
          data: {},
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
  })

  it.each(supportedSlots)(
    "preserves custom media and geometry in the %s scene",
    (slot) => {
      for (const overrides of [
        { elements: { title: { offsetX: 20 } } },
        { elements: { leaderboard: { width: 80 } } },
        { elements: { background: { opacity: 0.5 } } },
        { slots: { [slot]: { inheritance: "independent" } } },
      ] as ThemeOverrides[]) {
        const { theme, data } = big12(slot, overrides)
        expect(
          supportsNativeStagePortrait(theme, slot, {
            data,
            assetBaseUrl: origin,
          }),
        ).toBe(false)
      }
      const { theme, data } = big12(slot)
      for (const patch of [
        { backgroundUrl: "/customer-art.webp" },
        { backgroundFit: "contain" as const },
        { backgroundPosition: "top" as const },
        { backgroundOverlayOpacity: 0.3 },
        { backgroundFill: { kind: "solid" as const, color: "#543210" } },
      ]) {
        expect(
          supportsNativeStagePortrait(theme, slot, {
            data: { ...data, ...patch },
            assetBaseUrl: origin,
          }),
        ).toBe(false)
      }
    },
  )

  it("leaves a final podium and an empty leaderboard on their existing canvas", () => {
    const { theme, data } = big12("leaderboard")
    expect(
      supportsNativeStagePortrait(theme, "leaderboard", {
        data: { ...data, revealFromRank: 3 },
        assetBaseUrl: origin,
      }),
    ).toBe(false)
    expect(
      supportsNativeStagePortrait(theme, "leaderboard", {
        data: { ...data, teams: [] },
        assetBaseUrl: origin,
      }),
    ).toBe(false)
  })

  it("retains editable typography and an unchanged embedded landscape surface", () => {
    const { theme, data } = big12("interlude", {
      elements: {
        title: { color: "#632445", fontSize: 52, fontWeight: "700" },
      },
    })
    expect(
      supportsNativeStagePortrait(theme, "interlude", {
        data,
        assetBaseUrl: origin,
      }),
    ).toBe(true)
    expect(resolveNativeStageLayout(376, 211.5, true).portrait).toBe(false)
    expect(resolveNativeStageLayout(390, 844, true).portrait).toBe(true)
  })
})

describe("approved Royal closing portrait admission", () => {
  function royal(overrides: ThemeOverrides = {}, version = "1.1.0") {
    const theme = resolveShowTheme({
      selection: { id: "royal-quiz", version, overrides },
      role: "spectator",
    })
    const background = resolveThemeBackdrop(theme, "closing")
    const data: TadazzV4Data = {
      backgroundUrl: background.url,
      backgroundFit: background.fit,
      backgroundPosition: background.position,
      backgroundOverlayOpacity: background.overlayOpacity,
      backgroundFill: background.fill,
      backgroundTreatment: background.treatment,
    }

    return { theme, data }
  }

  it("admits only the original approved closing slot", () => {
    const { theme, data } = royal()
    expect(
      supportsNativeStagePortrait(theme, "closing", {
        data,
        assetBaseUrl: origin,
      }),
    ).toBe(true)
    for (const slot of SHOW_THEME_SLOTS) {
      if (slot === "closing") {
        continue
      }

      expect(
        supportsNativeStagePortrait(theme, slot, {
          data,
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
    const historical = royal({}, "1.0.0")
    expect(
      supportsNativeStagePortrait(historical.theme, "closing", {
        data: historical.data,
        assetBaseUrl: origin,
      }),
    ).toBe(false)
  })

  it("keeps custom art and authored geometry on their original canvas", () => {
    for (const overrides of [
      { elements: { title: { offsetX: 20 } } },
      { elements: { background: { width: 80 } } },
      { slots: { closing: { inheritance: "independent" } } },
    ] as ThemeOverrides[]) {
      const { theme, data } = royal(overrides)
      expect(
        supportsNativeStagePortrait(theme, "closing", {
          data,
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
    const { theme, data } = royal()
    for (const patch of [
      { backgroundUrl: "/customer-finale.webp" },
      { backgroundFit: "contain" as const },
      { backgroundPosition: "top" as const },
      { backgroundTreatment: { brightness: 0.8 } },
    ]) {
      expect(
        supportsNativeStagePortrait(theme, "closing", {
          data: { ...data, ...patch },
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
  })

  it("retains authored typography and the fixed landscape canvas", () => {
    const { theme, data } = royal({
      elements: { title: { fontSize: 52, color: "#fff0cf" } },
    })
    expect(
      supportsNativeStagePortrait(theme, "closing", {
        data,
        assetBaseUrl: origin,
      }),
    ).toBe(true)
    expect(elementStyleCss("royal-native-contract", theme.elements)).toContain(
      "font-size:52px!important",
    )
    expect(resolveNativeStageLayout(376, 211.5, true).portrait).toBe(false)
    expect(resolveNativeStageLayout(844, 390, true).portrait).toBe(false)
  })
})

describe("Through the Years original native question admission", () => {
  const slots = [
    "question",
    "answerCards",
    "voting",
    "voteLock",
    "resultsReveal",
  ] as const
  function years(
    slot: (typeof slots)[number],
    overrides: ThemeOverrides = {},
    {
      role = "spectator",
      version = "1.1.0",
    }: { role?: ShowThemeRole; version?: string } = {},
  ) {
    const theme = resolveShowTheme({
      selection: { id: "through-the-years", version, overrides },
      role,
    })
    const background = resolveThemeBackdrop(theme, slot)
    const data: TadazzV4Data = {
      backgroundUrl: background.url,
      backgroundFit: background.fit,
      backgroundPosition: background.position,
      backgroundOverlayOpacity: background.overlayOpacity,
      backgroundFill: background.fill,
      backgroundTreatment: background.treatment,
    }

    return { theme, data }
  }

  it.each(slots)("admits the original %s surface for each role", (slot) => {
    for (const role of ["manager", "spectator", "player"] as const) {
      const { theme, data } = years(slot, {}, { role })
      expect(theme.definition.id).toBe("through-the-years")
      expect(
        supportsNativeStagePortrait(theme, slot, {
          data,
          assetBaseUrl: origin,
        }),
      ).toBe(true)
    }
  })

  it.each(slots)(
    "keeps the registered classic 1.0.0 %s on its original canvas",
    (slot) => {
      const { theme, data } = years(
        slot,
        {},
        { role: "spectator", version: "1.0.0" },
      )
      expect(theme.definition).toMatchObject({
        id: "through-the-years",
        version: "1.0.0",
        kind: "declarative",
        rendererId: "tadazz-classic-stage",
      })
      expect(theme.diagnostics).toEqual([])
      expect(
        supportsNativeStagePortrait(theme, slot, {
          data,
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    },
  )

  it.each(slots)("retains authored media and geometry for %s", (slot) => {
    for (const overrides of [
      { elements: { title: { offsetX: 20 } } },
      { elements: { background: { width: 80 } } },
      { slots: { [slot]: { inheritance: "independent" } } },
    ] as ThemeOverrides[]) {
      const { theme, data } = years(slot, overrides)
      expect(
        supportsNativeStagePortrait(theme, slot, {
          data,
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
    const { theme, data } = years(slot)
    expect(
      supportsNativeStagePortrait(theme, slot, {
        data: { ...data, backgroundUrl: "/authored-years-photo.webp" },
        assetBaseUrl: origin,
      }),
    ).toBe(false)
    expect(
      supportsNativeStagePortrait(theme, slot, {
        data: { ...data, backgroundOverlayOpacity: 0.4 },
        assetBaseUrl: origin,
      }),
    ).toBe(false)
  })

  it("keeps opening, transitions, podium and other unimplemented slots on their original canvas", () => {
    const { theme } = years("question")
    for (const slot of SHOW_THEME_SLOTS) {
      if (slot === "lobby" || slots.some((implemented) => implemented === slot)) {
        continue
      }

      expect(
        supportsNativeStagePortrait(theme, slot, {
          data: {},
          assetBaseUrl: origin,
        }),
      ).toBe(false)
    }
    expect(resolveNativeStageLayout(376, 211.5, true).portrait).toBe(false)
    expect(resolveNativeStageLayout(844, 390, true).portrait).toBe(false)
  })
})
