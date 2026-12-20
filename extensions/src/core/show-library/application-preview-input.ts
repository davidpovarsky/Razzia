import { GREAT_GUESS_OFF_COVER_URL } from "../game-poster"
import office from "../../../game-templates/office-plot-twist/show.json" with { type: "json" }
import { findBuiltinMediaCatalogItem } from "../media-library-catalog"
import { z } from "zod"
import { tadaShowV1Schema } from "../show-authoring-schema"
import { sequenceAppearanceReferences } from "../show-themes/sequence"
import { createShowThemeRegistry } from "../show-themes/registry"
import { applicationThemePreviewContextSchema } from "./application-package-preview"
import { deriveAuthoredShowPreviewIdentityMap } from "./identity"
import { assertBoundedJson, freeze } from "./primitives"
import { canonicalJson } from "./digest"
import { ownedMediaPath } from "../owned-media-reference"
import { readPublicPackageMediaPath } from "../packages/publication-paths"
import { assertPublishedPackagePreview } from "./public-package-publication"
import {
  assertReviewedPreviewBindings,
  isReviewedPreviewAssetUrl,
} from "./reviewed-preview-assets"

const sourceSchema = z.strictObject({
  source: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("account-owned"),
      quizId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/u),
      immutableRevision: z.string().regex(/^[a-f0-9]{64}$/u),
    }),
    z.strictObject({
      kind: z.literal("published-demo"),
      catalogueId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/u),
      immutableRevision: z.string().regex(/^[a-f0-9]{64}$/u),
    }),
  ]),
  show: tadaShowV1Schema,
  packageContext: applicationThemePreviewContextSchema.optional(),
  assets: z
    .array(
      z.strictObject({
        url: z
          .string()
          .max(2048)
          .refine(
            (value) =>
              ownedMediaPath(value) !== null ||
              isReviewedPreviewAssetUrl(value) ||
              readPublicPackageMediaPath(value) !== null,
          ),
        bytes: z.number().int().positive().max(100_000_000),
        sha256: z.string().regex(/^[a-f0-9]{64}$/u),
      }),
    )
    .max(256),
})
const preferencesSchema = z.strictObject({
  locale: z.enum(["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"]),
  reducedMotion: z.boolean(),
  role: z.enum(["manager", "spectator"]),
})
const validated = new WeakSet<object>()

export interface ApplicationPreviewDraft {
  readonly show: z.infer<typeof tadaShowV1Schema>
  readonly source: z.infer<typeof sourceSchema>["source"]
  readonly assets: z.infer<typeof sourceSchema>["assets"]
  readonly identityMap: ReturnType<typeof deriveAuthoredShowPreviewIdentityMap>
  readonly context: z.infer<typeof preferencesSchema>
  readonly packageContext?: z.infer<typeof applicationThemePreviewContextSchema>
}

// Account HTTP authorization is owned by the provider, not by this pure parser.
// Exact account asset URLs/digests are bound separately from portable manifests.
//
export function normalizeApplicationPreviewDraft(
  sourceInput: unknown,
  contextInput: unknown,
): Readonly<ApplicationPreviewDraft> {
  assertBoundedJson(sourceInput)
  assertBoundedJson(contextInput)
  const source = sourceSchema.parse(sourceInput),
    context = preferencesSchema.parse(contextInput)
  const { packageContext } = source
  const publishedPackage =
    packageContext &&
    "kind" in packageContext &&
    packageContext.kind === "published-package"
      ? packageContext
      : undefined

  if (
    source.source.kind === "published-demo" &&
    (context.role !== "spectator" ||
      (!publishedPackage && (source.assets.length || source.packageContext)) ||
      source.show.note ||
      source.show.settings.length ||
      sequenceAppearanceReferences(
        source.show.defaults,
        source.show.cards,
      ).some((entry) => entry.composition) ||
      source.show.cards.some((card) => "note" in card && card.note))
  ) {
    throw new Error("Private fields in public demonstration")
  }

  if (publishedPackage) {
    assertPublishedPackagePreview({
      source: source.source,
      show: source.show,
      packageContext: publishedPackage,
    })

    if (source.assets.length !== publishedPackage.assets.length) {
      throw new Error("Package preview media receipt changed")
    }
  } else if (
    source.assets.some((asset) => readPublicPackageMediaPath(asset.url))
  ) {
    throw new Error("Public package assets require a publication")
  }

  if (source.show.settings.some((setting) => setting.scope === "roster")) {
    throw new Error("Private account preview settings")
  }

  if (
    new TextEncoder().encode(canonicalJson(source.show)).byteLength > 262144
  ) {
    throw new Error("Account preview byte budget")
  }

  if (
    new Set(source.assets.map((asset) => asset.url)).size !==
      source.assets.length ||
    source.assets.reduce((total, asset) => total + asset.bytes, 0) > 200_000_000
  ) {
    throw new Error("Invalid account preview assets")
  }

  assertReviewedPreviewBindings(
    source.show,
    publishedPackage
      ? source.assets.filter((asset) => !readPublicPackageMediaPath(asset.url))
      : source.assets,
  )

  if (
    source.packageContext?.assets.some((asset) => {
      const retained = source.assets.find((item) => item.url === asset.url)

      return (
        !retained ||
        retained.sha256 !== asset.sha256 ||
        retained.bytes !== asset.bytes
      )
    })
  ) {
    throw new Error("Package preview media receipt changed")
  }

  const registry = createShowThemeRegistry(source.packageContext?.definitions)

  const permitted = new Set([
    ...source.assets.map((asset) => asset.url),
    ...registry
      .list()
      .flatMap((theme) => theme.assets.map((asset) => asset.url)),
  ])
  // Only the exact reviewed Office media may travel with this native theme.
  if (source.show.defaults?.showTheme?.id === office.defaults.showTheme.id) {
    permitted.add(office.posterUrl)
    for (const card of office.cards) {
      if (card.mediaUrl) permitted.add(card.mediaUrl)
      if (card.audio) permitted.add(card.audio.url)
      for (const answer of card.answers ?? []) permitted.add(answer.imageUrl)
    }
  }
  const visit = (value: unknown, key = "") => {
    if (
      typeof value === "string" &&
      ((/url$/iu.test(key) && value !== "") || value.startsWith("/media/")) &&
      !(key === "posterUrl" && value === GREAT_GUESS_OFF_COVER_URL) &&
      !permitted.has(value) &&
      !findBuiltinMediaCatalogItem(value)
    ) {
      throw new Error("Unbound account preview asset")
    }

    if (Array.isArray(value)) {
      value.forEach((item) => {
        visit(item)
      })
    } else if (value && typeof value === "object") {
      Object.entries(value).forEach(([name, item]) => {
        visit(item, name)
      })
    }
  }
  visit(source.show)
  const draft = freeze({
    ...source,
    context,
    identityMap: deriveAuthoredShowPreviewIdentityMap(source.show),
  })
  validated.add(draft)

  return draft
}

export function assertApplicationPreviewDraft(draft: ApplicationPreviewDraft) {
  if (!validated.has(draft)) {
    throw new Error("Unvalidated application preview draft")
  }
}
