import { describe, expect, it } from "vitest"
import {
  PRESENTATION_LOCALES,
  normalizePresentationLocale,
  resolvePresentationLocale,
  presentationLanguageDirection,
} from "./presentation-language"
import { studioDefaultsSchema } from "./studio-timeline-schema"
import { previewContextSchema } from "./show-library/preview-schemas"
import { applicationPreviewFrameSchema } from "./show-library/application-preview-schema"
import { nativePreviewRendererInputV1Schema } from "./show-library/native-preview-frame-schema"

describe("shared show locale contract", () => {
  it.each(PRESENTATION_LOCALES)(
    "shares %s across saved show and preview schemas",
    (locale) => {
      expect(studioDefaultsSchema.shape.presentationLocale.parse(locale)).toBe(
        locale,
      )
      expect(previewContextSchema.shape.locale.parse(locale)).toBe(locale)
      expect(applicationPreviewFrameSchema.shape.locale.parse(locale)).toBe(
        locale,
      )
      expect(
        nativePreviewRendererInputV1Schema.shape.locale.parse(locale),
      ).toBe(locale)
      expect(resolvePresentationLocale(locale, "en")).toBe(locale)
      expect(presentationLanguageDirection(locale)).toBe(
        locale === "he" ? "rtl" : "ltr",
      )
    },
  )
  it.each(["he-IL", "HE_il", "iw", "iw-IL"])(
    "normalizes legacy and regional Hebrew (%s)",
    (locale) => {
      expect(normalizePresentationLocale(locale)).toBe("he")
      expect(resolvePresentationLocale(undefined, locale)).toBe("he")
      expect(resolvePresentationLocale(locale, "fr")).toBe("he")
    },
  )
  it("gives the saved show precedence and preserves the legacy fallback", () => {
    expect(resolvePresentationLocale("en", "he")).toBe("en")
    expect(resolvePresentationLocale(undefined, "ja-JP")).toBe("ja")
    expect(resolvePresentationLocale(undefined, "xx-invalid")).toBe("en")
    expect(
      studioDefaultsSchema.shape.presentationLocale.parse(undefined),
    ).toBeUndefined()
  })
})
