import {
  publicPackageTarget,
  readPublicPackageMediaPath,
} from "../../core/packages/publication-paths"
import { readPublicPackageRuntimeOrigin } from "../../core/show-library/public-package-publication"
import {
  readPublicationIndex,
  readPublicPackageMedia,
  readPublicPackagePublication,
} from "./public-publication"
import { PackageError } from "./error"

/** Separate, explicitly mounted deployment publications; never a tenant package store. */
function publicConfiguration() {
  const root = process.env.TADAZZ_PUBLIC_PACKAGE_ROOT

  if (!root || process.env.TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED === "false") {
    return null
  }

  const runtimeOrigin = process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN ?? ""
  const parentOrigin = process.env.TADAZZ_PACKAGE_PARENT_ORIGIN ?? ""

  if (
    !readPublicPackageRuntimeOrigin(runtimeOrigin) ||
    !readPublicPackageRuntimeOrigin(parentOrigin) ||
    runtimeOrigin === parentOrigin ||
    !root.startsWith("/")
  ) {
    throw new PackageError("PUBLIC_PACKAGE_CONFIGURATION", 409)
  }

  return { root, runtimeOrigin }
}

export function publicPackageConfigured(catalogueId: string) {
  // A deployment can enable a single reviewed package while legacy previews remain in service.
  const enabled = process.env.TADAZZ_PUBLIC_PACKAGE_IDS?.split(",")

  // Existing mounts predate Staff Party. Opt in only with a reviewed publication.
  if (catalogueId === "staff-party" && !enabled) {
    return false
  }

  if (enabled && !enabled.includes(catalogueId)) {
    return false
  }

  return Boolean(
    publicPackageTarget(catalogueId) && process.env.TADAZZ_PUBLIC_PACKAGE_ROOT,
  )
}

export function readConfiguredPublicPackage(catalogueId: string) {
  const config = publicConfiguration()

  return config
    ? readPublicPackagePublication({ ...config, catalogueId })
    : null
}

export function readConfiguredPublicRuntime(publicationDigest: string) {
  if (!/^[a-f0-9]{64}$/u.test(publicationDigest)) {
    return null
  }

  const config = publicConfiguration()

  if (!config) {
    return null
  }

  const entry = readPublicationIndex(config.root).entries.find(
    (value) => value.enabled && value.publicationDigest === publicationDigest,
  )

  return entry
    ? readPublicPackagePublication({
        ...config,
        catalogueId: entry.catalogueId,
      })
    : null
}

const mediaTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  json: "application/json",
  lottie: "application/zip",
  woff2: "font/woff2",
}

export function readConfiguredPublicMedia(url: string) {
  const parsed = readPublicPackageMediaPath(url)

  if (!parsed) {
    return null
  }

  const published = readConfiguredPublicPackage(parsed.catalogueId)

  if (
    !published ||
    published.context.publication.sourceDigest !== parsed.sourceDigest
  ) {
    return null
  }

  const media = readPublicPackageMedia(published, url)

  return media
    ? { bytes: media.bytes, type: mediaTypes[media.extension] }
    : null
}
