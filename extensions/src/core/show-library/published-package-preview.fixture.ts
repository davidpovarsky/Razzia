import classic from "../show-themes/classic.manifest.json" with { type: "json" }
import { RUNTIME_PHASES } from "../packages/protocol"
import {
  PUBLIC_PACKAGE_TARGETS,
  publicPackageMediaPath,
  type PublicPackageCatalogueId,
} from "../packages/publication-paths"
import { tadaShowV1Schema } from "../show-authoring-schema"
import { showThemeDefinitionSchema } from "../show-themes/definition"
import { canonicalJson, sha256 } from "./digest"
import { getPublicDemo } from "./public-demo-catalogue"
import {
  publicPackagePublicationSchema,
  publishedPackagePreviewContextSchema,
} from "./public-package-publication"

/** Synthetic unit receipt only; this is not a publication or visual approval. */
export function publishedPackagePreviewFixture(
  catalogueId: PublicPackageCatalogueId = "number-quest",
  runtimeOrigin = "https://published-sdk.example",
) {
  const target = PUBLIC_PACKAGE_TARGETS[catalogueId]
  const original = getPublicDemo(catalogueId)

  if (!original) {
    throw new Error("Missing synthetic public catalogue game")
  }

  const independent = JSON.parse(
    JSON.stringify(classic).replaceAll(`${classic.id}.`, `${target.themeId}.`),
  ) as typeof classic
  const sourceDigest = "a".repeat(64)
  const buildDigest = "b".repeat(64)
  const definition = showThemeDefinitionSchema.parse({
    ...independent,
    id: target.themeId,
    version: target.version,
    kind: "sandboxed-react",
    rendererId: "tadazz-sandbox-stage",
    sandbox: {
      runtimeApi: 1,
      entry: "theme/entry.tsx",
      roles: ["manager", "player", "spectator"],
      slots: Object.fromEntries(
        RUNTIME_PHASES.map((phase) => [phase, "implemented"]),
      ),
    },
    runtime: {
      packageId: target.packageId,
      version: target.version,
      sourceDigest,
      buildDigest,
    },
    assets: independent.assets.map((asset, index) => {
      const digest = sha256(`unit:${catalogueId}:${index}`)

      return {
        ...asset,
        url: publicPackageMediaPath({
          catalogueId,
          sourceDigest,
          sha256: digest,
          extension: asset.url.slice(asset.url.lastIndexOf(".") + 1),
        }),
        bytes: 64,
        sha256: digest,
      }
    }),
  })
  const show = tadaShowV1Schema.parse({
    ...original.show,
    defaults: {
      ...original.show.defaults,
      showTheme: { id: target.themeId, version: target.version },
    },
  })
  const definitions = [definition]
  const assets = definition.assets.map(
    ({ url, sha256: assetSha256, bytes }) => ({
      url,
      sha256: assetSha256,
      bytes,
    }),
  )
  const publication = publicPackagePublicationSchema.parse({
    formatVersion: 1,
    catalogueId,
    packageId: target.packageId,
    packageVersion: target.version,
    themeId: target.themeId,
    themeVersion: target.version,
    sourceDigest,
    buildDigest,
    runtimeOrigin,
    catalogueShowDigest: sha256(canonicalJson(original.show)),
    showDigest: sha256(canonicalJson(show)),
    definitionsDigest: sha256(canonicalJson(definitions)),
    assetsDigest: sha256(canonicalJson(assets)),
    qaEvidenceSha256: "e".repeat(64),
  })
  const publicationDigest = sha256(canonicalJson(publication))
  const packageContext = publishedPackagePreviewContextSchema.parse({
    kind: "published-package",
    publicationDigest,
    publication,
    definitions,
    runtimeUrls: {
      [target.themeId]: `${runtimeOrigin}/render?publication=${publicationDigest}&theme=${target.themeId}`,
    },
    assets,
  })

  return {
    source: {
      kind: "published-demo" as const,
      catalogueId,
      immutableRevision: publicationDigest,
    },
    show,
    assets,
    packageContext,
  }
}
