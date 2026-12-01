import { describe, expect, it } from "vitest"
import {
  createZipArchive,
  exportTadaShowWorkbook,
  extractZipEntries,
  generateTadaShowWorkbookTemplate,
  parseTadaShowWorkbook,
} from "./show-workbook"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "./show-authoring-convert"
import { studioDefaultsSchema } from "./studio-timeline-schema"

describe("Workbook presentation locale preservation", () => {
  it.each(studioDefaultsSchema.shape.presentationLocale.unwrap().options)(
    "retains %s across XLSX and native conversion",
    (presentationLocale) => {
      const baseline = parseTadaShowWorkbook(generateTadaShowWorkbookTemplate())
      const original = {
        ...baseline,
        defaults: { ...baseline.defaults, presentationLocale },
      }
      const imported = parseTadaShowWorkbook(exportTadaShowWorkbook(original))
      expect(imported.defaults?.presentationLocale).toBe(presentationLocale)
      expect(imported.defaults?.showTheme).toEqual(original.defaults.showTheme)
      const converted = authoredShowToNativeBundleDraft(imported)
      expect(converted.ok).toBe(true)

      if (!converted.bundleDraft) {
        throw new Error("Expected native workbook conversion")
      }

      expect(converted.bundleDraft.extras.defaults.presentationLocale).toBe(
        presentationLocale,
      )
      const authoredAgain = nativeBundleToAuthoredShow(converted.bundleDraft)
      expect(
        parseTadaShowWorkbook(exportTadaShowWorkbook(authoredAgain)).defaults
          ?.presentationLocale,
      ).toBe(presentationLocale)
    },
  )

  it("keeps legacy workbooks without an explicit presentation locale valid", () => {
    const legacyWorkbook = generateTadaShowWorkbookTemplate()
    const imported = parseTadaShowWorkbook(legacyWorkbook)
    expect(imported.defaults?.presentationLocale).toBeUndefined()
    const reexported = exportTadaShowWorkbook(imported)
    expect(
      parseTadaShowWorkbook(reexported).defaults?.presentationLocale,
    ).toBeUndefined()
    const showSheet = extractZipEntries(reexported).get(
      "xl/worksheets/sheet1.xml",
    )
    expect(new TextDecoder().decode(showSheet)).not.toContain(
      "<t>presentationLocale</t>",
    )
  })

  it("rejects an unsupported locale in a workbook instead of silently discarding it", () => {
    const baseline = parseTadaShowWorkbook(generateTadaShowWorkbookTemplate())
    const workbook = exportTadaShowWorkbook({
      ...baseline,
      defaults: { ...baseline.defaults, presentationLocale: "he" },
    })
    const entries = extractZipEntries(workbook)
    const sheetName = "xl/worksheets/sheet1.xml"
    const originalXml = new TextDecoder().decode(entries.get(sheetName))
    expect(originalXml).toContain("<t>presentationLocale</t>")
    expect(originalXml).toContain("<t>he</t>")
    entries.set(
      sheetName,
      new TextEncoder().encode(
        originalXml.replace("<t>he</t>", "<t>unsupported-locale</t>"),
      ),
    )
    const invalidWorkbook = createZipArchive(
      [...entries].map(([name, data]) => ({ name, data })),
    )
    expect(() => parseTadaShowWorkbook(invalidWorkbook)).toThrow()
  })
})
