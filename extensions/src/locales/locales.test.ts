import { describe, expect, it } from "vitest"
import { EXTENSION_LOCALES, SUPPORTED_EXTENSION_LANGUAGES } from "./index"

type FlatDict = Record<string, string>

const flatten = (obj: Record<string, unknown>, prefix = ""): FlatDict => {
  const result: FlatDict = {}

  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key

    if (typeof value === "object" && value !== null) {
      Object.assign(result, flatten(value as Record<string, unknown>, fullKey))
    } else if (typeof value === "string") {
      result[fullKey] = value
    }
  }

  return result
}

describe("extensions/locales parity", () => {
  const referenceKeys = Object.keys(flatten(EXTENSION_LOCALES.en)).sort()

  it("preserves the eight existing languages and adds Hebrew", () => {
    expect(SUPPORTED_EXTENSION_LANGUAGES).toHaveLength(9)
    expect(SUPPORTED_EXTENSION_LANGUAGES).toContain("he")
    expect(Object.keys(EXTENSION_LOCALES).sort()).toEqual(
      [...SUPPORTED_EXTENSION_LANGUAGES].sort(),
    )
  })

  it("reference English dictionary has keys across all sections", () => {
    expect(referenceKeys.length).toBeGreaterThan(30)
    expect(referenceKeys).toContain("tabs.leaderboard")
    expect(referenceKeys).toContain("teams.enableTeams")
    expect(referenceKeys).toContain("audio.cuesTitle")
    expect(referenceKeys).toContain("visuals.revealTitle")
    expect(referenceKeys).toContain("interludes.interludeTitle")
    expect(referenceKeys).toContain("conflict.title")
    expect(referenceKeys).toContain("errors.everyNRequired")
    expect(referenceKeys).toContain("host.openDisplay")
    expect(referenceKeys).toContain("host.nextScreen")
    expect(referenceKeys).toContain("host.previousScreen")
    expect(referenceKeys).toContain("host.history")
    expect(referenceKeys).toContain("host.endTimer")
    expect(referenceKeys).toContain("host.skipQuestion")
    expect(referenceKeys).toEqual(
      expect.arrayContaining([
        "roster.phoneInviteOnlyDesc",
        "roster.saving",
        "roster.saved",
        "roster.removeTitle",
        "roster.removeDescription",
        "roster.removeError",
        "roster.colActions",
      ]),
    )
  })

  it("preserves question-export labels and interpolation in every language", () => {
    const names = [
      "button",
      "scope",
      "selected",
      "game",
      "description",
      "summary",
      "excluded",
      "media",
      "settings",
      "type",
      "invalid",
      "download",
      "error",
      "limit",
    ]
    const prefix = "studio.questionImport.export."

    for (const lang of SUPPORTED_EXTENSION_LANGUAGES) {
      const dictionary = flatten(EXTENSION_LOCALES[lang])
      expect(
        Object.keys(dictionary)
          .filter((key) => key.startsWith(prefix))
          .sort(),
        lang,
      ).toEqual(names.map((name) => prefix + name).sort())

      for (const name of names) {
        const key = prefix + name
        const value = dictionary[key]
        expect(value.trim(), `${lang}:${key}`).not.toBe("")
        expect(value, `${lang}:${key}`).not.toContain(prefix)
        const bindings = [...value.matchAll(/\{\{([^}]+)\}\}/gu)]
          .map((match) => match[1])
          .sort()
        const countBindings = ["excluded", "download", "limit"].includes(name)
          ? ["count"]
          : []
        const expected = name === "summary" ? ["ready", "total"] : countBindings
        expect(bindings, `${lang}:${key}`).toEqual(expected)
      }
    }
  })

  for (const lang of SUPPORTED_EXTENSION_LANGUAGES) {
    if (lang === "en") {
      continue
    }

    it(`language '${lang}' matches English keys perfectly`, () => {
      const langDict = flatten(EXTENSION_LOCALES[lang])
      const langKeys = Object.keys(langDict).sort()

      const missing = referenceKeys.filter((k) => !langKeys.includes(k))
      const extra = langKeys.filter((k) => !referenceKeys.includes(k))

      expect(missing).toEqual([])
      expect(extra).toEqual([])

      // Also ensure values are non-empty strings
      for (const key of referenceKeys) {
        expect(langDict[key]?.trim().length).toBeGreaterThan(0)
      }
    })
  }
})
