import { z } from "zod"
import { SHOW_THEME_LOCALES } from "../show-themes/definition"
import { PACKAGE_LIMITS, packageContentSchema } from "./manifest"

export const PACKAGE_CONTENT_LABELS_QUERY = "contentLabels"

export const PACKAGE_CONTENT_LABELS_VERSION = "1"

export const PACKAGE_DISPLAY_NAME_MAX_LENGTH = 1000

const displayNameSchema = z
  .string()
  .min(1)
  .max(PACKAGE_DISPLAY_NAME_MAX_LENGTH)
  .refine((value) => value.trim().length > 0)

const displayNamesSchema = z
  .partialRecord(z.enum(SHOW_THEME_LOCALES), displayNameSchema)
  .refine((value) => Object.keys(value).length > 0)

/** Derived presentation metadata; never part of the archived manifest. */
export const packageContentLabelSchema = z.strictObject({
  id: packageContentSchema.shape.id,
  kind: packageContentSchema.shape.kind,
  displayName: displayNameSchema.optional(),
  displayNames: displayNamesSchema.optional(),
})

export type PackageContentLabel = z.infer<typeof packageContentLabelSchema>

const contentLabelsSchema = z
  .array(packageContentLabelSchema)
  .max(PACKAGE_LIMITS.games + PACKAGE_LIMITS.themes)

/** An absent preference always retains the exact legacy response shape. */
export function packageContentLabelsRequested(
  values: readonly string[] | undefined,
): boolean {
  if (values === undefined) {
    return false
  }

  if (values.length === 1 && values[0] === PACKAGE_CONTENT_LABELS_VERSION) {
    return true
  }

  throw new Error("PACKAGE_CONTENT_LABELS_VERSION")
}

/** Preserve a complete accepted label or omit it; never shorten authored text. */
export function boundedPackageDisplayName(value: unknown): string | undefined {
  const parsed = displayNameSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

/** Label metadata may describe existing manifest entries, never select content. */
export function parsePackageContentLabels(
  value: unknown,
  contents: ReadonlyArray<{ id: string; kind: string }>,
): PackageContentLabel[] | undefined {
  if (value === undefined) {
    return undefined
  }

  const parsed = contentLabelsSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error("PACKAGE_CONTENT_LABELS_RESPONSE")
  }

  const manifest = new Map(contents.map((item) => [item.id, item.kind]))
  const seen = new Set<string>()
  for (const item of parsed.data) {
    if (seen.has(item.id) || manifest.get(item.id) !== item.kind) {
      throw new Error("PACKAGE_CONTENT_LABELS_RESPONSE")
    }

    seen.add(item.id)
  }

  return parsed.data
}

export function packageContentDisplayName(
  item: Pick<PackageContentLabel, "id" | "displayName" | "displayNames">,
  language: string,
): string {
  const locale = language.split("-")[0]?.toLowerCase()
  const localized = SHOW_THEME_LOCALES.find((value) => value === locale)

  return (
    (localized ? item.displayNames?.[localized] : undefined) ??
    item.displayNames?.en ??
    item.displayName ??
    item.id
  )
}
