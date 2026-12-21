import { describe, expect, it } from "vitest"
import {
  ANSWER_ENTRANCE_PRESETS,
  ANSWER_ENTRANCE_LIBRARY,
} from "./answer-entrances"
import { resolveShowTheme } from "./show-themes/resolve"
import {
  showThemeSelectionSchema,
  updateScopedTheme,
  resetThemeSection,
} from "./show-themes/selection"
import { showThemeRegistry } from "./show-themes/registry"
import {
  getNativeMotionLibrary,
  parseNativeMotionSetting,
} from "./show-library/native-motion-library"

describe("shared answer entrance catalogue", () => {
  it("registers the three approved entries and only validated choices", () => {
    expect(
      getNativeMotionLibrary().answerEntrances.map((item) => item.preset),
    ).toEqual(ANSWER_ENTRANCE_PRESETS)
    for (const preset of ANSWER_ENTRANCE_PRESETS) {
      expect(ANSWER_ENTRANCE_LIBRARY[preset].name).not.toBe("")
      expect(
        parseNativeMotionSetting({
          schemaVersion: 1,
          kind: "answer-entrance",
          settings: { preset },
        }),
      ).toMatchObject({ settings: { preset } })
    }
    expect(() =>
      parseNativeMotionSetting({
        schemaVersion: 1,
        kind: "answer-entrance",
        settings: { preset: "custom-script" },
      }),
    ).toThrow()
  })
  it("defaults both saved Family versions to Cascade Drop without mutating theme versions", () => {
    for (const version of ["1.0.0", "1.1.0"]) {
      const selected = { id: "family-mixup", version, overrides: {} }
      const theme = resolveShowTheme({ selection: selected, role: "manager" })
      expect(theme.definition.version).toBe(version)
      expect(theme.answerEntrance).toBe("cascade-drop")
      expect(theme.diagnostics).toEqual([])
    }
  })
  it("allows every compiled native theme to select all three and preserves an explicit original choice", () => {
    for (const definition of showThemeRegistry
      .list()
      .filter((d) => d.rendererId !== "tadazz-sandbox-stage")) {
      for (const answerEntrance of [
        ...ANSWER_ENTRANCE_PRESETS,
        "native",
      ] as const) {
        const selection = showThemeSelectionSchema.parse({
          id: definition.id,
          version: definition.version,
          overrides: { answerEntrance },
        })
        const resolved = resolveShowTheme({ selection, role: "manager" })
        expect(resolved.answerEntrance).toBe(answerEntrance)
        expect(resolved.definition).toBe(definition)
      }
    }
  })
  it("resolves a scoped choice and resets only the answer motion", () => {
    const selection = showThemeSelectionSchema.parse({
      id: "family-mixup",
      version: "1.1.0",
      overrides: { answerEntrance: "magnetic-flip" },
    })
    const scope = updateScopedTheme(undefined, selection, {
      answerEntrance: "snap-build",
    })
    expect(
      resolveShowTheme({ selection, scope, role: "manager" }).answerEntrance,
    ).toBe("snap-build")
    const reset = resetThemeSection(
      { answerEntrance: "snap-build", audio: { opening: { muted: true } } },
      { section: "motion", slots: ["answerCards"], events: [] },
    )
    expect(reset).toEqual({ audio: { opening: { muted: true } } })
  })
})
