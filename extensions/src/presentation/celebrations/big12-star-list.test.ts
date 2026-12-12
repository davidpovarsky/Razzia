import { describe, expect, it } from "vitest"
import type { ShowThemeDefinition } from "../../core/show-themes/definition"
import {
  ShowThemeRegistry,
  showThemeRegistry,
} from "../../core/show-themes/registry"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
  type ResolvedShowTheme,
} from "../../core/show-themes/resolve"
import {
  updateScopedTheme,
  type ShowThemeRole,
  type ThemeElementStyle,
  type ThemeOverrides,
} from "../../core/show-themes/selection"
import { elementStyleCss } from "../show-themes/element-style"
import { themeSlotForStageScene } from "../show-themes/scene"
import type { TadazzV4Data } from "../tadazz-v4/types"
import { usesBig12StarListArt } from "./big12-star-list"

const selection = { id: "the-big-12", version: "1.1.0", overrides: {} }
const documentUrl = "https://preview.tadazz.test/studio/show/123"

function resolve(
  overrides: ThemeOverrides = {},
  options: {
    version?: string
    role?: ShowThemeRole
    scope?: unknown
    registry?: ShowThemeRegistry
  } = {},
) {
  return resolveShowTheme({
    selection: {
      ...selection,
      version: options.version ?? selection.version,
      overrides,
    },
    role: options.role ?? "spectator",
    scope: options.scope,
    registry: options.registry,
  })
}

/** Actual native backdrop fields; the single row is a pure test boundary value. */
function nativeData(
  theme: ResolvedShowTheme,
  authored?: Parameters<typeof resolveThemeBackdrop>[2],
): TadazzV4Data {
  const backdrop = resolveThemeBackdrop(theme, "leaderboard", authored)

  return {
    revealFromRank: 5,
    teams: [{ id: "qa-contract-player", name: "Contract fixture", score: 0 }],
    backgroundUrl: backdrop.url,
    backgroundFit: backdrop.fit,
    backgroundPosition: backdrop.position,
    backgroundOverlayOpacity: backdrop.overlayOpacity,
    backgroundFill: backdrop.fill,
    backgroundTreatment: backdrop.treatment,
  }
}

function registryWith(edit: (theme: ShowThemeDefinition) => void) {
  const definition = structuredClone(
    showThemeRegistry.get(selection.id, selection.version)!,
  )
  edit(definition)
  const registry = new ShowThemeRegistry()
  registry.register(showThemeRegistry.classic())
  registry.register(definition)

  return registry
}

describe("Big12 native Star List decoration ownership", () => {
  it.each(["1.0.0", "1.1.0"])(
    "uses the actual registered %s default across native roles",
    (version) => {
      for (const role of ["manager", "spectator", "player"] as const) {
        const theme = resolve({}, { version, role })
        expect(theme.definition.version).toBe(version)
        expect(theme.diagnostics).toEqual([])
        const data = nativeData(theme)
        expect(data.backgroundUrl).toBeTruthy()
        expect(usesBig12StarListArt(theme, data)).toBe(true)
      }
    },
  )

  it("uses the native leaderboard visual slot and only populated interim ranks", () => {
    const theme = resolve()
    const data = nativeData(theme)
    const visualSlot = themeSlotForStageScene("leaderboard")
    expect(visualSlot).toBe("leaderboard")
    expect(usesBig12StarListArt(theme, data, { visualSlot })).toBe(true)
    expect(usesBig12StarListArt(theme, data, { visualSlot: "lobby" })).toBe(
      false,
    )
    expect(usesBig12StarListArt(theme, { ...data, teams: [] })).toBe(false)
    expect(usesBig12StarListArt(theme, { revealFromRank: 5 })).toBe(false)
    expect(usesBig12StarListArt(theme, { ...data, revealFromRank: 3 })).toBe(
      false,
    )
    expect(
      usesBig12StarListArt(theme, { ...data, revealFromRank: undefined }),
    ).toBe(false)
    expect(usesBig12StarListArt(null, data)).toBe(false)
  })

  it.each(["perfect-pair", "birthday-spotlight", "through-the-years"])(
    "leaves %s on its native composition",
    (id) => {
      const theme = resolveShowTheme({
        selection: { ...selection, id },
        role: "spectator",
      })
      expect(theme.definition.id).toBe(id)
      expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(false)
    },
  )

  it("keeps art after explicitly saving inherited/default slot values", () => {
    const baseline = resolve()
    const variantId = baseline.definition.slots.leaderboard.defaultVariantId
    const theme = resolve({
      slots: { leaderboard: { inheritance: "inherited", variantId } },
    })
    expect(theme.slots.leaderboard.inheritanceExplicit).toBe(true)
    expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(true)
  })

  it("retains native title/leaderboard typography at show, role and card scope", () => {
    const style: ThemeElementStyle = {
      color: "#654321",
      fontSize: 52,
      fontWeight: "700",
      textAlign: "end",
    }
    for (const element of ["title", "leaderboard"]) {
      const direct: ThemeOverrides = { elements: { [element]: style } }
      const byRole: ThemeOverrides = { roles: { spectator: direct } }
      for (const overrides of [direct, byRole]) {
        for (const useCardScope of [false, true]) {
          const theme = useCardScope
            ? resolve(
                {},
                {
                  scope: updateScopedTheme(undefined, selection, overrides),
                },
              )
            : resolve(overrides)
          expect(theme.elements?.[element]).toEqual(style)
          expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(true)
          const nativeCss = elementStyleCss("big12-contract", theme.elements)
          expect(nativeCss).toContain("color:#654321!important")
          expect(nativeCss).toContain("font-size:52px!important")
          expect(nativeCss).toContain("font-weight:700!important")
        }
      }
    }
  })

  it("preserves real custom title and leaderboard placement", () => {
    for (const element of ["title", "leaderboard"]) {
      for (const style of [
        { width: 80 },
        { offsetX: 12 },
        { offsetY: -8 },
      ] satisfies ThemeElementStyle[]) {
        const theme = resolve({ elements: { [element]: style } })
        expect(theme.elements?.[element]).toEqual(style)
        expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(false)
      }
    }
  })

  it("does not treat explicit neutral geometry as a different layout", () => {
    const theme = resolve({
      elements: {
        title: { width: 100, offsetX: 0, offsetY: 0 },
        leaderboard: { width: 100, offsetX: 0, offsetY: 0 },
      },
    })
    expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(true)
  })

  it("preserves effective background elements and a custom leaderboard surface", () => {
    for (const style of [
      { backgroundColor: "#123456" },
      { opacity: 0.7 },
      { width: 80 },
      { offsetX: 5 },
      { borderRadius: 24 },
    ] satisfies ThemeElementStyle[]) {
      const theme = resolve({ elements: { background: style } })
      expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(false)
    }
    const theme = resolve({
      elements: { leaderboard: { backgroundColor: "#123456" } },
    })
    expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(false)
  })

  it("recognizes a native absolute URL only with the actual document origin", () => {
    const theme = resolve()
    const data = nativeData(theme)
    data.backgroundUrl = new URL(data.backgroundUrl!, documentUrl).href
    expect(
      usesBig12StarListArt(theme, data, { assetBaseUrl: documentUrl }),
    ).toBe(true)
    expect(usesBig12StarListArt(theme, data)).toBe(false)
  })

  it("also recognizes a relative native URL when the declared asset is absolute", () => {
    let relative = ""
    const registry = registryWith((definition) => {
      const spec = definition.slots.leaderboard
      const variant = spec.variants.find(
        (item) => item.id === spec.defaultVariantId,
      )!
      const asset = definition.assets.find(
        (item) => item.id === variant.backgroundAssetId,
      )!
      relative = asset.url
      asset.url = new URL(relative, documentUrl).href
    })
    const theme = resolve({}, { registry })
    const data = { ...nativeData(theme), backgroundUrl: relative }
    expect(
      usesBig12StarListArt(theme, data, { assetBaseUrl: documentUrl }),
    ).toBe(true)
  })

  it("preserves foreign origins and distinct query/fragment identities", () => {
    const theme = resolve()
    const original = nativeData(theme)
    for (const backgroundUrl of [
      new URL(original.backgroundUrl!, "https://customer.example").href,
      new URL(`${original.backgroundUrl!}?customer=1`, documentUrl).href,
      new URL(`${original.backgroundUrl!}#customer`, documentUrl).href,
    ]) {
      expect(
        usesBig12StarListArt(
          theme,
          { ...original, backgroundUrl },
          { assetBaseUrl: documentUrl },
        ),
      ).toBe(false)
    }
  })

  it("preserves actual authored card media resolved by the native adapter", () => {
    const theme = resolve()
    const data = nativeData(theme, {
      url: "/media/customer-leaderboard.webp",
      fit: "contain",
      position: "top",
      overlayOpacity: 0.2,
    })
    expect(data.backgroundUrl).toBe("/media/customer-leaderboard.webp")
    expect(usesBig12StarListArt(theme, data)).toBe(false)
  })

  it("uses the inherited effective source even when a dormant card image is saved", () => {
    const theme = resolve({
      slots: { leaderboard: { inheritance: "inherited" } },
    })
    const data = nativeData(theme, { url: "/media/dormant-card.webp" })
    expect(data.backgroundUrl).not.toBe("/media/dormant-card.webp")
    expect(usesBig12StarListArt(theme, data)).toBe(true)
  })

  it("preserves native resolved fill/treatment and image presentation", () => {
    const theme = resolve()
    const fill = { kind: "solid", color: "#123456" } as const
    const filled = nativeData(theme, {
      fill,
      treatment: { autoContrast: true, brightness: 0.8 },
    })
    expect(filled.backgroundFill).toEqual(fill)
    expect(usesBig12StarListArt(theme, filled)).toBe(false)
    const original = nativeData(theme)
    for (const authored of [
      { url: original.backgroundUrl, treatment: { brightness: 0.8 } },
      { url: original.backgroundUrl, fit: "contain" },
      { url: original.backgroundUrl, position: "top" },
      { url: original.backgroundUrl, overlayOpacity: 0.3 },
    ] satisfies Array<Parameters<typeof resolveThemeBackdrop>[2]>) {
      expect(usesBig12StarListArt(theme, nativeData(theme, authored))).toBe(
        false,
      )
    }
    const treated = resolve({
      slots: { leaderboard: { treatment: { brightness: 0.7 } } },
    })
    expect(treated.slots.leaderboard.treatment).toEqual({ brightness: 0.7 })
    expect(usesBig12StarListArt(treated, nativeData(treated))).toBe(false)
  })

  it("uses effective role/card inheritance rather than stale raw fills", () => {
    const scope = updateScopedTheme(undefined, selection, {
      slots: {
        leaderboard: {
          fill: { kind: "solid", color: "#123456" },
          treatment: { autoContrast: true },
        },
      },
      roles: {
        player: { slots: { leaderboard: { inheritance: "inherited" } } },
      },
    })
    const manager = resolve({}, { scope, role: "manager" })
    const player = resolve({}, { scope, role: "player" })
    expect(usesBig12StarListArt(manager, nativeData(manager))).toBe(false)
    expect(nativeData(player).backgroundFill).toBeUndefined()
    expect(usesBig12StarListArt(player, nativeData(player))).toBe(true)
  })

  it("preserves an independent screen even without explicit media", () => {
    const theme = resolve({
      slots: { leaderboard: { inheritance: "independent" } },
    })
    expect(theme.slots.leaderboard.inheritance).toBe("independent")
    expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(false)
  })

  it("ignores rejected raw media but preserves permitted actual custom media", () => {
    const overrides: ThemeOverrides = {
      slots: { leaderboard: { mediaUrl: "/media/customer-list.webp" } },
    }
    const rejected = resolve(overrides)
    expect(rejected.diagnostics).toContainEqual({
      code: "disallowed-media",
      slot: "leaderboard",
    })
    expect(usesBig12StarListArt(rejected, nativeData(rejected))).toBe(true)
    const registry = registryWith((definition) => {
      definition.slots.leaderboard.customMedia = "background"
    })
    const accepted = resolve(overrides, { registry })
    expect(accepted.slots.leaderboard.mediaUrl).toBe(
      "/media/customer-list.webp",
    )
    expect(usesBig12StarListArt(accepted, nativeData(accepted))).toBe(false)
  })

  it("does not hide original composition for a rejected stale variant", () => {
    const theme = resolve({
      slots: { leaderboard: { variantId: "obsolete-leaderboard-choice" } },
    })
    expect(theme.diagnostics).toContainEqual({
      code: "invalid-variant",
      slot: "leaderboard",
    })
    expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(true)
  })

  it("preserves alternate declared artwork and composition", () => {
    for (const extraMedia of [false, true]) {
      const variantId = "the-big-12.leaderboard.custom-composition"
      const registry = registryWith((definition) => {
        const spec = definition.slots.leaderboard
        const original = spec.variants.find(
          (item) => item.id === spec.defaultVariantId,
        )!
        spec.variants.push({
          ...original,
          id: variantId,
          ...(extraMedia
            ? { mediaAssetId: definition.posterAssetId }
            : { backgroundAssetId: definition.posterAssetId }),
        })
      })
      const theme = resolve(
        {
          slots: { leaderboard: { variantId } },
        },
        { registry },
      )
      expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(false)
    }
  })

  it("retains a declared variant with the same effective native composition", () => {
    const variantId = "the-big-12.leaderboard.same-art"
    const registry = registryWith((definition) => {
      const spec = definition.slots.leaderboard
      spec.variants.push({
        ...spec.variants.find((item) => item.id === spec.defaultVariantId)!,
        id: variantId,
      })
    })
    const theme = resolve(
      {
        slots: { leaderboard: { variantId } },
      },
      { registry },
    )
    expect(usesBig12StarListArt(theme, nativeData(theme))).toBe(true)
  })

  it("does not mutate the real resolved theme or adapter data", () => {
    const theme = resolve({
      elements: { title: { color: "#654321", fontSize: 52 } },
    })
    const data = nativeData(theme)
    const before = structuredClone({ theme, data })
    usesBig12StarListArt(theme, data, { assetBaseUrl: documentUrl })
    expect({ theme, data }).toEqual(before)
  })
})
