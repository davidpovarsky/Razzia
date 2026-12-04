import { z } from "zod"
import catalog from "./media-library-catalog.json" with { type: "json" }

export const MEDIA_LIBRARY_MOODS = [
  "calm",
  "tension",
  "dramatic",
  "playful",
  "mystery",
  "celebration",
  "neutral",
  "countdown",
] as const

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/u)
const localAsset = z
  .string()
  .startsWith("/tadazz-show/")
  .refine((value) => !value.includes("..") && !/[?#]/u.test(value))

export const builtinMediaCatalogItemSchema = z
  .strictObject({
    id: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9-]+$/u),
    title: z.string().min(1).max(180),
    url: localAsset,
    type: z.enum(["audio", "image"]),
    category: z.enum(["music", "sfx", "background"]),
    moodIds: z.array(z.enum(MEDIA_LIBRARY_MOODS)).max(8),
    tags: z.array(z.string().min(1).max(48)).max(12),
    durationSeconds: z.number().positive().max(86400).optional(),
    loop: z.boolean().optional(),
    seamlessLoop: z.boolean().optional(),
    format: z.enum(["audio/wav", "audio/mpeg", "image/webp"]),
    width: z.number().int().positive().max(16384).optional(),
    height: z.number().int().positive().max(16384).optional(),
    license: z.enum(["CC0-1.0", "Owner-Authorized-Original"]),
    creator: z.string().min(1).max(120),
    sourcePage: z.string().min(1).max(500),
    sourceSha256: fingerprint,
    sha256: fingerprint,
    bytes: z.number().int().positive(),
    checkedAt: z.iso.datetime({ offset: true }),
  })
  .refine(
    (item) =>
      item.type === "audio"
        ? item.category !== "background" &&
          item.durationSeconds !== undefined &&
          item.format.startsWith("audio/")
        : item.category === "background" &&
          item.format === "image/webp" &&
          item.width !== undefined &&
          item.height !== undefined,
    { message: "Catalogue role, decoded format and dimensions must agree" },
  )

export type BuiltinMediaCatalogItem = z.infer<
  typeof builtinMediaCatalogItemSchema
>

export const builtinMediaCatalogSchema = z
  .strictObject({
    version: z.literal(1),
    id: z.string().min(1).max(120),
    items: z.array(builtinMediaCatalogItemSchema).max(500),
  })
  .refine(
    (value) =>
      new Set(value.items.map((item) => item.id)).size === value.items.length &&
      new Set(value.items.map((item) => item.url)).size === value.items.length,
    { message: "Catalogue IDs and local URLs must be unique" },
  )

/** Optional choices only: this registry never changes saved selections or defaults. */
const parsedCatalog = builtinMediaCatalogSchema.parse(catalog)
for (const item of parsedCatalog.items) {
  Object.freeze(item.moodIds)
  Object.freeze(item.tags)
  Object.freeze(item)
}
Object.freeze(parsedCatalog.items)

export const BUILT_IN_MEDIA_CATALOG = Object.freeze(parsedCatalog)

const catalogByUrl = new Map(
  BUILT_IN_MEDIA_CATALOG.items.map((item) => [item.url, item]),
)

/** Exact source-controlled URL and fingerprint only; never a public-prefix grant. */
export function findBuiltinMediaCatalogItem(
  url: string,
): Readonly<BuiltinMediaCatalogItem> | undefined {
  return catalogByUrl.get(url)
}
