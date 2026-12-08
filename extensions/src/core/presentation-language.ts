/** One language contract for saved shows, manifests and renderer boundaries. */
export const PRESENTATION_LOCALES = [
  "en",
  "fr",
  "de",
  "es",
  "it",
  "ja",
  "tr",
  "vi",
  "he",
] as const

export type PresentationLocaleId = (typeof PRESENTATION_LOCALES)[number]

function baseLanguage(value: unknown): string {
  if (typeof value !== "string") {
    return ""
  }

  const [language = ""] = value.trim().toLowerCase().split(/[-_]/u)

  return language === "iw" ? "he" : language
}

/** Canonicalize language tags without changing authored content or saved answer IDs. */
export function normalizePresentationLocale(
  value: unknown,
): PresentationLocaleId | undefined {
  const language = baseLanguage(value)

  return PRESENTATION_LOCALES.find((locale) => locale === language)
}

/** Resolve a saved show language before the interface/preview language. */
export function resolvePresentationLocale(
  saved: unknown,
  fallback: unknown,
): PresentationLocaleId {
  return (
    normalizePresentationLocale(saved) ??
    normalizePresentationLocale(fallback) ??
    "en"
  )
}

/** Also preserve direction for legacy sandbox snapshots outside the supported set. */
export function presentationLanguageDirection(value: unknown): "ltr" | "rtl" {
  return ["he", "ar", "fa", "ur"].includes(baseLanguage(value)) ? "rtl" : "ltr"
}

/** Preserve the established unsupported-language behavior for legacy packages. */
export function presentationLanguageTag(value: string): string {
  return normalizePresentationLocale(value) ?? value
}
