/** Native stored-game preview receives only its selected installed package theme. */
import {
  ownedMediaPath,
  showThemeRegistry,
  type TadaShowV1,
} from "@razzia/extensions/core"
import {
  issueRuntimeAccess,
  PreviewSourceError,
  readAccountPreviewAssets,
} from "@razzia/extensions/server"
import { getPath } from "./config"
import {
  packageInstallerEnabled,
  packageRuntimeEnabled,
  packageRuntimeSecret,
  packageStore,
} from "./package-installation"
import {
  installedThemeForSelection,
  readInstalledThemeMedia,
} from "./theme-installation"

export function readStoredPreviewPackage(
  ownerId: string,
  show: TadaShowV1,
  sourceAssets: readonly { url: string; bytes: number; sha256: string }[],
) {
  const selection = show.defaults?.showTheme

  if (
    !selection ||
    showThemeRegistry.get(selection.id, selection.version) ||
    !packageInstallerEnabled()
  ) {
    return undefined
  }

  const definition = installedThemeForSelection(ownerId, selection)

  if (!definition) {
    throw new PreviewSourceError(409)
  }

  const store = packageStore()
  const rows = store.db
    .prepare(
      "SELECT upload FROM packages WHERE tenant=? AND phase='installed' AND EXISTS (SELECT 1 FROM json_each(packages.definitions) WHERE json_extract(value,'$.id')=? AND json_extract(value,'$.version')=?)",
    )
    .all(ownerId, selection.id, selection.version)

  if (!rows.length) {
    return undefined
  }

  if (rows.length !== 1) {
    throw new PreviewSourceError(409)
  }

  const uploadId = String(rows[0].upload)
  const principal = { tenantId: ownerId, userId: ownerId, grants: [] }
  const receipt = store.details(principal, uploadId)

  if (
    !receipt.buildDigest ||
    (definition.sandbox && !packageRuntimeEnabled())
  ) {
    throw new PreviewSourceError(409)
  }

  if (
    definition.runtime &&
    (definition.runtime.sourceDigest !== receipt.sourceDigest ||
      definition.runtime.buildDigest !== receipt.buildDigest)
  ) {
    throw new PreviewSourceError(409)
  }

  const retained = readAccountPreviewAssets(
    {
      getPath,
      readInstalledMedia: (name) => readInstalledThemeMedia(ownerId, name),
    },
    [...new Set(definition.assets.map((asset) => asset.url))],
  )
  for (const asset of definition.assets) {
    const actual = retained.find((item) => item.url === asset.url)

    if (actual?.sha256 !== asset.sha256 || actual.bytes !== asset.bytes) {
      throw new PreviewSourceError(409)
    }
  }
  const assets = new Map(
    sourceAssets
      .filter((asset) => ownedMediaPath(asset.url))
      .map((asset) => [asset.url, asset]),
  )
  for (const asset of retained) {
    const existing = assets.get(asset.url)

    if (
      existing &&
      (existing.sha256 !== asset.sha256 || existing.bytes !== asset.bytes)
    ) {
      throw new PreviewSourceError(409)
    }

    assets.set(asset.url, asset)
  }
  const runtimeUrls: Record<string, string> = {}

  if (definition.sandbox) {
    const origin = process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN
    const parent = process.env.TADAZZ_PACKAGE_PARENT_ORIGIN

    if (
      !origin ||
      !parent ||
      new URL(origin).protocol !== "https:" ||
      new URL(origin).origin === new URL(parent).origin
    ) {
      throw new PreviewSourceError(409)
    }

    const ticket = issueRuntimeAccess(
      store,
      principal,
      uploadId,
      packageRuntimeSecret(),
      definition.id,
    )
    runtimeUrls[definition.id] =
      `${new URL(origin).origin}/render?ticket=${encodeURIComponent(ticket)}&theme=${encodeURIComponent(definition.id)}`
  }

  return {
    uploadId,
    revision: receipt.revision,
    sourceDigest: receipt.sourceDigest,
    buildDigest: receipt.buildDigest,
    definitions: [definition],
    runtimeUrls,
    assets: [...assets.values()],
  }
}
