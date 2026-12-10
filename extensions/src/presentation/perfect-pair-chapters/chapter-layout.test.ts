import { describe, expect, it } from "vitest"
import type { ShowThemeDefinition } from "../../core/show-themes/definition"
import {
  perfectPairChapterArt,
  perfectPairChapterScope,
} from "../../core/show-themes/perfect-pair-chapter-art"
import {
  ShowThemeRegistry,
  showThemeRegistry,
} from "../../core/show-themes/registry"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
  type ResolvedShowTheme,
} from "../../core/show-themes/resolve"
import type {
  ScopedThemeOverrides,
  ShowThemeRole,
  ShowThemeSlotId,
  ThemeOverrides,
} from "../../core/show-themes/selection"
import { resolvePerfectPairChapterLayout } from "./chapter-layout"

const selection = { id: "perfect-pair", version: "1.2.0", overrides: {} }
const documentUrl = "https://preview.tadazz.test/studio/show/123"
const chapter = perfectPairChapterArt[0]

function resolve({
  overrides = {},
  scope = perfectPairChapterScope(1),
  role = "spectator",
  version = "1.2.0",
  registry,
}: {
  overrides?: ThemeOverrides
  scope?: ScopedThemeOverrides
  role?: ShowThemeRole
  version?: string
  registry?: ShowThemeRegistry
} = {}) {
  return resolveShowTheme({
    selection: { ...selection, version, overrides },
    scope,
    role,
    registry,
  })
}

/** Consume the actual resolved background which native adapter/stage paint. */
function layout(
  theme: ResolvedShowTheme,
  authored?: Parameters<typeof resolveThemeBackdrop>[2],
  slot: ShowThemeSlotId = "interlude",
) {
  const backdrop = resolveThemeBackdrop(theme, slot, authored)
  return resolvePerfectPairChapterLayout({
    theme,
    slot,
    backgroundUrl: backdrop.url,
    hasFillOrTreatment: Boolean(backdrop.fill || backdrop.treatment),
    assetBaseUrl: documentUrl,
  })
}

function registryWith(edit: (theme: ShowThemeDefinition) => void) {
  const theme = structuredClone(showThemeRegistry.get("perfect-pair", "1.2.0")!)
  edit(theme)
  const registry = new ShowThemeRegistry()
  registry.register(showThemeRegistry.classic())
  registry.register(theme)
  return registry
}

describe("Perfect Pair exact native chapter composition", () => {
  it.each([1, 4])(
    "uses only declared Round %s art with matching actual native backdrop",
    (round) => {
      const theme = resolve({ scope: perfectPairChapterScope(round) })
      expect(theme.diagnostics).toEqual([])
      expect(layout(theme)?.round).toBe(round)
      expect(theme.slots.interlude.inheritanceExplicit).toBe(false)
      expect(resolveThemeBackdrop(theme, "interlude").url).toBe(
        perfectPairChapterArt.find((item) => item.round === round)!.asset.url,
      )
    },
  )

  it("keeps the ordinary interlude for unselected rounds, even with a matching title elsewhere", () => {
    const theme = resolve({
      scope: { themeId: "perfect-pair", themeVersion: "1.2.0", overrides: {} },
    })
    expect(layout(theme)).toBeUndefined()
    expect(layout(resolve(), undefined, "lobby")).toBeUndefined()
    expect(
      resolvePerfectPairChapterLayout({ theme: resolve(), slot: "interlude" }),
    ).toBeUndefined()
  })

  it.each(["1.0.0", "1.1.0"])(
    "makes the new card selection dormant under saved %s",
    (version) => {
      const theme = resolve({ version })
      expect(theme.diagnostics).toEqual([])
      expect(layout(theme)).toBeUndefined()
      expect(theme.slots.interlude.id).not.toBe(chapter.variantId)
    },
  )

  it("switches themes without carrying a factory background URL and restores its exact scoped choice", () => {
    const scope = perfectPairChapterScope(1)!
    const saved = structuredClone(scope)
    const other = resolveShowTheme({
      selection: { id: "birthday-spotlight", version: "1.1.0", overrides: {} },
      scope,
      role: "spectator",
    })
    expect(other.diagnostics).toEqual([])
    expect(other.definition.id).toBe("birthday-spotlight")
    expect(layout(other)).toBeUndefined()
    expect(resolveThemeBackdrop(other, "interlude").url).not.toBe(
      chapter.asset.url,
    )
    expect(layout(resolve({ scope }))).toBe(chapter)
    expect(scope).toEqual(saved)
  })

  it("honors the existing intentional card-variant precedence over a game-wide slot fill", () => {
    const theme = resolve({
      overrides: {
        slots: { interlude: { fill: { kind: "solid", color: "#234567" } } },
      },
    })
    expect(theme.slots.interlude.fill).toBeUndefined()
    expect(theme.slots.interlude.id).toBe(chapter.variantId)
    expect(layout(theme)).toBe(chapter)
  })

  it("preserves an explicit authored card image or fill after that template selection", () => {
    const theme = resolve()
    const image = {
      url: "/media/customer-photo.webp",
      fit: "contain" as const,
      position: "top" as const,
    }
    expect(resolveThemeBackdrop(theme, "interlude", image).url).toBe(image.url)
    expect(layout(theme, image)).toBeUndefined()
    const fill = { fill: { kind: "solid" as const, color: "#345678" } }
    expect(resolveThemeBackdrop(theme, "interlude", fill).fill).toEqual(
      fill.fill,
    )
    expect(layout(theme, fill)).toBeUndefined()
  })

  it("preserves actual treatment on the declared image and unclassified authored media", () => {
    const theme = resolve()
    expect(
      layout(theme, {
        url: chapter.asset.url,
        treatment: { autoContrast: true },
      }),
    ).toBeUndefined()
    expect(
      resolvePerfectPairChapterLayout({
        theme,
        slot: "interlude",
        backgroundUrl: chapter.asset.url,
        hasAuthoredMedia: true,
      }),
    ).toBeUndefined()
    expect(
      resolvePerfectPairChapterLayout({
        theme,
        slot: "interlude",
        backgroundUrl: chapter.asset.url,
        hasFillOrTreatment: true,
      }),
    ).toBeUndefined()
  })

  it("keeps a later card-level custom fill and independent screen instead of imposing chapter layout", () => {
    const scope = perfectPairChapterScope(1)!
    scope.overrides.slots!.interlude = {
      fill: { kind: "solid", color: "#345678" },
    }
    const custom = resolve({ scope })
    expect(custom.slots.interlude.fill).toEqual({
      kind: "solid",
      color: "#345678",
    })
    expect(layout(custom)).toBeUndefined()

    const independent = perfectPairChapterScope(1)!
    independent.overrides.slots!.interlude!.inheritance = "independent"
    expect(layout(resolve({ scope: independent }))).toBeUndefined()
  })

  it("uses effective role inheritance instead of stale raw custom media or fill", () => {
    const scope = perfectPairChapterScope(1)!
    scope.overrides.slots!.interlude = {
      variantId: chapter.variantId,
      mediaUrl: "/media/old-local.webp",
      fill: { kind: "solid", color: "#345678" },
      treatment: { autoContrast: true },
    }
    scope.overrides.roles = {
      player: { slots: { interlude: { inheritance: "inherited" } } },
    }
    const player = resolve({ scope, role: "player" })
    expect(player.slots.interlude.mediaUrl).toBeUndefined()
    expect(player.slots.interlude.fill).toBeUndefined()
    expect(player.slots.interlude.treatment).toBeUndefined()
    expect(layout(player)).toBe(chapter)
    expect(layout(resolve({ scope, role: "manager" }))).toBeUndefined()
  })

  it("preserves a permitted actual card media source, including a URL equal to the original", () => {
    const registry = registryWith((theme) => {
      theme.slots.interlude.customMedia = "background"
    })
    const scope = perfectPairChapterScope(1)!
    scope.overrides.slots!.interlude!.mediaUrl =
      "https://preview.tadazz.test" + chapter.asset.url
    const theme = resolve({ scope, registry })
    expect(theme.slots.interlude.mediaUrl).toBeTruthy()
    expect(layout(theme)).toBeUndefined()
  })

  it("does not treat a rejected raw media field as the actual painted source", () => {
    const scope = perfectPairChapterScope(1)!
    scope.overrides.slots!.interlude!.mediaUrl =
      "/tadazz-show/unregistered-customer.webp"
    const theme = resolve({ scope })
    expect(theme.diagnostics).toContainEqual({
      code: "disallowed-media",
      slot: "interlude",
    })
    expect(theme.slots.interlude.mediaUrl).toBeUndefined()
    expect(layout(theme)).toBe(chapter)
  })

  it("matches actual same-origin relative and absolute declared asset forms", () => {
    const theme = resolve()
    expect(
      resolvePerfectPairChapterLayout({
        theme,
        slot: "interlude",
        backgroundUrl: new URL(chapter.asset.url, documentUrl).href,
        assetBaseUrl: documentUrl,
      }),
    ).toBe(chapter)
    const registry = registryWith((definition) => {
      definition.assets.find((item) => item.id === chapter.asset.id)!.url =
        new URL(chapter.asset.url, documentUrl).href
    })
    const absolute = resolve({ registry })
    expect(
      resolvePerfectPairChapterLayout({
        theme: absolute,
        slot: "interlude",
        backgroundUrl: chapter.asset.url,
        assetBaseUrl: documentUrl,
      }),
    ).toBe(chapter)
  })

  it("does not infer an SSR origin or erase a foreign origin, query, or fragment", () => {
    const theme = resolve()
    expect(
      resolvePerfectPairChapterLayout({
        theme,
        slot: "interlude",
        backgroundUrl: new URL(chapter.asset.url, documentUrl).href,
      }),
    ).toBeUndefined()
    for (const backgroundUrl of [
      new URL(chapter.asset.url, "https://customer.example").href,
      chapter.asset.url + "?customer=1",
      chapter.asset.url + "#customer",
    ]) {
      expect(
        resolvePerfectPairChapterLayout({
          theme,
          slot: "interlude",
          backgroundUrl,
          assetBaseUrl: documentUrl,
        }),
      ).toBeUndefined()
    }
  })

  it.each(["sha256", "bytes", "url"] as const)(
    "requires exact declared artwork %s",
    (field) => {
      const registry = registryWith((theme) => {
        const asset = theme.assets.find((item) => item.id === chapter.asset.id)!
        if (field === "sha256") asset.sha256 = "0".repeat(64)
        if (field === "bytes") asset.bytes += 1
        if (field === "url") asset.url += "?changed=1"
      })
      expect(layout(resolve({ registry }))).toBeUndefined()
    },
  )

  it("does not apply fixed plaque geometry to an authored background element override", () => {
    const theme = resolve({
      overrides: { elements: { background: { opacity: 0.6 } } },
    })
    expect(theme.elements?.background?.opacity).toBe(0.6)
    expect(layout(theme)).toBeUndefined()
    const title = resolve({
      overrides: { elements: { title: { color: "#654321", fontSize: 92 } } },
    })
    expect(title.elements?.title).toMatchObject({
      color: "#654321",
      fontSize: 92,
    })
    expect(layout(title)).toBe(chapter)
  })
})
