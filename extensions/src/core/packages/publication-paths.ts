/** Only these reviewed catalogue identities can acquire a public SDK publication. */
export const PUBLIC_PACKAGE_TARGETS = {
  "staff-party": {
    packageId: "staff-party-original",
    // 1.3.0 is ready but waits for the owner to approve its pictures.
    version: "1.2.1",
    themeId: "staff-party-original",
  },
  "office-plot-twist": {
    packageId: "office-plot-twist-original",
    version: "1.0.3",
    themeId: "office-plot-twist-atelier",
  },
  "number-quest": {
    packageId: "number-quest-original",
    version: "1.2.0",
    themeId: "number-quest-original",
  },
  "time-travellers": {
    packageId: "time-travellers-original",
    version: "1.0.0",
    themeId: "time-travellers-original",
  },
} as const

export type PublicPackageCatalogueId = keyof typeof PUBLIC_PACKAGE_TARGETS

export function publicPackageTarget(catalogueId: string) {
  return Object.hasOwn(PUBLIC_PACKAGE_TARGETS, catalogueId)
    ? PUBLIC_PACKAGE_TARGETS[catalogueId as PublicPackageCatalogueId]
    : undefined
}

const publicMediaPattern =
  /^\/api\/extensions\/preview\/public-media\/(number-quest|time-travellers|office-plot-twist|staff-party)\/([a-f0-9]{64})\/([a-f0-9]{64})\.(png|jpg|jpeg|webp|gif|mp4|webm|mp3|ogg|wav|m4a|json|lottie|woff2)$/u

/** Public publication syntax only; the reader must still verify the exact inventory. */
export function readPublicPackageMediaPath(value: string) {
  const match = publicMediaPattern.exec(value)

  if (!match) {
    return null
  }

  const [, catalogueId, sourceDigest, sha256, extension] = match

  return { catalogueId, sourceDigest, sha256, extension }
}

export function publicPackageMediaPath(input: {
  catalogueId: PublicPackageCatalogueId
  sourceDigest: string
  sha256: string
  extension: string
}): string {
  const url = `/api/extensions/preview/public-media/${input.catalogueId}/${input.sourceDigest}/${input.sha256}.${input.extension}`

  if (!readPublicPackageMediaPath(url)) {
    throw new Error("PUBLIC_PACKAGE_MEDIA_PATH")
  }

  return url
}
