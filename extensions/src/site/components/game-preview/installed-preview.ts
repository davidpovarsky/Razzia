import { showThemeRegistry } from "../../../core/show-themes/registry"
import { sequenceAppearanceReferences } from "../../../core/show-themes/sequence"
import type { ApplicationThemePreviewContext } from "../../../core/show-library/application-package-preview"
import type { TadaShowV1Output } from "../../../core/show-authoring-schema"
import { SiteApiError } from "../../adapters/client"
import type { StoredGamePreviewAccess } from "./account-provider"

export function privateSelection(show: TadaShowV1Output) {
  return sequenceAppearanceReferences(show.defaults, show.cards).find(
    ({ selection }) =>
      selection && !showThemeRegistry.get(selection.id, selection.version),
  )?.selection
}

// Keep tickets out of the immutable comparison. They expire independently.
export function previewBinding(context?: ApplicationThemePreviewContext) {
  if (!context) {
    return undefined
  }

  const { runtimeUrls: _tickets, ...immutable } = context

  return JSON.stringify(immutable)
}

export function mergePreviewMedia(
  assets: Array<{ url: string; sha256: string; bytes: number }>,
  context?: ApplicationThemePreviewContext,
) {
  const merged = new Map(assets.map((asset) => [asset.url, asset]))

  for (const asset of context?.assets ?? []) {
    const previous = merged.get(asset.url)

    if (
      previous &&
      (previous.sha256 !== asset.sha256 || previous.bytes !== asset.bytes)
    ) {
      throw new SiteApiError(409, "preview-assets-changed")
    }

    merged.set(asset.url, asset)
  }

  return [...merged.values()]
}

export async function readStoredPreview(
  access: Pick<StoredGamePreviewAccess, "readSource" | "readThemeSource">,
  quizId: string,
  signal: AbortSignal,
) {
  const result = await access.readSource(quizId, signal)
  const selection = result.show.defaults?.showTheme

  if (
    result.packageContext ||
    !access.readThemeSource ||
    !selection ||
    showThemeRegistry.get(selection.id, selection.version)
  ) {
    return result
  }

  // A missing receipt may be refreshed only for this exact saved revision.
  signal.throwIfAborted()
  const latest = await access.readThemeSource(
    quizId,
    { id: selection.id, version: selection.version },
    signal,
  )
  signal.throwIfAborted()

  if (latest.source.immutableRevision !== result.source.immutableRevision) {
    throw new SiteApiError(409, "preview-source-changed")
  }

  return {
    ...result,
    packageContext: latest.packageContext,
    assets: mergePreviewMedia(result.assets, latest.packageContext),
  }
}
