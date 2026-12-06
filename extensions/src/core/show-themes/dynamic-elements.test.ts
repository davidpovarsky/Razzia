import { describe, expect, it } from "vitest"
import {
  allowedThemeElementStyle,
  collectThemeMediaUrls,
  createShowThemeRegistry,
  detachThemeMedia,
  resolveShowTheme,
  defaultEditableElements,
  resolveEditableElementPolicy,
  customThemeEffectSchema,
  THEME_ELEMENT_EFFECTS,
  showThemeDefinitionSchema,
  showThemeRegistry,
  themeEditableElementSchema,
  themeOverridesSchema,
} from "./index"
import { elementStyleCss } from "../../presentation/show-themes/element-style"

const id = "theme:trophy"
const family = showThemeRegistry.get("family-mixup", "1.1.0")!
const declaration = defaultEditableElements(family).find(
  (element) => element.id === id,
)!
describe("dynamic theme manifest and rendering contract", () => {
  it("preserves defaults and filters unsupported properties at runtime", () => {
    const selection = {
      id: family.id,
      version: family.version,
      overrides: {
        elements: {
          [id]: {
            imageUrl: "/media/new.png",
            effect: "float",
            color: "#123456",
            hidden: true,
          },
          "theme:unknown": { hidden: true },
        },
      },
    }
    const resolved = resolveShowTheme({ selection, role: "manager" })
    expect(resolved.elements?.[id]).toEqual({
      imageUrl: "/media/new.png",
      effect: "float",
      hidden: true,
    })
    expect(resolved.elements?.["theme:unknown"]).toBeUndefined()
    expect(
      resolveShowTheme({
        selection: { ...selection, overrides: {} },
        role: "manager",
      }).elements?.[id],
    ).toBeUndefined()
    expect(
      allowedThemeElementStyle(
        id,
        { effect: "float" },
        { ...declaration, effects: ["fade"] },
      ),
    ).toEqual({})
    expect(
      allowedThemeElementStyle("title", {
        hidden: true,
        imageUrl: "/media/new.png",
        color: "#123456",
      }),
    ).toEqual({ color: "#123456" })
  })
  it("validates arbitrary data-only decorations and refuses invalid assets and placement", () => {
    const newId = "theme:new-decoration"
    const asset = family.assets.find((asset) => asset.kind === "image")!
    const placement = {
      assetId: asset.id,
      slots: ["question"],
      x: 10,
      y: 15,
      width: 20,
      height: 25,
    }
    const added = { ...declaration, id: newId, placement }
    const definition = {
      ...family,
      editableElements: [...defaultEditableElements(family), added],
    }
    expect(showThemeDefinitionSchema.safeParse(definition).success).toBe(true)
    expect(
      showThemeDefinitionSchema.safeParse({
        ...definition,
        editableElements: [
          { ...added, placement: { ...placement, assetId: "missing" } },
        ],
      }).success,
    ).toBe(false)
    expect(
      themeEditableElementSchema.safeParse({
        ...added,
        placement: { ...placement, x: 90 },
      }).success,
    ).toBe(false)
    expect(
      themeEditableElementSchema.safeParse({ ...added, effects: undefined })
        .success,
    ).toBe(false)
    expect(
      createShowThemeRegistry().get(family.id, family.version),
    ).toBeDefined()
  })
  it("collects and detaches replaced images while preserving other overrides", () => {
    const overrides = themeOverridesSchema.parse({
      elements: { [id]: { imageUrl: "/media/new.png", effect: "fade" } },
      roles: {
        spectator: { elements: { [id]: { imageUrl: "/media/other.png" } } },
      },
    })
    expect(collectThemeMediaUrls(overrides)).toEqual([
      "/media/new.png",
      "/media/other.png",
    ])
    const detached = detachThemeMedia(overrides, "/media/new.png")
    expect(detached.elements?.[id]).toEqual({ effect: "fade" })
    expect(collectThemeMediaUrls(detached)).toEqual(["/media/other.png"])
    expect(collectThemeMediaUrls(overrides)).toHaveLength(2)
  })
  it("generates scoped bounded effects and geometry, respecting reduced motion", () => {
    const css = elementStyleCss("one", {
      [id]: { rotation: 12, hidden: true, opacity: 0.5, effect: "float" },
    })
    expect(css).toContain(
      '[data-studio-theme-scope="one"] :is([data-theme-element="theme:trophy"],[data-studio-element="theme:trophy"])',
    )
    expect(css).toContain("rotate:12deg!important")
    expect(css).toContain("visibility:hidden!important")
    expect(css).toContain("tadazz-editable-float")
    expect(css).toContain("prefers-reduced-motion:reduce")
    expect(css).toContain('data-scene-paused="true"')
    expect(
      themeOverridesSchema.safeParse({
        elements: { [id]: { imageUrl: "javascript:alert(1)" } },
      }).success,
    ).toBe(false)
  })
})

describe("published editable policy and shared native effects", () => {
  const custom = customThemeEffectSchema.parse({
    id: "custom-spin",
    label: { en: "Spin and fade" },
    durationMs: 1200,
    easing: "ease-out",
    loop: false,
    from: { rotation: -90, opacity: 0, scale: 0.5 },
    to: {},
  })
  const policy = [
    {
      ...declaration,
      effects: [...THEME_ELEMENT_EFFECTS, custom.id],
      customEffects: [custom],
      defaultEffect: custom.id,
    },
  ]
  const selection = {
    id: family.id,
    version: family.version,
    overrides: {
      elements: {
        [id]: {
          imageUrl: "/media/alternate.png",
          effect: "slide-up",
          effectDurationMs: 1500,
        },
      },
    },
  }
  it("keeps trusted base immutable and author defaults separate from game overrides", () => {
    const resolved = resolveShowTheme({
      selection,
      role: "manager",
      editableElements: policy,
    })
    expect(resolved.definition).toBe(family)
    expect(resolved.diagnostics).toEqual([])
    expect(resolved.elements?.[id]).toMatchObject({
      effect: "slide-up",
      effectDurationMs: 1500,
    })
    const locked = resolveShowTheme({
      selection,
      role: "manager",
      editableElements: [{ ...policy[0], locked: true }],
    })
    expect(locked.elements?.[id]).toEqual({ effect: custom.id })
    expect(locked.editableElements?.[0].locked).toBe(true)
    const css = elementStyleCss(
      "locked",
      locked.elements,
      locked.editableElements,
    )
    expect(css).toContain("tadazz-editable-locked-0 1200ms")
    expect(css).toContain("rotate(-90deg)")
    expect(css).toContain("scale(0.5)")
    const nativeCss = elementStyleCss(
      "native",
      resolved.elements,
      resolved.editableElements,
    )
    expect(nativeCss).toContain("tadaEntranceSlideUp 1500ms")
  })
  it("rejects forged native bindings, unsupported properties and CSS injection", () => {
    expect(() =>
      resolveEditableElementPolicy(family, [
        { ...policy[0], id: "theme:forged" },
      ]),
    ).toThrow()
    expect(() =>
      resolveEditableElementPolicy(family, [
        { ...policy[0], properties: ["color"] },
      ]),
    ).toThrow()
    expect(
      customThemeEffectSchema.safeParse({ ...custom, easing: "x;display:none" })
        .success,
    ).toBe(false)
    expect(
      themeEditableElementSchema.safeParse({
        ...policy[0],
        effects: ["custom-unknown"],
      }).success,
    ).toBe(false)
  })
  it("allows a bounded account image default and verifies its exclusive asset source", () => {
    const data = {
      id: "theme:photo",
      label: { en: "Photo" },
      properties: ["imageUrl"],
      placement: {
        imageUrl: "/media/photo.png",
        slots: ["question"],
        x: 10,
        y: 10,
        width: 20,
        height: 20,
      },
    }
    expect(resolveEditableElementPolicy(family, [data])).toHaveLength(1)
    expect(() =>
      resolveEditableElementPolicy(family, [
        {
          ...data,
          placement: {
            ...data.placement,
            imageUrl: "https://external.example/x.png",
          },
        },
      ]),
    ).toThrow()
    expect(() =>
      resolveEditableElementPolicy(family, [
        {
          ...data,
          placement: { ...data.placement, assetId: family.assets[0].id },
        },
      ]),
    ).toThrow()
  })
})
