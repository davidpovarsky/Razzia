import { z } from "zod"
import { ownedMediaPath } from "../owned-media-reference"
import { showThemeDefinitionSchema } from "../show-themes/definition"
import { themeIdSchema, themeVersionSchema } from "../show-themes/selection"
import { packageDigestSchema } from "../packages/manifest"
import { publishedPackagePreviewContextSchema } from "./public-package-publication"

export const packagePreviewAssetSchema = z.strictObject({
  url: z
    .string()
    .max(2048)
    .refine((value) => ownedMediaPath(value) !== null),
  sha256: packageDigestSchema,
  bytes: z.number().int().positive().max(100_000_000),
})

const runtimeUrl = z
  .string()
  .max(4096)
  .refine((value) => {
    try {
      const url = new URL(value)

      return (
        (url.protocol === "https:" ||
          (url.protocol === "http:" &&
            ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) &&
        !url.username &&
        !url.password &&
        !url.hash &&
        url.pathname === "/render" &&
        /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(
          url.searchParams.get("ticket") ?? "",
        ) &&
        [...url.searchParams.keys()].length === 2 &&
        url.searchParams.getAll("ticket").length === 1 &&
        url.searchParams.getAll("theme").length === 1
      )
    } catch {
      return false
    }
  }, "Invalid isolated package runtime URL")

/** Authenticated server receipt, bound to one immutable build and account media set. */
export const applicationPackagePreviewSchema = z
  .strictObject({
    uploadId: z
      .string()
      .min(1)
      .max(160)
      .regex(/^[A-Za-z0-9_-]+$/u),
    revision: z.number().int().positive(),
    sourceDigest: packageDigestSchema,
    buildDigest: packageDigestSchema,
    // Game-only packages use bundled themes and carry no private definitions.
    definitions: z.array(showThemeDefinitionSchema).max(8),
    runtimeUrls: z.record(themeIdSchema, runtimeUrl),
    assets: z.array(packagePreviewAssetSchema).max(256),
  })
  .superRefine((value, ctx) => {
    const identities = new Set<string>()
    const assets = new Map(value.assets.map((asset) => [asset.url, asset]))
    const issue = (message: string) => ctx.addIssue({ code: "custom", message })

    if (
      assets.size !== value.assets.length ||
      value.assets.reduce((sum, item) => sum + item.bytes, 0) > 200_000_000
    ) {
      issue("Invalid package preview asset inventory")
    }

    for (const definition of value.definitions) {
      const key = `${definition.id}@${definition.version}`

      if (
        identities.has(key) ||
        !["declarative", "sandboxed-react"].includes(definition.kind)
      ) {
        issue("Invalid package preview theme")
      }

      identities.add(key)

      if (definition.kind === "sandboxed-react") {
        const pin = definition.runtime
        const url = value.runtimeUrls[definition.id]
        let urlTheme: string | null = null

        try {
          urlTheme = url ? new URL(url).searchParams.get("theme") : null
        } catch {
          /* Report the receipt mismatch below. */
        }

        if (
          !pin ||
          pin.sourceDigest !== value.sourceDigest ||
          pin.buildDigest !== value.buildDigest ||
          !url ||
          urlTheme !== definition.id
        ) {
          issue("Package runtime receipt does not match theme")
        }
      }

      for (const asset of definition.assets) {
        const admitted = assets.get(asset.url)

        if (
          !admitted ||
          admitted.sha256 !== asset.sha256 ||
          admitted.bytes !== asset.bytes
        ) {
          issue("Unbound package theme asset")
        }
      }
    }
    for (const id of Object.keys(value.runtimeUrls)) {
      if (
        !value.definitions.some(
          (definition) =>
            definition.id === id && definition.kind === "sandboxed-react",
        )
      ) {
        issue("Unbound package runtime URL")
      }
    }
  })

export type ApplicationPackagePreview = z.infer<
  typeof applicationPackagePreviewSchema
>

// A mixed show is a collection of separately admitted immutable package
// receipts, not a synthetic grant to execute all installed code.
const sequenceRuntimeKey = z.string().refine((value) => {
  const [id, version, ...extra] = value.split("@")

  return (
    !extra.length &&
    themeIdSchema.safeParse(id).success &&
    themeVersionSchema.safeParse(version).success
  )
})

export const applicationThemeSequenceContextSchema = z
  .strictObject({
    kind: z.literal("theme-sequence"),
    definitions: z.array(showThemeDefinitionSchema).max(64),
    receipts: z
      .array(
        z.strictObject({
          uploadId: z
            .string()
            .min(1)
            .max(160)
            .regex(/^[A-Za-z0-9_-]+$/u),
          revision: z.number().int().positive(),
          sourceDigest: packageDigestSchema,
          buildDigest: packageDigestSchema,
        }),
      )
      .max(64),
    runtimeUrls: z.record(sequenceRuntimeKey, runtimeUrl),
    assets: z.array(packagePreviewAssetSchema).max(256),
  })
  .superRefine((value, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message })
    const identities = new Set<string>()
    const assets = new Map(value.assets.map((asset) => [asset.url, asset]))
    const receipts = new Set(
      value.receipts.map((r) =>
        JSON.stringify([r.uploadId, r.revision, r.sourceDigest, r.buildDigest]),
      ),
    )

    if (
      assets.size !== value.assets.length ||
      value.assets.reduce((total, asset) => total + asset.bytes, 0) >
        200_000_000 ||
      receipts.size !== value.receipts.length
    ) {
      issue("Invalid sequence receipt inventory")
    }

    for (const definition of value.definitions) {
      const key = `${definition.id}@${definition.version}`

      if (identities.has(key)) {
        issue("Duplicate sequence theme")
      }

      identities.add(key)

      if (definition.kind === "sandboxed-react") {
        const pin = definition.runtime
        const url = value.runtimeUrls[key]
        let urlTheme: string | null = null

        try {
          urlTheme = url ? new URL(url).searchParams.get("theme") : null
        } catch {
          // The receipt checks below reject a runtime whose theme URL cannot be read.
        }

        if (
          !pin ||
          !url ||
          urlTheme !== definition.id ||
          !value.receipts.some(
            (r) =>
              r.sourceDigest === pin.sourceDigest &&
              r.buildDigest === pin.buildDigest,
          )
        ) {
          issue("Unbound sequence runtime")
        }
      }

      for (const asset of definition.assets) {
        // Non-package declarative publications may reuse first-party built-in art.
        // Every private URL and every sandbox asset still needs an exact receipt.
        if (
          definition.kind !== "sandboxed-react" &&
          !ownedMediaPath(asset.url)
        ) {
          continue
        }

        const admitted = assets.get(asset.url)

        if (
          !admitted ||
          admitted.sha256 !== asset.sha256 ||
          admitted.bytes !== asset.bytes
        ) {
          issue("Unbound sequence asset")
        }
      }
    }
    for (const key of Object.keys(value.runtimeUrls)) {
      if (
        !value.definitions.some(
          (d) => `${d.id}@${d.version}` === key && d.kind === "sandboxed-react",
        )
      ) {
        issue("Unbound sequence runtime URL")
      }
    }
  })

export const applicationThemePreviewContextSchema = z.union([
  applicationPackagePreviewSchema,
  applicationThemeSequenceContextSchema,
  publishedPackagePreviewContextSchema,
])

export type ApplicationThemePreviewContext = z.infer<
  typeof applicationThemePreviewContextSchema
>

export function previewRuntimeUrl(
  context: ApplicationThemePreviewContext | undefined,
  definition: { id: string; version: string },
) {
  if (!context) {
    return undefined
  }

  if ("kind" in context && context.kind === "published-package") {
    return definition.id === context.publication.themeId &&
      definition.version === context.publication.themeVersion
      ? context.runtimeUrls[definition.id]
      : undefined
  }

  return "kind" in context
    ? context.runtimeUrls[`${definition.id}@${definition.version}`]
    : context.runtimeUrls[definition.id]
}

/** Combine previously validated receipts without issuing any new authority. */
export function mergeApplicationThemeContexts(
  contexts: readonly ApplicationPackagePreview[],
  extraDefinitions: ReadonlyArray<
    z.infer<typeof showThemeDefinitionSchema>
  > = [],
  extraAssets: ReadonlyArray<z.infer<typeof packagePreviewAssetSchema>> = [],
):
  | ApplicationPackagePreview
  | z.infer<typeof applicationThemeSequenceContextSchema>
  | undefined {
  if (!contexts.length && !extraDefinitions.length) {
    return undefined
  }

  if (
    contexts.length === 1 &&
    !extraDefinitions.length &&
    !extraAssets.length
  ) {
    return contexts[0]
  }

  const definitions = new Map<
    string,
    z.infer<typeof showThemeDefinitionSchema>
  >()
  const assets = new Map<string, z.infer<typeof packagePreviewAssetSchema>>()
  const receipts = new Map<
    string,
    z.infer<typeof applicationThemeSequenceContextSchema>["receipts"][number]
  >()
  const runtimeUrls: Record<string, string> = {}
  for (const def of extraDefinitions) {
    definitions.set(`${def.id}@${def.version}`, def)
  }
  for (const asset of [...extraAssets, ...contexts.flatMap((c) => c.assets)]) {
    const prior = assets.get(asset.url)

    if (
      prior &&
      (prior.sha256 !== asset.sha256 || prior.bytes !== asset.bytes)
    ) {
      throw new Error("Conflicting theme media receipt")
    }

    assets.set(asset.url, asset)
  }
  for (const context of contexts) {
    const c = applicationPackagePreviewSchema.parse(context)
    const { uploadId, revision, sourceDigest, buildDigest } = c
    receipts.set(
      JSON.stringify([uploadId, revision, sourceDigest, buildDigest]),
      { uploadId, revision, sourceDigest, buildDigest },
    )
    for (const def of c.definitions) {
      const key = `${def.id}@${def.version}`
      const old = definitions.get(key)

      if (old && JSON.stringify(old) !== JSON.stringify(def)) {
        throw new Error("Conflicting theme pin")
      }

      definitions.set(key, def)

      if (c.runtimeUrls[def.id]) {
        runtimeUrls[key] = c.runtimeUrls[def.id]
      }
    }
  }

  return applicationThemeSequenceContextSchema.parse({
    kind: "theme-sequence",
    definitions: [...definitions.values()],
    receipts: [...receipts.values()],
    runtimeUrls,
    assets: [...assets.values()],
  })
}
