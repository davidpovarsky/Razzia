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
  type ShowThemeSlotId,
  type ThemeOverrides,
} from "../../core/show-themes/selection"
import {
  themeSlotForSceneKind,
  themeSlotForStageScene,
} from "../show-themes/scene"
import {
  resolveInstructionBackdrop,
  type InstructionBackdropData,
} from "./instruction-backdrop"

const selection = { id: "perfect-pair", version: "1.1.0", overrides: {} }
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

/** Real resolved backdrop fields forwarded by the native stage adapter. */
function nativeData(
  theme: ResolvedShowTheme,
  slot: ShowThemeSlotId,
  authored?: Parameters<typeof resolveThemeBackdrop>[2],
): InstructionBackdropData {
  const backdrop = resolveThemeBackdrop(theme, slot, authored)
  return {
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

describe("Perfect Pair instruction backdrop ownership", () => {
  it.each(["1.0.0", "1.1.0"])(
    "uses original cream when the %s adapter forwards its declared default URL",
    (version) => {
      const theme = resolve({}, { version })
      expect(theme.definition.version).toBe(version)
      expect(theme.diagnostics).toEqual([])
      for (const visualSlot of ["lobby", "interlude"] as const) {
        const data = nativeData(theme, visualSlot)
        expect(data.backgroundUrl).toBeTruthy()
        expect(resolveInstructionBackdrop({ theme, data, visualSlot })).toEqual(
          { useOriginalBackdrop: true, headingInk: "#123923" },
        )
      }
    },
  )

  it("uses the real stage slot and respects an explicit authored animation slot", () => {
    const lobby = themeSlotForStageScene("phone-instructions")
    const interlude = themeSlotForSceneKind("animation")
    expect(lobby).toBe("lobby")
    expect(interlude).toBe("interlude")
    const theme = resolve({
      slots: {
        interlude: { fill: { kind: "solid", color: "#123456" } },
      },
    })
    expect(
      resolveInstructionBackdrop({ theme, data: nativeData(theme, lobby) })
        .useOriginalBackdrop,
    ).toBe(true)
    expect(
      resolveInstructionBackdrop({
        theme,
        data: nativeData(theme, interlude),
        visualSlot: interlude,
      }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("recognizes the same declared asset after same-origin URL resolution", () => {
    const theme = resolve()
    const data = nativeData(theme, "lobby")
    data.backgroundUrl = new URL(data.backgroundUrl!, documentUrl).href
    expect(
      resolveInstructionBackdrop({
        theme,
        data,
        assetBaseUrl: documentUrl,
      }).useOriginalBackdrop,
    ).toBe(true)
    // Without an actual origin, SSR must not guess that an absolute URL is local.
    expect(
      resolveInstructionBackdrop({ theme, data }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("also recognizes a relative data URL when the declared asset is absolute", () => {
    let relative = ""
    const registry = registryWith((definition) => {
      const visual = definition.slots.lobby.variants.find(
        (item) => item.id === definition.slots.lobby.defaultVariantId,
      )!
      const asset = definition.assets.find(
        (item) => item.id === visual.backgroundAssetId,
      )!
      relative = asset.url
      asset.url = new URL(asset.url, documentUrl).href
    })
    const theme = resolve({}, { registry })
    expect(
      resolveInstructionBackdrop({
        theme,
        data: { ...nativeData(theme, "lobby"), backgroundUrl: relative },
        assetBaseUrl: documentUrl,
      }).useOriginalBackdrop,
    ).toBe(true)
  })

  it("preserves a foreign-origin image or a distinct query even on the same path", () => {
    const theme = resolve()
    const original = nativeData(theme, "lobby")
    const path = original.backgroundUrl!
    for (const backgroundUrl of [
      new URL(path, "https://customer.example").href,
      new URL(path + "?variant=customer", documentUrl).href,
      new URL(path + "#customer", documentUrl).href,
    ]) {
      expect(
        resolveInstructionBackdrop({
          theme,
          data: { ...original, backgroundUrl },
          assetBaseUrl: documentUrl,
        }).useOriginalBackdrop,
      ).toBe(false)
    }
  })

  it("preserves a real authored card image resolved by the native pipeline", () => {
    const theme = resolve()
    const data = nativeData(theme, "lobby", {
      url: "/media/customer-instructions.webp",
      fit: "contain",
      position: "top",
      overlayOpacity: 0.2,
    })
    expect(data.backgroundUrl).toBe("/media/customer-instructions.webp")
    expect(resolveInstructionBackdrop({ theme, data })).toEqual({
      useOriginalBackdrop: false,
      headingInk: theme.definition.tokens.foreground,
    })
  })

  it.each([
    { kind: "solid", color: "#173d29" },
    {
      kind: "linear-gradient",
      from: "#173d29",
      to: "#102e58",
      angle: 125,
    },
  ] as const)("preserves an authored $kind fill and its treatment", (fill) => {
    const theme = resolve()
    const data = nativeData(theme, "lobby", {
      fill,
      treatment: { autoContrast: true, brightness: 0.8 },
    })
    expect(data.backgroundUrl).toBeUndefined()
    expect(data.backgroundFill).toEqual(fill)
    expect(resolveInstructionBackdrop({ theme, data })).toEqual({
      useOriginalBackdrop: false,
      headingInk: theme.definition.tokens.foreground,
    })
  })

  it.each([
    { backgroundTreatment: { brightness: 0.6, blurPx: 2 } },
    { backgroundTreatment: { autoContrast: true } },
    { backgroundTreatment: {} },
    { backgroundFit: "contain" },
    { backgroundPosition: "top" },
    { backgroundOverlayOpacity: 0.3 },
  ] as const)(
    "does not hide explicit presentation changes on the default image: %j",
    (patch) => {
      const theme = resolve()
      const data = { ...nativeData(theme, "lobby"), ...patch }
      expect(
        resolveInstructionBackdrop({ theme, data }).useOriginalBackdrop,
      ).toBe(false)
    },
  )

  it("honors resolved slot treatment even before adapter data is supplied", () => {
    const theme = resolve({
      slots: { lobby: { treatment: { brightness: 0.7 } } },
    })
    expect(theme.slots.lobby.treatment).toEqual({ brightness: 0.7 })
    expect(resolveInstructionBackdrop({ theme }).useOriginalBackdrop).toBe(
      false,
    )
  })

  it("respects permitted custom media but ignores rejected raw overrides", () => {
    const overrides: ThemeOverrides = {
      slots: { lobby: { mediaUrl: "/media/personal.webp" } },
    }
    const rejected = resolve(overrides)
    expect(rejected.diagnostics).toContainEqual({
      code: "disallowed-media",
      slot: "lobby",
    })
    expect(
      resolveInstructionBackdrop({
        theme: rejected,
        data: nativeData(rejected, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(true)
    const registry = registryWith((definition) => {
      definition.slots.lobby.customMedia = "background"
    })
    const accepted = resolve(overrides, { registry })
    expect(accepted.slots.lobby.mediaUrl).toBe("/media/personal.webp")
    expect(
      resolveInstructionBackdrop({
        theme: accepted,
        data: nativeData(accepted, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("uses effective role/scope inheritance instead of stale saved authoring", () => {
    const scope = updateScopedTheme(undefined, selection, {
      slots: {
        lobby: {
          fill: { kind: "solid", color: "#123456" },
          treatment: { autoContrast: true },
        },
      },
      roles: {
        player: { slots: { lobby: { inheritance: "inherited" } } },
      },
    })
    const manager = resolve({}, { scope, role: "manager" })
    const player = resolve({}, { scope, role: "player" })
    expect(
      resolveInstructionBackdrop({
        theme: manager,
        data: nativeData(manager, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(false)
    expect(nativeData(player, "lobby").backgroundFill).toBeUndefined()
    expect(
      resolveInstructionBackdrop({
        theme: player,
        data: nativeData(player, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(true)
  })

  it("does not put original cream back onto an explicitly independent screen", () => {
    const theme = resolve({
      slots: { lobby: { inheritance: "independent" } },
    })
    const data = nativeData(theme, "lobby")
    expect(data.backgroundUrl).toBeUndefined()
    expect(
      resolveInstructionBackdrop({ theme, data }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("keeps a selected declared alternate backdrop instead of covering it", () => {
    const variantId = "perfect-pair.lobby.authored-variant"
    const registry = registryWith((definition) => {
      const original = definition.slots.lobby.variants[0]
      definition.slots.lobby.variants.push({
        ...original,
        id: variantId,
        backgroundAssetId: definition.posterAssetId,
      })
    })
    const theme = resolve({ slots: { lobby: { variantId } } }, { registry })
    const data = nativeData(theme, "lobby")
    expect(data.backgroundUrl).toContain("/perfect-pair/1.1.0/poster.webp")
    expect(
      resolveInstructionBackdrop({ theme, data }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("does not mistake a variant with the unchanged background for a new source", () => {
    const variantId = "perfect-pair.lobby.same-backdrop"
    const registry = registryWith((definition) => {
      definition.slots.lobby.variants.push({
        ...definition.slots.lobby.variants[0],
        id: variantId,
      })
    })
    const theme = resolve({ slots: { lobby: { variantId } } }, { registry })
    expect(
      resolveInstructionBackdrop({
        theme,
        data: nativeData(theme, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(true)
  })

  it("preserves resolved background element styling without treating title ink as a backdrop", () => {
    const background = resolve({
      elements: { background: { backgroundColor: "#123456", opacity: 0.6 } },
    })
    expect(
      resolveInstructionBackdrop({
        theme: background,
        data: nativeData(background, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(false)
    const title = resolve({ elements: { title: { color: "#654321" } } })
    expect(title.elements?.title?.color).toBe("#654321")
    expect(
      resolveInstructionBackdrop({
        theme: title,
        data: nativeData(title, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(true)
  })

  it("does not retain Perfect Pair decoration after switching themes", () => {
    const theme = resolveShowTheme({
      selection: { id: "birthday-spotlight", version: "1.1.0", overrides: {} },
      role: "spectator",
    })
    expect(
      resolveInstructionBackdrop({
        theme,
        data: nativeData(theme, "lobby"),
      }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("supports a standalone default while preserving unclassified authored media", () => {
    expect(resolveInstructionBackdrop({})).toEqual({
      useOriginalBackdrop: true,
      headingInk: "#123923",
    })
    expect(
      resolveInstructionBackdrop({
        data: { backgroundUrl: "/media/standalone.webp" },
      }).useOriginalBackdrop,
    ).toBe(false)
  })

  it("does not mutate resolved theme choices or native data", () => {
    const theme = resolve({
      slots: { lobby: { treatment: { autoContrast: true } } },
    })
    const data = nativeData(theme, "lobby")
    const before = structuredClone({ theme, data })
    resolveInstructionBackdrop({ theme, data, assetBaseUrl: documentUrl })
    expect({ theme, data }).toEqual(before)
  })
})
