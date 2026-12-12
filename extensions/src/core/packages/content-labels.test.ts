import { describe, expect, it } from "vitest"
import {
  boundedPackageDisplayName,
  packageContentDisplayName,
  packageContentLabelsRequested,
  parsePackageContentLabels,
} from "./content-labels"

const contents = [
  { id: "sample-game", kind: "game" },
  { id: "sample-theme", kind: "sandboxed-react-theme" },
] as const

describe("optional package content labels", () => {
  it("requires one explicit representation opt-in and leaves legacy requests unchanged", () => {
    expect(packageContentLabelsRequested(undefined)).toBe(false)
    expect(packageContentLabelsRequested(["1"])).toBe(true)
    for (const value of [[], [""], ["0"], ["2"], ["1", "1"]]) {
      expect(() => packageContentLabelsRequested(value)).toThrow(
        "PACKAGE_CONTENT_LABELS_VERSION",
      )
    }
  })

  it("accepts a legacy response without labels and preserves its content identities", () => {
    expect(parsePackageContentLabels(undefined, contents)).toBeUndefined()
    expect(
      contents.map((item) => packageContentDisplayName(item, "he")),
    ).toEqual(["sample-game", "sample-theme"])
    expect(contents.map((item) => item.id)).toEqual([
      "sample-game",
      "sample-theme",
    ])
  })

  it("uses authored game text and explicit theme translations with English fallback", () => {
    const labels = parsePackageContentLabels(
      [
        {
          ...contents[0],
          displayName: "משחק המשפחה",
        },
        {
          ...contents[1],
          displayName: "Family celebration",
          displayNames: {
            en: "Family celebration",
            he: "חגיגה משפחתית",
          },
        },
      ],
      contents,
    )
    const game = labels?.find((item) => item.id === "sample-game")
    const theme = labels?.find((item) => item.id === "sample-theme")

    if (!labels || !game || !theme) {
      throw new Error("Missing parsed content")
    }

    expect(packageContentDisplayName(game, "en")).toBe("משחק המשפחה")
    expect(packageContentDisplayName(theme, "he-IL")).toBe("חגיגה משפחתית")
    expect(packageContentDisplayName(theme, "fr")).toBe("Family celebration")
    expect(packageContentDisplayName(theme, "unsupported")).toBe(
      "Family celebration",
    )
    expect(labels.map((item) => item.id)).toEqual(
      contents.map((item) => item.id),
    )
  })

  it("rejects metadata that changes a manifest identity, kind or uniqueness", () => {
    for (const labels of [
      [{ id: "another-game", kind: "game", displayName: "Another game" }],
      [
        {
          ...contents[0],
          kind: "declarative-theme",
          displayName: "Wrong kind",
        },
      ],
      [
        { ...contents[0], displayName: "First" },
        { ...contents[0], displayName: "Second" },
      ],
    ]) {
      expect(() => parsePackageContentLabels(labels, contents)).toThrow(
        "PACKAGE_CONTENT_LABELS_RESPONSE",
      )
    }
  })

  it("rejects malformed present labels without broadening the accepted keys or locales", () => {
    for (const fields of [
      { displayName: null },
      { displayName: " " },
      { displayName: "x".repeat(1001) },
      { displayNames: { ar: "Unexpected locale" } },
      { displayNames: { en: 10 } },
      { displayNames: {} },
      { displayName: "A name", unrelated: true },
    ]) {
      expect(() =>
        parsePackageContentLabels([{ ...contents[0], ...fields }], contents),
      ).toThrow("PACKAGE_CONTENT_LABELS_RESPONSE")
    }
  })

  it("keeps complete bounded labels and falls back without clipping longer authored titles", () => {
    const title = "א".repeat(1000)
    expect(boundedPackageDisplayName(title)).toBe(title)
    const longerTitle = `${title}ב`
    const displayName = boundedPackageDisplayName(longerTitle)
    expect(displayName).toBeUndefined()
    expect(
      packageContentDisplayName({ id: "sample-game", displayName }, "he"),
    ).toBe("sample-game")
    expect(longerTitle).toBe(`${title}ב`)
  })
})
