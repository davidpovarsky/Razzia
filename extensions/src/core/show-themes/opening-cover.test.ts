import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { showThemeDefinitionSchema } from "./definition"
import {
  resolveOpeningCover,
  hasAuthoredOpeningBackground,
} from "./opening-cover"
import { openingCoverLayoutSchema } from "./opening-cover-schema"
import { ShowThemeRegistry, showThemeRegistry } from "./registry"
import { resolveShowTheme } from "./resolve"
import { ShowThemeScope } from "../../presentation/show-themes/context"
import { TadazzSceneTitleScreen } from "../../presentation/tadazz-show/native-scene-screens"
import type { SceneDescriptor } from "../../presentation/tadazz-show/presentation-scene"

const selection = { id: "perfect-pair", version: "1.1.0", overrides: {} }
const resolve = (overrides = {}) =>
  resolveShowTheme({
    selection: { ...selection, overrides },
    role: "manager",
  })

describe("versioned original-art opening covers", () => {
  it.each([
    "perfect-pair",
    "birthday-spotlight",
    "through-the-years",
    "the-big-12",
  ])(
    "%s resolves its declared opening while preserving the legacy version",
    (id) => {
      const theme = resolveShowTheme({
        selection: { id, version: "1.1.0", overrides: {} },
        role: "spectator",
      })
      const cover = resolveOpeningCover(theme)!
      expect(cover.themeId).toBe(id)
      expect(cover.themeVersion).toBe("1.1.0")
      expect(cover.url).toBe(
        `/tadazz-show/celebrations/${id}/1.1.0/opening.webp`,
      )
      const legacy = resolveShowTheme({
        selection: { id, version: "1.0.0", overrides: {} },
        role: "spectator",
      })
      expect(legacy.definition.version).toBe("1.0.0")
      expect(resolveOpeningCover(legacy)).toBeUndefined()
    },
  )

  it("preserves the default branded backdrop and identifies explicit image/fill treatments", () => {
    const theme = resolve()
    const { url } = resolveOpeningCover(theme)!
    expect(hasAuthoredOpeningBackground(theme, {})).toBe(false)
    expect(hasAuthoredOpeningBackground(theme, { backgroundUrl: url })).toBe(
      false,
    )
    expect(
      hasAuthoredOpeningBackground(theme, {
        backgroundUrl: "/media/personal.png",
      }),
    ).toBe(true)
    expect(
      hasAuthoredOpeningBackground(theme, {
        backgroundFill: { kind: "solid", color: "#124c59" },
      }),
    ).toBe(true)
    expect(
      hasAuthoredOpeningBackground(theme, {
        backgroundUrl: url,
        backgroundTreatment: { brightness: 0.8 },
      }),
    ).toBe(true)
    const legacy = resolveShowTheme({
      selection: { ...selection, version: "1.0.0" },
      role: "manager",
    })
    const legacyUrl = legacy.definition.assets.find(
      (a) => a.id === legacy.slots.opening.backgroundAssetId,
    )?.url
    expect(
      hasAuthoredOpeningBackground(legacy, { backgroundUrl: legacyUrl }),
    ).toBe(false)
  })

  it("honors background, fill, treatment and independent scene authoring", () => {
    const overrides = [
      { fill: { kind: "solid", color: "#123456" } },
      { treatment: { brightness: 0.6, blurPx: 2 } },
      { inheritance: "independent" },
    ]
    for (const opening of overrides) {
      expect(
        resolveOpeningCover(resolve({ slots: { opening } })),
        JSON.stringify(opening),
      ).toBeUndefined()
    }
    const cover = resolveOpeningCover(resolve())!
    expect(
      resolveOpeningCover(resolve(), { backgroundUrl: cover.url }),
    ).toEqual(cover)
    expect(
      resolveOpeningCover(resolve(), { backgroundUrl: "/media/authored.png" }),
    ).toBeUndefined()
    expect(
      resolveOpeningCover(resolve(), {
        backgroundFill: { kind: "solid", color: "#123456" },
      }),
    ).toBeUndefined()
    expect(
      resolveOpeningCover(resolve(), {
        backgroundTreatment: { brightness: 0.5 },
      }),
    ).toBeUndefined()
    expect(
      resolveOpeningCover(resolve(), { hasAuthoredMedia: true }),
    ).toBeUndefined()
  })

  it("preserves the declared custom-media policy and honors allowed uploaded backgrounds", () => {
    const original = showThemeRegistry.get(selection.id, selection.version)!
    const restricted = resolve({
      slots: { opening: { mediaUrl: "/media/custom.png" } },
    })
    expect(restricted.diagnostics).toContainEqual({
      code: "disallowed-media",
      slot: "opening",
    })
    expect(resolveOpeningCover(restricted)).toBeDefined()
    const allowed = structuredClone(original)
    allowed.slots.opening.customMedia = "background"
    const registry = new ShowThemeRegistry()
    registry.register(showThemeRegistry.classic())
    registry.register(allowed)
    const custom = resolveShowTheme({
      selection: {
        ...selection,
        overrides: { slots: { opening: { mediaUrl: "/media/custom.png" } } },
      },
      role: "manager",
      registry,
    })
    expect(custom.slots.opening.mediaUrl).toBe("/media/custom.png")
    expect(resolveOpeningCover(custom)).toBeUndefined()
  })

  it("resolves a newly installed declarative composition without theme-name special cases", () => {
    const original = showThemeRegistry.get(selection.id, selection.version)!
    const definition = showThemeDefinitionSchema.parse(
      JSON.parse(
        JSON.stringify(original).replaceAll(
          "perfect-pair",
          "another-celebration",
        ),
      ),
    )
    const registry = new ShowThemeRegistry()
    registry.register(showThemeRegistry.classic())
    registry.register(definition)
    const theme = resolveShowTheme({
      selection: {
        id: definition.id,
        version: definition.version,
        overrides: {},
      },
      role: "manager",
      registry,
    })
    expect(resolveOpeningCover(theme)?.themeId).toBe("another-celebration")
    expect(resolveOpeningCover(theme)?.layout).toEqual(
      resolveOpeningCover(resolve())?.layout,
    )
  })

  it("rejects cover text outside the stage and cover declarations on non-opening slots", () => {
    const { layout } = resolveOpeningCover(resolve())!
    expect(
      openingCoverLayoutSchema.safeParse({
        ...layout,
        title: { ...layout.title, x: 90, width: 20 },
      }).success,
    ).toBe(false)
    const definition = structuredClone(
      showThemeRegistry.get(selection.id, selection.version)!,
    )
    definition.slots.question.variants[0].openingCover = layout
    expect(showThemeDefinitionSchema.safeParse(definition).success).toBe(false)
    const missingBackground = structuredClone(
      showThemeRegistry.get(selection.id, selection.version)!,
    )
    delete missingBackground.slots.opening.variants[0].backgroundAssetId
    expect(showThemeDefinitionSchema.safeParse(missingBackground).success).toBe(
      false,
    )
  })
})

describe("native scene opening composition", () => {
  const render = (scene: SceneDescriptor, overrides = {}) =>
    renderToStaticMarkup(
      createElement(
        ShowThemeScope,
        { theme: resolve(overrides) },
        createElement(TadazzSceneTitleScreen, { scene }),
      ),
    )

  it("renders the authored title and subtitle as editable text in the declared artwork", () => {
    const html = render({
      kind: "opening",
      title: "חתונת משפחות כהן ולוי",
      subtitle: "Celebrating a very special evening",
    })
    expect(html).toContain('data-testid="theme-opening-cover"')
    expect(html).toContain('data-studio-element="title"')
    expect(html).toContain('data-studio-element="subtitle"')
    expect(html.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ")).toContain(
      "חתונת משפחות כהן ולוי",
    )
    expect(html).toContain("Celebrating a very special evening")
    expect(html).toContain("/perfect-pair/1.1.0/opening.webp")
    expect(html).not.toContain("/perfect-pair/1.1.0/poster.webp")
  })

  it.each([
    { background: { url: "/media/authored.png" } },
    { background: { fill: { kind: "solid" as const, color: "#123456" } } },
    { mediaUrl: "/media/intro.mp4", mediaType: "video" as const },
    { lottieUrl: "/media/intro.json" },
    { overlayAnimations: [{}] },
  ])("preserves authored scene media/background %j", (content) => {
    const html = render({
      kind: "opening",
      title: "Custom opening",
      ...content,
    })
    expect(html).not.toContain('data-testid="theme-opening-cover"')
    expect(html).toContain("Custom opening")
  })

  it("applies declared first-word hierarchy without restricting customer titles", () => {
    const multiword = render({
      kind: "opening",
      title: "A Different Celebration",
    })
    expect(multiword).toContain("tdz-opening-cover-title-leading")
    expect(multiword.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ")).toContain(
      "A Different Celebration",
    )
    const single = render({ kind: "opening", title: "שלום" })
    expect(single).not.toContain("tdz-opening-cover-title-leading")
    expect(single).toContain("שלום")
  })

  it("does not replace a closing scene or an explicitly independent opening", () => {
    expect(render({ kind: "closing", title: "Thank you" })).not.toContain(
      'data-testid="theme-opening-cover"',
    )
    expect(
      render(
        { kind: "opening", title: "Independent opening" },
        { slots: { opening: { inheritance: "independent" } } },
      ),
    ).not.toContain('data-testid="theme-opening-cover"')
  })
})
