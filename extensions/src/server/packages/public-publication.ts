import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import {
  PACKAGE_LIMITS,
  packageDigestSchema,
} from "../../core/packages/manifest"
import {
  PUBLIC_PACKAGE_TARGETS,
  publicPackageMediaPath,
  publicPackageTarget,
  readPublicPackageMediaPath,
  type PublicPackageCatalogueId,
} from "../../core/packages/publication-paths"
import {
  assertPublishedPackagePreview,
  publicPackagePublicationSchema,
  RELEASED_OFFICE_PUBLICATION_DIGEST,
  readPublicPackageRuntimeOrigin,
  publishedPackagePreviewContextSchema,
  type PublishedPackagePreviewContext,
} from "../../core/show-library/public-package-publication"
import { isWithheldPublicMedia } from "../../core/packages/withheld-media"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import { canonicalJson } from "../../core/show-library/digest"
import { tadaShowV1Schema } from "../../core/show-authoring-schema"
import { showThemeDefinitionSchema } from "../../core/show-themes/definition"
import { inspectPackage } from "./preflight"
import { packageMediaName, rewritePackageReferences } from "./references"
import { packageSha, unpackPackage, type PortablePackage } from "./archive"
import { PackageError } from "./error"

const digestJson = (value: unknown) => packageSha(canonicalJson(value))
const buildSchema = z.record(
  z.string(),
  z
    .strictObject({
      js: z.string().min(1).max(3_000_000),
      css: z.string().max(3_000_000),
      assets: z
        .record(z.string().max(512), z.string().max(8_000_000))
        .refine((assets) => Object.keys(assets).length <= PACKAGE_LIMITS.files),
    })
    .superRefine((entry, ctx) => {
      if (
        entry.js.length + entry.css.length > 3_000_000 ||
        /<\/script/iu.test(entry.js) ||
        /<\/style/iu.test(entry.css)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "PUBLIC_PACKAGE_WORKER_OUTPUT",
        })
      }
    }),
)
const buildReceiptSchema = z.object({
  sourceDigest: packageDigestSchema,
  outputDigest: packageDigestSchema,
  mediaValidated: z.literal(true),
  error: z.never().optional(),
})

export const publicPackageReviewSchema = z.strictObject({
  formatVersion: z.literal(1),
  publication: publicPackagePublicationSchema,
  reviewer: z.string().trim().min(1).max(160),
  reviewedAt: z.iso.datetime(),
  rightsReviewed: z.literal(true),
  contentReviewed: z.literal(true),
  accessibilityReviewed: z.literal(true),
  performanceReviewed: z.literal(true),
})

const publicationIndexSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    entries: z
      .array(
        z.strictObject({
          catalogueId: z.enum([
            "number-quest",
            "time-travellers",
            "office-plot-twist",
            "staff-party",
          ]),
          publicationDigest: packageDigestSchema,
          enabled: z.boolean(),
        }),
      )
      .max(32),
  })
  .superRefine((value, ctx) => {
    const active = value.entries.filter((entry) => entry.enabled)

    if (
      new Set(active.map((entry) => entry.catalogueId)).size !==
        active.length ||
      new Set(value.entries.map((entry) => entry.publicationDigest)).size !==
        value.entries.length
    ) {
      ctx.addIssue({ code: "custom", message: "PUBLIC_PACKAGE_INDEX_CONFLICT" })
    }
  })

export type PublicPackageIndex = z.infer<typeof publicationIndexSchema>

export interface VerifiedPublicPackage {
  readonly context: PublishedPackagePreviewContext
  readonly show: z.infer<typeof tadaShowV1Schema>
}

const verified = new WeakMap<
  VerifiedPublicPackage,
  { source: Buffer; build: Buffer; pkg: PortablePackage }
>()

function freezeJson<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freezeJson)
    Object.freeze(value)
  }

  return value
}

/** A reader never creates a directory, decodes executable code, starts a worker or writes. */
export function readPublicationFile(file: string, maximum: number): Buffer {
  const descriptor = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
  )

  try {
    const stat = fs.fstatSync(descriptor)

    if (!stat.isFile() || stat.size <= 0 || stat.size > maximum) {
      throw new PackageError("PUBLIC_PACKAGE_FILE", 409)
    }

    const bytes = fs.readFileSync(descriptor)

    if (bytes.length !== stat.size) {
      throw new PackageError("PUBLIC_PACKAGE_FILE_CHANGED", 409)
    }

    return bytes
  } finally {
    fs.closeSync(descriptor)
  }
}

export function readPublicationIndex(root: string): PublicPackageIndex {
  const stat = fs.lstatSync(root)

  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o022) !== 0
  ) {
    throw new PackageError("PUBLIC_PACKAGE_ROOT", 409)
  }

  return publicationIndexSchema.parse(
    JSON.parse(
      readPublicationFile(path.join(root, "index.json"), 16_384).toString(),
    ),
  )
}

export function bindPublicPackageShow(catalogueId: PublicPackageCatalogueId) {
  const example = getPublicDemo(catalogueId)
  const target = PUBLIC_PACKAGE_TARGETS[catalogueId]

  if (!example) {
    throw new PackageError("PUBLIC_PACKAGE_CATALOGUE", 404)
  }

  const show = structuredClone(example.show)
  show.defaults = {
    ...show.defaults,
    showTheme: {
      ...show.defaults.showTheme,
      id: target.themeId,
      version: target.version,
    },
  }

  return {
    catalogueShowDigest: digestJson(example.show),
    show: tadaShowV1Schema.parse(show),
  }
}

// These MIME types and selection rules are the unchanged trusted package-builder contract.
const embeddedMediaTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  woff2: "font/woff2",
  json: "application/json",
  lottie: "application/zip",
}

function assertEmbeddedAssets(input: {
  pkg: PortablePackage
  definition: z.infer<typeof showThemeDefinitionSchema>
  assets: Record<string, string>
  publicUrl: (assetPath: string) => string
}) {
  const kinds = new Set(["image", "font", "lottie"])
  const requested = new Set(input.definition.sandbox?.assetPaths ?? [])

  for (const reference of requested) {
    if (
      !input.pkg.manifest.files.some(
        (file) => file.path === reference && kinds.has(file.kind),
      )
    ) {
      throw new PackageError("PUBLIC_PACKAGE_EMBEDDED_ASSET_PIN", 409)
    }
  }

  const expected = new Map<string, string>()

  for (const file of input.pkg.manifest.files) {
    if (
      !kinds.has(file.kind) ||
      (!requested.has(file.path) &&
        !input.definition.assets.some(
          (asset) => asset.url === input.publicUrl(file.path),
        ))
    ) {
      continue
    }

    const type = embeddedMediaTypes[file.path.split(".").at(-1) ?? ""]
    const bytes = input.pkg.files.get(file.path)

    if (!type || !bytes) {
      throw new PackageError("PUBLIC_PACKAGE_EMBEDDED_ASSET_PIN", 409)
    }

    expected.set(file.path, `data:${type};base64,${bytes.toString("base64")}`)
  }

  if (
    Object.keys(input.assets).length !== expected.size ||
    [...expected].some(([name, value]) => input.assets[name] !== value)
  ) {
    throw new PackageError("PUBLIC_PACKAGE_EMBEDDED_ASSET_PIN", 409)
  }
}

function materialize(input: {
  catalogueId: PublicPackageCatalogueId
  pkg: PortablePackage
  build: Buffer
  buildReceipt: unknown
  qaEvidence: Buffer
  runtimeOrigin: string
  readPublicationDigest?: string
  releasedShow?: unknown
}) {
  const currentTarget = PUBLIC_PACKAGE_TARGETS[input.catalogueId]
  const target =
    input.catalogueId === "office-plot-twist" &&
    input.readPublicationDigest === RELEASED_OFFICE_PUBLICATION_DIGEST
      ? { ...currentTarget, version: "1.0.0" }
      : currentTarget
  const { pkg } = input
  const runtimeOrigin = readPublicPackageRuntimeOrigin(input.runtimeOrigin)
  const receipt = buildReceiptSchema.parse(input.buildReceipt)
  const content = pkg.manifest.contents.at(0)

  if (
    !runtimeOrigin ||
    pkg.manifest.id !== target.packageId ||
    pkg.manifest.version !== target.version ||
    pkg.manifest.contents.length !== 1 ||
    content?.id !== target.themeId ||
    content.kind !== "sandboxed-react-theme" ||
    receipt.sourceDigest !== pkg.sourceDigest ||
    receipt.outputDigest !== packageSha(input.build) ||
    input.build.length > 8_000_000 ||
    !input.qaEvidence.length ||
    input.qaEvidence.length > 2_000_000
  ) {
    throw new PackageError("PUBLIC_PACKAGE_SOURCE_BUILD_PIN", 409)
  }

  const bundle = buildSchema.parse(JSON.parse(input.build.toString("utf8")))

  if (
    Object.keys(bundle).length !== 1 ||
    !Object.hasOwn(bundle, target.themeId)
  ) {
    throw new PackageError("PUBLIC_PACKAGE_BUILD_SCOPE", 409)
  }

  const descriptor = pkg.files.get(content.path)

  if (!descriptor || descriptor.length > 2_000_000) {
    throw new PackageError("PUBLIC_PACKAGE_DEFINITION", 409)
  }

  const publicUrl = (assetPath: string) => {
    const file = pkg.manifest.files.find((entry) => entry.path === assetPath)

    if (!file || ["source", "style", "descriptor"].includes(file.kind)) {
      throw new PackageError("PUBLIC_PACKAGE_MEDIA", 409)
    }

    return publicPackageMediaPath({
      catalogueId: input.catalogueId,
      sourceDigest: pkg.sourceDigest,
      sha256: file.sha256,
      extension: assetPath.split(".").at(-1)?.toLowerCase() ?? "",
    })
  }
  const document = rewritePackageReferences(
    JSON.parse(descriptor.toString("utf8")),
    content.path,
    publicUrl,
  )
  const definition = showThemeDefinitionSchema.parse({
    ...showThemeDefinitionSchema.parse(document),
    runtime: {
      packageId: target.packageId,
      version: target.version,
      sourceDigest: pkg.sourceDigest,
      buildDigest: receipt.outputDigest,
    },
  })
  assertEmbeddedAssets({
    pkg,
    definition,
    assets: bundle[target.themeId].assets,
    publicUrl,
  })
  const assets = [
    ...new Map(
      definition.assets.map((asset) => [
        asset.url,
        { url: asset.url, sha256: asset.sha256, bytes: asset.bytes },
      ]),
    ).values(),
  ].sort((a, b) => a.url.localeCompare(b.url))
  // The reviewed historical show is part of the immutable publication record.
  // Current catalogue edits must not invalidate an already released publication.
  const bound =
    input.readPublicationDigest === RELEASED_OFFICE_PUBLICATION_DIGEST &&
    input.catalogueId === "office-plot-twist"
      ? (() => {
          const show = tadaShowV1Schema.parse(input.releasedShow)
          return { show, catalogueShowDigest: digestJson(show) }
        })()
      : bindPublicPackageShow(input.catalogueId)
  const { catalogueShowDigest, show } = bound
  const definitions = [definition]
  const publication = publicPackagePublicationSchema.parse({
    formatVersion: 1,
    catalogueId: input.catalogueId,
    packageId: target.packageId,
    packageVersion: target.version,
    themeId: target.themeId,
    themeVersion: target.version,
    sourceDigest: pkg.sourceDigest,
    buildDigest: receipt.outputDigest,
    runtimeOrigin,
    catalogueShowDigest,
    showDigest: digestJson(show),
    definitionsDigest: digestJson(definitions),
    assetsDigest: digestJson(assets),
    qaEvidenceSha256: packageSha(input.qaEvidence),
  })

  return { publication, definitions, assets, show }
}

/** Explicit administrative preparation; never called by a public request. */
export function preparePublicPackagePublication(input: {
  catalogueId: PublicPackageCatalogueId
  source: Buffer
  build: Buffer
  buildReceipt: unknown
  qaEvidence: Buffer
  runtimeOrigin: string
}) {
  const { pkg } = inspectPackage(input.source)

  // Only new publications are refused: games saved on Office 1.0.0 still read it.
  if (pkg.manifest.files.some((file) => isWithheldPublicMedia(file.sha256))) {
    throw new PackageError("PUBLIC_PACKAGE_WITHHELD_MEDIA", 409)
  }

  return materialize({ ...input, pkg })
}

function publicationRuntimeUrl(
  runtimeOrigin: string,
  publicationDigest: string,
  themeId: string,
) {
  const url = new URL("/render", runtimeOrigin)
  url.searchParams.set("publication", publicationDigest)
  url.searchParams.set("theme", themeId)

  return url.toString()
}

export function readPublicPackagePublication(input: {
  root: string
  runtimeOrigin: string
  catalogueId: string
}): VerifiedPublicPackage | null {
  if (!publicPackageTarget(input.catalogueId)) {
    return null
  }

  const index = readPublicationIndex(input.root)
  const entry = index.entries.find(
    (value) => value.enabled && value.catalogueId === input.catalogueId,
  )

  if (!entry) {
    return null
  }

  const root = path.join(input.root, entry.publicationDigest)
  const stat = fs.lstatSync(root)

  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o022) !== 0
  ) {
    throw new PackageError("PUBLIC_PACKAGE_DIRECTORY", 409)
  }

  const source = readPublicationFile(
    path.join(root, "source.tadazz"),
    PACKAGE_LIMITS.archiveBytes,
  )
  const build = readPublicationFile(path.join(root, "bundle.json"), 8_000_000)
  const review = publicPackageReviewSchema.parse(
    JSON.parse(
      readPublicationFile(path.join(root, "review.json"), 32_768).toString(),
    ),
  )
  const declaration = JSON.parse(
    readPublicationFile(
      path.join(root, "publication.json"),
      2_000_000,
    ).toString(),
  ) as { show?: unknown }
  const record = materialize({
    catalogueId: entry.catalogueId,
    releasedShow: declaration.show,
    runtimeOrigin: input.runtimeOrigin,
    readPublicationDigest: entry.publicationDigest,
    pkg: unpackPackage(source),
    build,
    buildReceipt: JSON.parse(
      readPublicationFile(
        path.join(root, "build-result.json"),
        65_536,
      ).toString(),
    ),
    qaEvidence: readPublicationFile(path.join(root, "qa-evidence"), 2_000_000),
  })
  if (
    digestJson(record.publication) !== entry.publicationDigest ||
    canonicalJson(record.publication) !== canonicalJson(review.publication) ||
    canonicalJson(record) !== canonicalJson(declaration)
  ) {
    throw new PackageError("PUBLIC_PACKAGE_REVIEW_PIN", 409)
  }

  const context = publishedPackagePreviewContextSchema.parse({
    kind: "published-package",
    publicationDigest: entry.publicationDigest,
    publication: record.publication,
    definitions: record.definitions,
    assets: record.assets,
    runtimeUrls: {
      [record.publication.themeId]: publicationRuntimeUrl(
        input.runtimeOrigin,
        entry.publicationDigest,
        record.publication.themeId,
      ),
    },
  })
  const value = freezeJson({ context, show: record.show })
  assertPublishedPackagePreview({
    packageContext: context,
    source: {
      kind: "published-demo",
      catalogueId: entry.catalogueId,
      immutableRevision: entry.publicationDigest,
    },
    show: record.show,
  })
  verified.set(value, { source, build, pkg: unpackPackage(source) })

  return value
}

/** Only a freshly verified registry object can supply bytes to the native installer. */
export function publicPackageInstallBytes(value: VerifiedPublicPackage) {
  const bytes = verified.get(value)

  if (!bytes) {
    throw new PackageError("PUBLIC_PACKAGE_UNVERIFIED", 403)
  }

  return { source: Buffer.from(bytes.source), build: Buffer.from(bytes.build) }
}

export function readPublicPackageMedia(
  value: VerifiedPublicPackage,
  url: string,
) {
  const parsed = readPublicPackageMediaPath(url)
  const bytes = verified.get(value)
  const asset = value.context.assets.find((entry) => entry.url === url)

  if (!parsed || !bytes || !asset) {
    return null
  }

  const file = bytes.pkg.manifest.files.find(
    (entry) =>
      entry.sha256 === asset.sha256 &&
      entry.bytes === asset.bytes &&
      entry.path.split(".").at(-1)?.toLowerCase() === parsed.extension,
  )
  const content = file ? bytes.pkg.files.get(file.path) : undefined

  if (
    !file ||
    ["source", "style", "descriptor"].includes(file.kind) ||
    !content ||
    packageSha(content) !== asset.sha256
  ) {
    throw new PackageError("PUBLIC_PACKAGE_MEDIA_PIN", 409)
  }

  return {
    bytes: Buffer.from(content),
    extension: parsed.extension,
    installedName: packageMediaName(bytes.pkg, file.path),
  }
}

export function readPublicPackageRuntime(
  value: VerifiedPublicPackage,
  themeId: string,
) {
  const bytes = verified.get(value)

  if (!bytes || themeId !== value.context.publication.themeId) {
    throw new PackageError("PUBLIC_PACKAGE_RUNTIME_SCOPE", 403)
  }

  return buildSchema.parse(JSON.parse(bytes.build.toString("utf8")))[themeId]
}
