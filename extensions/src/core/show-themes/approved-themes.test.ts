import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { canonicalJson, sha256 } from "../show-library/digest"
import legacy from "./legacy-theme-definition-hashes.json" with { type: "json" }
import deployed from "./deployed-theme-definition-hashes-20261206.json" with { type: "json" }
import { celebrationGames } from "../show-library/celebration-games"
import { SHOW_THEME_LOCALES, showThemeDefinitionSchema } from "./definition"
import { ShowThemeRegistry, showThemeRegistry } from "./registry"
import { resolveShowTheme } from "./resolve"
import {
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_ROLES,
  SHOW_THEME_SLOTS,
} from "./selection"

// Independent acceptance list: only these six references received new artwork.
const families = [
  "royal-quiz",
  "neon-arcade",
  "retro-tv",
  "magic-storybook",
  "sports-arena",
  "mystery-noir",
] as const

describe("approved image-based theme revisions", () => {
  it("preserves every canonical legacy definition and every existing version pin", () => {
    // Captured read-only at 711c64cb, before creating any revised definitions.
    expect(Object.keys(legacy.hashes)).toHaveLength(20)
    const actual = Object.fromEntries(
      showThemeRegistry
        .list()
        .filter((theme) => theme.version === "1.0.0")
        .map((theme) => [
          `${theme.id}@${theme.version}`,
          sha256(canonicalJson(theme)),
        ]),
    )
    // Pin every definition already running in the 6 December production release.
    // New themes may add identities but may not change existing hashes.
    expect(Object.keys(deployed.hashes)).toHaveLength(25)
    const existing = Object.fromEntries(
      Object.entries(actual).filter(([key]) => key in deployed.hashes),
    )
    // a012c7317 removed the private event label from seven provenance
    // fields. The original digest remains the immutable reference; verify
    // the exact redaction independently rather than bless a changed digest.
    const family = structuredClone(
      showThemeRegistry.get("family-mixup", "1.0.0")!,
    )
    const redacted =
      "Approved reusable family-event artwork; isolated object crop, alpha mask and WebP conversion. Background, titles, scores and winner remain native."
    const original =
      "Approved Freund Family Files artwork; isolated object crop, alpha mask and WebP conversion. Background, titles, scores and winner remain native."
    const changed = family.assets.filter(
      (asset) => asset.provenance === redacted,
    )
    expect(changed).toHaveLength(7)
    for (const asset of changed) asset.provenance = original
    expect(sha256(canonicalJson(family))).toBe(
      deployed.hashes["family-mixup@1.0.0"],
    )
    expect(existing).toEqual({
      ...deployed.hashes,
      "family-mixup@1.0.0":
        "136b0b4fcf076710decee22f4e9144a35f2b1b22546795d0c82e16c61a4b3a6a",
    })
    const additions = Object.keys(actual).filter(
      (key) => !(key in deployed.hashes),
    )
    expect(additions).toEqual(
      expect.arrayContaining(
        celebrationGames.map((game) => game.id + "@1.0.0"),
      ),
    )
    const latest = showThemeRegistry.listLatest()
    expect(new Set(latest.map((theme) => theme.id)).size).toBe(latest.length)
    for (const id of ["family-mixup", ...families])
      expect(showThemeRegistry.get(id, "1.1.0")).toBeDefined()
  })

  it.each(families)(
    "%s resolves its exact new pin with complete slots, localizations and verified artwork",
    (id) => {
      const theme = showThemeRegistry.get(id, "1.1.0")!
      const previous = showThemeRegistry.get(id, "1.0.0")!
      expect(showThemeDefinitionSchema.safeParse(theme).success).toBe(true)
      expect(Object.isFrozen(theme)).toBe(true)
      expect(theme.kind).toBe("code-backed")
      expect(theme.rendererId).toBe("tadazz-original-stage")
      expect(theme.capabilities.reducedMotion).toBe("same-theme-static")
      expect(Object.keys(theme.slots).sort()).toEqual(
        [...SHOW_THEME_SLOTS].sort(),
      )
      expect(Object.keys(theme.audioEvents).sort()).toEqual(
        [...SHOW_THEME_AUDIO_EVENTS].sort(),
      )
      expect(theme.audioEvents).toEqual(previous.audioEvents)
      expect(theme.choreographyCues).toEqual(previous.choreographyCues)
      expect(theme.assets.filter((asset) => asset.kind === "audio")).toEqual(
        previous.assets.filter((asset) => asset.kind === "audio"),
      )
      for (const locale of SHOW_THEME_LOCALES) {
        expect(
          theme.localizations?.[locale]?.[theme.nameKey]?.trim(),
          locale,
        ).toBeTruthy()
        expect(
          theme.localizations?.[locale]?.[theme.descriptionKey]?.trim(),
          locale,
        ).toBeTruthy()
      }
      const artwork = theme.assets.filter((asset) =>
        asset.id.startsWith(`${id}.approved.`),
      )
      expect(artwork.map((asset) => asset.id)).toEqual([
        `${id}.approved.backdrop`,
        `${id}.approved.poster`,
      ])
      for (const asset of artwork) {
        expect(asset.url).toMatch(
          new RegExp(
            `^/tadazz-show/originals/${id}/1\\.1\\.0/(backdrop|poster)\\.webp$`,
            "u",
          ),
        )
        const bytes = readFileSync(
          join(
            import.meta.dirname,
            "../../../../packages/web/public",
            asset.url,
          ),
        )
        expect(bytes.byteLength, asset.url).toBe(asset.bytes)
        expect(
          createHash("sha256").update(bytes).digest("hex"),
          asset.url,
        ).toBe(asset.sha256)
      }
      expect(theme.posterAssetId).toBe(`${id}.approved.poster`)
      expect(theme.adapterAssets.showBackdrop).toBe(`${id}.approved.backdrop`)
      expect(theme.adapterAssets.questionBackdrop).toBe(
        `${id}.approved.backdrop`,
      )
      for (const role of SHOW_THEME_ROLES) {
        const resolved = resolveShowTheme({
          selection: { id, version: "1.1.0", overrides: {} },
          role,
        })
        expect(resolved.definition.version).toBe("1.1.0")
        expect(resolved.diagnostics).toEqual([])
        const old = resolveShowTheme({
          selection: { id, version: "1.0.0", overrides: {} },
          role,
        })
        expect(old.definition).toBe(previous)
        expect(old.diagnostics).toEqual([])
      }
    },
  )

  it("rejects future or foreign executable revisions while choosing latest numeric versions", () => {
    const original = showThemeRegistry.get("royal-quiz", "1.1.0")!
    for (const mutation of [
      { version: "1.2.0" },
      { id: "unapproved-family" },
      { kind: "declarative" },
    ]) {
      expect(
        showThemeDefinitionSchema.safeParse({
          ...structuredClone(original),
          ...mutation,
        }).success,
      ).toBe(false)
    }
    const registry = new ShowThemeRegistry()
    for (const version of ["1.9.0", "2.0.0", "1.10.0"]) {
      registry.register({
        ...structuredClone(showThemeRegistry.classic()),
        version,
      })
    }
    expect(registry.listLatest().map((theme) => theme.version)).toEqual([
      "2.0.0",
    ])
    expect(registry.list()).toHaveLength(3)
    expect(registry.get("tadazz-classic", "1.9.0")?.version).toBe("1.9.0")
  })
})
