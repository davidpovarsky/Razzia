import { describe, expect, it } from "vitest"
import {
  createDefaultShowTheme,
  createShowThemeRegistry,
  showThemeRegistry,
  showThemeDefinitionSchema,
  type ShowThemeSelection,
} from "@razzia/extensions/core"
import { showThemeFamilyChoices } from "./show-theme-choices"

// Latest curated offerings, not every definition retained for saved-game compatibility.
const offeredIds = [
  "tadazz-classic",
  "family-mixup",
  "royal-quiz",
  "neon-arcade",
  "magic-storybook",
  "sports-arena",
  "mystery-noir",
  "school-files",
  "story-builder",
  "number-quest",
  "time-travellers",
  "around-the-world",
  "perfect-pair",
  "birthday-spotlight",
  "through-the-years",
  "the-big-12",
]
const available = offeredIds.flatMap((id) =>
  showThemeRegistry.listLatest().filter((definition) => definition.id === id),
)
const classic = createDefaultShowTheme()
const savedRazzia: ShowThemeSelection = {
  id: "razzia-original",
  version: "1.0.0",
  overrides: { audio: { lobby: { muted: true } } },
}
const savedFamily: ShowThemeSelection = {
  id: "family-mixup",
  version: "1.0.0",
  overrides: { slots: { question: { fit: "contain" } } },
}

function choices(
  selected = classic,
  history: readonly ShowThemeSelection[] = [],
) {
  return showThemeFamilyChoices({
    registry: showThemeRegistry,
    available,
    selected,
    history,
  })
}

describe("saved theme version access", () => {
  it("keeps fresh offerings curated and does not enumerate registry-only families", () => {
    const families = choices()

    expect(families.map((family) => family.id)).toEqual(offeredIds)
    expect(families.every((family) => family.versions.length === 1)).toBe(true)
    expect(showThemeRegistry.get("razzia-original", "1.0.0")).toBeDefined()
    expect(families.some((family) => family.id === "razzia-original")).toBe(
      false,
    )
  })

  it("retains a current saved exact pin without exposing other archived families", () => {
    const families = choices(savedRazzia)
    const razzia = families.find((family) => family.id === savedRazzia.id)

    expect(families.map((family) => family.id)).toEqual([
      ...offeredIds,
      "razzia-original",
    ])
    expect(razzia?.versions).toHaveLength(1)
    expect(razzia?.preferred.selection).toEqual(savedRazzia)
  })

  it("makes an exact saved pin and its overrides available after switching away", () => {
    const families = choices(classic, [savedRazzia])
    const razzia = families.find((family) => family.id === savedRazzia.id)

    expect(razzia?.preferred.definition.version).toBe("1.0.0")
    expect(razzia?.preferred.selection).toEqual(savedRazzia)
    expect(families.map((family) => family.id)).toEqual([
      ...offeredIds,
      "razzia-original",
    ])
  })

  it("shows one family card with both the saved and currently offered exact versions", () => {
    const families = choices(savedFamily)
    const family = families.filter((value) => value.id === savedFamily.id)

    expect(family).toHaveLength(1)
    expect(
      family[0]?.versions.map((value) => value.definition.version),
    ).toEqual(["1.1.0", "1.0.0"])
    expect(family[0]?.preferred.selection).toEqual(savedFamily)
    expect(families).toHaveLength(offeredIds.length)
  })

  it("returns to the last saved version instead of silently upgrading to the fresh offer", () => {
    const family = choices(classic, [savedFamily]).find(
      (value) => value.id === savedFamily.id,
    )

    expect(family?.preferred.definition.version).toBe("1.0.0")
    expect(family?.preferred.selection).toEqual(savedFamily)
    expect(
      family?.versions.find((value) => value.definition.version === "1.1.0")
        ?.selection,
    ).toEqual({ id: "family-mixup", version: "1.1.0", overrides: {} })
  })

  it("uses the latest saved override snapshot and deduplicates an exact historical pin", () => {
    const earlier = { ...savedFamily, overrides: {} }
    const newer: ShowThemeSelection = {
      ...savedFamily,
      version: "1.1.0",
      overrides: { audio: { opening: { volume: 0 } } },
    }
    const family = choices(classic, [earlier, newer, savedFamily]).find(
      (value) => value.id === savedFamily.id,
    )

    expect(family?.versions).toHaveLength(2)
    expect(family?.preferred.selection).toEqual(savedFamily)
    expect(
      choices(classic, [savedFamily, newer]).find(
        (value) => value.id === savedFamily.id,
      )?.preferred.selection,
    ).toEqual(newer)
  })

  it("prefers the current exact pin over older history without mutating saved data", () => {
    const selected = structuredClone(savedFamily)
    const history = [{ ...savedFamily, overrides: {} }]
    const before = structuredClone({ selected, history, available })
    const family = choices(selected, history).find(
      (value) => value.id === savedFamily.id,
    )

    expect(family?.preferred.selection).toEqual(savedFamily)
    expect({ selected, history, available }).toEqual(before)
  })

  it("does not substitute another version or a fallback for unavailable exact pins", () => {
    const unknownFamily = { ...savedRazzia, id: "missing-theme" }
    const unknownVersion = { ...savedFamily, version: "9.9.9" }
    const families = choices(unknownFamily, [unknownFamily, unknownVersion])

    expect(families.map((family) => family.id)).toEqual(offeredIds)
    expect(
      families
        .find((family) => family.id === savedFamily.id)
        ?.versions.map((value) => value.definition.version),
    ).toEqual(["1.1.0"])
  })

  it("never promotes a saved private package pin absent from the account registry", () => {
    const definition = showThemeDefinitionSchema.parse(
      JSON.parse(
        JSON.stringify({
          ...showThemeRegistry.classic(),
          id: "private-installed-theme",
          kind: "declarative",
        }).replaceAll("tadazz-classic.", "private-installed-theme."),
      ),
    )
    const ownerRegistry = createShowThemeRegistry([definition])
    const anotherRegistry = createShowThemeRegistry()
    const saved: ShowThemeSelection = {
      id: definition.id,
      version: definition.version,
      overrides: {},
    }
    const input = { available, selected: classic, history: [saved] }

    expect(
      showThemeFamilyChoices({ ...input, registry: ownerRegistry }).find(
        (family) => family.id === saved.id,
      )?.preferred.selection,
    ).toEqual(saved)
    expect(
      showThemeFamilyChoices({ ...input, registry: anotherRegistry }).some(
        (family) => family.id === saved.id,
      ),
    ).toBe(false)
  })
})
