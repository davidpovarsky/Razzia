import { BIG12_DESIGN_ID } from "./big12-scene"

const choice = /^\[((?:Price|Name) [A-D])\]$/u
const words = new Set([
  "question",
  "questionText",
  "fullQuestion",
  "label",
  "text",
  "title",
  "subtitle",
  "description",
])

/**
 * Occasion templates mark unconfigured details with authored tokens. Audiences
 * get neutral wording; the saved game and its editor keep every token. Other
 * bracketed text belongs to the creator and stays untouched.
 */
export function celebrationAudienceText(
  value: string,
  themeId: string,
): string {
  if (themeId === BIG12_DESIGN_ID) {
    return value
      .replace(/^\[Name\]/u, "Our Bas Mitzvah girl")
      .replaceAll("[Name]", "our Bas Mitzvah girl")
  }

  return themeId === "through-the-years" ? value.replace(choice, "$1") : value
}

/** Rewrites displayed wording only and returns the same object when unchanged. */
export function celebrationAudienceContent<T>(content: T, themeId: string): T {
  if (themeId !== BIG12_DESIGN_ID && themeId !== "through-the-years") {
    return content
  }

  const visit = (value: unknown, key: string): unknown => {
    if (typeof value === "string") {
      return words.has(key) ? celebrationAudienceText(value, themeId) : value
    }

    if (Array.isArray(value)) {
      // Live voting supplies its answers as plain strings.
      const itemKey = key === "answers" ? "text" : ""
      const items = value.map((item) => visit(item, itemKey))

      return items.some((item, index) => item !== value[index]) ? items : value
    }

    if (!value || typeof value !== "object") {
      return value
    }

    const entries = Object.entries(value)
    const next = entries.map(([name, item]) => [name, visit(item, name)])

    return next.some(([, item], index) => item !== entries[index][1])
      ? Object.fromEntries(next)
      : value
  }

  return visit(content, "") as T
}
