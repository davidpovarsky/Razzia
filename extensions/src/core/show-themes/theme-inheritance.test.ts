import { describe, expect, it } from "vitest"
import { showThemeDefinitionSchema } from "./definition"
import { showThemeRegistry } from "./registry"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
  themeSlotAsset,
} from "./resolve"
import {
  SHOW_THEME_ROLES,
  SHOW_THEME_SLOTS,
  updateScopedTheme,
  savedThemeScope,
  themeOverridesSchema,
  type ThemeOverrides,
} from "./selection"

const family = { id: "family-mixup", version: "1.1.0", overrides: {} }
const bright = "/tadazz-show/family-mixup/stage-bright.webp"
const celebration = "/tadazz-show/family-mixup/stage-finale.webp"

describe("theme visual inheritance", () => {
  it("defaults every slot in every bundled theme to inherited without rewriting manifests", () => {
    for (const definition of showThemeRegistry.list()) {
      for (const role of SHOW_THEME_ROLES) {
        const theme = resolveShowTheme({
          selection: {
            id: definition.id,
            version: definition.version,
            overrides: {},
          },
          role,
        })
        expect(theme.diagnostics).toEqual([])
        for (const slot of SHOW_THEME_SLOTS) {
          expect(theme.slots[slot].inheritance).toBe("inherited")
        }
      }
    }
  })

  it("fixes the legacy Family default without changing its stored revision", () => {
    const theme = resolveShowTheme({
      selection: { ...family, version: "1.0.0" },
      role: "manager",
    })
    expect(theme.definition.version).toBe("1.0.0")
    expect(theme.diagnostics).toEqual([])
    expect(resolveThemeBackdrop(theme, "leaderboard").url).toBe(bright)
    expect(resolveThemeBackdrop(theme, "closing").url).toBe(bright)
    expect(theme.slots.leaderboard.inheritance).toBe("inherited")
  })

  it("uses the same Family backdrop for new leaderboard, closing and interlude screens", () => {
    const theme = resolveShowTheme({ selection: family, role: "manager" })
    for (const slot of [
      "leaderboard",
      "closing",
      "interlude",
      "question",
      "resultsReveal",
    ] as const) {
      expect(resolveThemeBackdrop(theme, slot).url).toBe(bright)
      expect(theme.slots[slot].surfaceTone).toBe("light")
    }
  })

  it("admits a declared celebration variant without interpreting titles or changing audio", () => {
    const defaultTheme = resolveShowTheme({
      selection: family,
      role: "manager",
    })
    const scope = updateScopedTheme(undefined, family, {
      slots: {
        leaderboard: { variantId: "family-mixup.leaderboard.celebration" },
      },
    })
    const theme = resolveShowTheme({
      selection: family,
      scope,
      role: "manager",
    })
    expect(theme.slots.leaderboard).toMatchObject({
      inheritance: "extended",
      surfaceTone: "dark",
    })
    expect(resolveThemeBackdrop(theme, "leaderboard").url).toBe(celebration)
    expect(theme.audio).toEqual(defaultTheme.audio)
    expect(theme.slots.question.inheritance).toBe("inherited")
  })

  it("requires an explicit independent flag and never falls back to another theme backdrop", () => {
    const scope = updateScopedTheme(undefined, family, {
      slots: { closing: { inheritance: "independent" } },
    })
    const theme = resolveShowTheme({
      selection: family,
      scope,
      role: "manager",
    })
    expect(theme.slots.closing.inheritance).toBe("independent")
    expect(
      themeSlotAsset(theme, "closing", "backgroundAssetId"),
    ).toBeUndefined()
    expect(resolveThemeBackdrop(theme, "closing").url).toBeUndefined()
    expect(
      resolveThemeBackdrop(theme, "closing", { url: "/media/standalone.png" })
        .url,
    ).toBe("/media/standalone.png")
    expect(resolveThemeBackdrop(theme, "question").url).toBe(bright)
  })

  it("preserves a historical explicitly authored image; explicit inherited suppresses it", () => {
    const theme = resolveShowTheme({ selection: family, role: "manager" })
    const authored = { url: "/media/legacy.png", fit: "contain" as const }
    expect(resolveThemeBackdrop(theme, "question", authored).url).toBe(
      authored.url,
    )
    const scope = updateScopedTheme(undefined, family, {
      slots: { question: { inheritance: "inherited" } },
    })
    expect(
      resolveThemeBackdrop(
        resolveShowTheme({ selection: family, scope, role: "manager" }),
        "question",
        authored,
      ).url,
    ).toBe(bright)
  })

  it("keeps mode scoped by theme version, role and local card, and preserves history", () => {
    const show = {
      ...family,
      overrides: { slots: { question: { inheritance: "extended" as const } } },
    }
    const overrides: ThemeOverrides = {
      slots: { question: { inheritance: "independent" } },
      roles: { player: { slots: { question: { inheritance: "inherited" } } } },
    }
    const scope = updateScopedTheme(undefined, family, overrides)
    const serialized: unknown = JSON.parse(JSON.stringify(scope))
    expect(
      resolveShowTheme({ selection: show, scope: serialized, role: "manager" })
        .slots.question.inheritance,
    ).toBe("independent")
    expect(
      resolveShowTheme({ selection: show, scope: serialized, role: "player" })
        .slots.question.inheritance,
    ).toBe("inherited")
    const other = { id: "tadazz-classic", version: "1.0.0" }
    const moved = updateScopedTheme(scope, other, {})
    expect(savedThemeScope(moved, family)).toEqual(overrides)
    expect(
      resolveShowTheme({
        selection: { ...other, overrides: {} },
        scope: moved,
        role: "manager",
      }).slots.question.inheritance,
    ).toBe("inherited")
  })

  it("keeps valid saved scopes dormant without blocking another selected theme", () => {
    const scope = updateScopedTheme(undefined, family, {
      slots: {
        question: {
          inheritance: "independent",
          fill: { kind: "solid", color: "#123456" },
        },
      },
    })
    const before = structuredClone(scope)
    const royal = { id: "royal-quiz", version: "1.1.0", overrides: {} }
    for (const role of SHOW_THEME_ROLES) {
      const theme = resolveShowTheme({ selection: royal, scope, role })
      expect(theme.definition.id).toBe(royal.id)
      expect(theme.diagnostics).toEqual([])
      expect(theme.scopeOverrides).toEqual({})
      expect(theme.slots.question.inheritance).toBe("inherited")
      expect(theme.slots.question.fill).toBeUndefined()
      const restored = resolveShowTheme({ selection: family, scope, role })
      expect(restored.diagnostics).toEqual([])
      expect(restored.slots.question).toMatchObject({
        inheritance: "independent",
        fill: { kind: "solid", color: "#123456" },
      })
    }
    expect(scope).toEqual(before)
  })

  it("keeps malformed scopes and missing selected theme versions diagnostic", () => {
    const malformed = {
      themeId: family.id,
      themeVersion: family.version,
      overrides: { slots: { question: { inheritance: "invalid" } } },
    }
    expect(
      resolveShowTheme({ selection: family, scope: malformed, role: "manager" })
        .diagnostics,
    ).toContainEqual({ code: "incompatible-scope" })
    const scope = updateScopedTheme(undefined, family, {})
    const missing = resolveShowTheme({
      selection: { ...family, version: "99.0.0" },
      scope,
      role: "manager",
    })
    expect(missing.diagnostics).toContainEqual({ code: "unknown-theme" })
    expect(missing.diagnostics).toContainEqual({ code: "incompatible-scope" })
  })

  it("rejects unknown modes and does not grant cross-theme override authority", () => {
    expect(
      themeOverridesSchema.safeParse({
        slots: { closing: { inheritance: "anything" } },
      }).success,
    ).toBe(false)
    const foreign = updateScopedTheme(
      undefined,
      { id: "tadazz-classic", version: "1.0.0" },
      { slots: { closing: { inheritance: "independent" } } },
    )
    expect(
      resolveShowTheme({ selection: family, scope: foreign, role: "manager" })
        .slots.closing.inheritance,
    ).toBe("inherited")
    const manifest = structuredClone(
      showThemeRegistry.get(family.id, family.version)!,
    )
    manifest.slots.closing.variants[0].inheritance = "invalid" as never
    expect(showThemeDefinitionSchema.safeParse(manifest).success).toBe(false)
  })
})
