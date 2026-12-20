import { z } from "zod"
import { packageDigestSchema } from "../packages/manifest"
import {
  publicPackageTarget,
  readPublicPackageMediaPath,
} from "../packages/publication-paths"
import { showThemeDefinitionSchema } from "../show-themes/definition"
import { canonicalJson, sha256 } from "./digest"
import type { TadaShowV1 } from "../show-authoring-schema"

/** Exact dedicated sandbox authority, including an explicit loopback-only QA origin. */
export function readPublicPackageRuntimeOrigin(value: string): string | null {
  try {
    const url = new URL(value)
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)

    return (url.protocol === "https:" || (local && url.protocol === "http:")) &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      url.pathname === "/" &&
      value === url.origin
      ? url.origin
      : null
  } catch {
    return null
  }
}

/** Immutable, previously reviewed Office publication. Read-only compatibility. */
export const RELEASED_OFFICE_PUBLICATION_DIGEST =
  "cd993d45b4786804cb8ccacb96388ae3f1e2e3b38d5cba51e6843d9e8e99703d"

export const publicPackagePublicationSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    catalogueId: z.enum([
      "number-quest",
      "time-travellers",
      "office-plot-twist",
      "staff-party",
    ]),
    packageId: z.string().min(1).max(80),
    packageVersion: z.string().min(1).max(80),
    themeId: z.string().min(1).max(80),
    themeVersion: z.string().min(1).max(80),
    sourceDigest: packageDigestSchema,
    buildDigest: packageDigestSchema,
    runtimeOrigin: z
      .string()
      .max(2048)
      .refine((value) => Boolean(readPublicPackageRuntimeOrigin(value))),
    catalogueShowDigest: packageDigestSchema,
    showDigest: packageDigestSchema,
    definitionsDigest: packageDigestSchema,
    assetsDigest: packageDigestSchema,
    qaEvidenceSha256: packageDigestSchema,
  })
  .superRefine((value, ctx) => {
    const target = publicPackageTarget(value.catalogueId)

    const releasedOffice =
      value.catalogueId === "office-plot-twist" &&
      value.packageId === "office-plot-twist-original" &&
      value.themeId === "office-plot-twist-atelier" &&
      value.packageVersion === "1.0.0" &&
      value.themeVersion === "1.0.0" &&
      sha256(canonicalJson(value)) === RELEASED_OFFICE_PUBLICATION_DIGEST

    if (
      !releasedOffice &&
      (!target ||
        value.packageId !== target.packageId ||
        value.packageVersion !== target.version ||
        value.themeId !== target.themeId ||
        value.themeVersion !== target.version)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "PUBLIC_PACKAGE_NOT_ALLOWLISTED",
      })
    }
  })

export type PublicPackagePublication = z.infer<
  typeof publicPackagePublicationSchema
>

export const publishedPackageAssetSchema = z.strictObject({
  url: z
    .string()
    .max(512)
    .refine((url) => Boolean(readPublicPackageMediaPath(url))),
  sha256: packageDigestSchema,
  bytes: z.number().int().positive().max(100_000_000),
})

/** A public URL has no account, upload, revision, room or bearer-ticket authority. */
export function readPublicPackageRuntimeUrl(value: string) {
  try {
    const url = new URL(value)
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)

    if (
      (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname !== "/render" ||
      [...url.searchParams.keys()].length !== 2 ||
      url.searchParams.getAll("publication").length !== 1 ||
      url.searchParams.getAll("theme").length !== 1
    ) {
      return null
    }

    const publicationDigest = url.searchParams.get("publication") ?? ""
    const themeId = url.searchParams.get("theme") ?? ""

    return /^[a-f0-9]{64}$/u.test(publicationDigest) &&
      /^[a-z][a-z0-9-]{1,79}$/u.test(themeId)
      ? { publicationDigest, themeId, runtimeOrigin: url.origin }
      : null
  } catch {
    return null
  }
}

export const publishedPackagePreviewContextSchema = z
  .strictObject({
    kind: z.literal("published-package"),
    publicationDigest: packageDigestSchema,
    publication: publicPackagePublicationSchema,
    definitions: z.array(showThemeDefinitionSchema).length(1),
    runtimeUrls: z.record(z.string(), z.string().max(2048)),
    assets: z.array(publishedPackageAssetSchema).max(256),
  })
  .superRefine((context, ctx) => {
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message })
    }
    const pin = context.publication

    if (
      sha256(canonicalJson(pin)) !== context.publicationDigest ||
      sha256(canonicalJson(context.definitions)) !== pin.definitionsDigest ||
      sha256(canonicalJson(context.assets)) !== pin.assetsDigest
    ) {
      fail("PUBLIC_PACKAGE_RECEIPT_DIGEST")
    }

    const definition = context.definitions.at(0)

    if (
      !definition ||
      definition.id !== pin.themeId ||
      definition.version !== pin.themeVersion ||
      definition.kind !== "sandboxed-react" ||
      !definition.runtime ||
      definition.runtime.packageId !== pin.packageId ||
      definition.runtime.version !== pin.packageVersion ||
      definition.runtime.sourceDigest !== pin.sourceDigest ||
      definition.runtime.buildDigest !== pin.buildDigest
    ) {
      fail("PUBLIC_PACKAGE_THEME_PIN")
    }

    const entries = Object.entries(context.runtimeUrls)
    const runtime =
      entries.length === 1 ? readPublicPackageRuntimeUrl(entries[0][1]) : null

    if (
      entries[0]?.[0] !== pin.themeId ||
      !runtime ||
      runtime.themeId !== pin.themeId ||
      runtime.publicationDigest !== context.publicationDigest ||
      runtime.runtimeOrigin !== pin.runtimeOrigin
    ) {
      fail("PUBLIC_PACKAGE_RUNTIME_PIN")
    }

    const inventory = new Map(context.assets.map((asset) => [asset.url, asset]))

    if (
      inventory.size !== context.assets.length ||
      context.assets.reduce((sum, asset) => sum + asset.bytes, 0) > 200_000_000
    ) {
      fail("PUBLIC_PACKAGE_ASSET_BUDGET")
    }

    for (const asset of context.assets) {
      const parsed = readPublicPackageMediaPath(asset.url)

      if (
        !parsed ||
        parsed.catalogueId !== pin.catalogueId ||
        parsed.sourceDigest !== pin.sourceDigest ||
        parsed.sha256 !== asset.sha256
      ) {
        fail("PUBLIC_PACKAGE_ASSET_SCOPE")
      }
    }

    const referenced = new Set<string>()

    for (const asset of definition?.assets ?? []) {
      const entry = inventory.get(asset.url)

      if (
        !entry ||
        entry.sha256 !== asset.sha256 ||
        entry.bytes !== asset.bytes
      ) {
        fail("PUBLIC_PACKAGE_ASSET_PIN")
      }

      referenced.add(asset.url)
    }

    if (referenced.size !== inventory.size) {
      fail("PUBLIC_PACKAGE_ASSET_INVENTORY")
    }
  })

export type PublishedPackagePreviewContext = z.infer<
  typeof publishedPackagePreviewContextSchema
>

/** Bind the public response to its reviewed authored show as well as its SDK bytes. */
export function assertPublishedPackagePreview(input: {
  packageContext: PublishedPackagePreviewContext
  source: { kind: string; catalogueId?: string; immutableRevision: string }
  show: TadaShowV1
}) {
  const context = publishedPackagePreviewContextSchema.parse(
    input.packageContext,
  )
  const theme = input.show.defaults?.showTheme

  if (
    input.source.kind !== "published-demo" ||
    input.source.catalogueId !== context.publication.catalogueId ||
    input.source.immutableRevision !== context.publicationDigest ||
    sha256(canonicalJson(input.show)) !== context.publication.showDigest ||
    !theme ||
    theme.id !== context.publication.themeId ||
    theme.version !== context.publication.themeVersion
  ) {
    throw new Error("PUBLIC_PACKAGE_SHOW_PIN")
  }
}
