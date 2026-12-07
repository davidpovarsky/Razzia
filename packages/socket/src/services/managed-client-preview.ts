/** Readonly native preview under the client's current assignment and session. */
import { readStoredPreviewPackage } from "./stored-preview-package"
import type { SessionClaims } from "@razzia/common/types/auth"
import { managedClientGameId } from "@razzia/common/validators/managed-clients"
import {
  ownedMediaPath,
  projectApplicationComposition,
} from "@razzia/extensions/core"
import {
  projectAccountPreviewContent,
  readAccountPreviewSource,
  readAccountPreviewAssets,
  PreviewSourceError,
} from "@razzia/extensions/server"
import { z } from "zod"
import { withAccount } from "./account-scope"
import { getPath } from "./config"
import { requireManagedClientPrincipal } from "./managed-client-games"
import { ManagedClientFailure, ManagedClientStore } from "./managed-clients"
import {
  installedThemeForSelection,
  publishedCompositionForPin,
  readInstalledThemeMedia,
} from "./theme-installation"

function assigned(claims: SessionClaims, quizId: string) {
  const principal = requireManagedClientPrincipal(claims)

  if (
    !managedClientGameId.safeParse(quizId).success ||
    !new ManagedClientStore().assigned(principal.id, principal.ownerId, quizId)
  ) {
    throw new ManagedClientFailure("client-game-unavailable", 404)
  }

  return principal
}

function injections(ownerId: string) {
  return {
    getPath,
    readPackageContext: (
      show: ReturnType<typeof projectAccountPreviewContent>["show"],
      assets: readonly { url: string; bytes: number; sha256: string }[],
    ) => readStoredPreviewPackage(ownerId, show, assets),
    readInstalledMedia: (name: string) =>
      readInstalledThemeMedia(ownerId, name),
  }
}

function appearance(
  ownerId: string,
  show: ReturnType<typeof projectAccountPreviewContent>["show"],
) {
  const pin = show.defaults?.showComposition

  if (!pin) {
    return undefined
  }

  const published = publishedCompositionForPin(ownerId, pin)

  if (
    !published ||
    published.document.selection.id !== show.defaults?.showTheme?.id ||
    published.document.selection.version !== show.defaults?.showTheme?.version
  ) {
    throw new ManagedClientFailure("client-game-theme-unavailable", 409)
  }

  return projectApplicationComposition(
    { registry: published.registry, document: published.document },
    false,
  )
}

function privateMediaUrls(
  value: unknown,
  urls = new Set<string>(),
): Set<string> {
  if (typeof value === "string") {
    if (ownedMediaPath(value)) {
      urls.add(value)
    }
  } else if (Array.isArray(value)) {
    value.forEach((item) => privateMediaUrls(item, urls))
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((item) => privateMediaUrls(item, urls))
  }

  return urls
}

function selectedMediaUrls(
  ownerId: string,
  show: ReturnType<typeof projectAccountPreviewContent>["show"],
) {
  const urls = privateMediaUrls(show)
  privateMediaUrls(appearance(ownerId, show), urls)
  const theme = installedThemeForSelection(ownerId, show.defaults?.showTheme)
  privateMediaUrls(theme?.assets, urls)

  return urls
}

async function readAssigned<T>(
  claims: SessionClaims,
  quizId: string,
  read: (ownerId: string) => T,
) {
  if (process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true") {
    throw new ManagedClientFailure("client-game-unavailable", 404)
  }

  const principal = assigned(claims, quizId)

  try {
    return await withAccount(principal.ownerId, () => read(principal.ownerId))
  } catch (error) {
    if (error instanceof ManagedClientFailure) {
      throw error
    }

    throw new ManagedClientFailure(
      "client-game-unavailable",
      error instanceof PreviewSourceError && error.status === 409 ? 409 : 404,
    )
  }
}

export function readManagedClientPreview(
  claims: SessionClaims,
  quizId: string,
) {
  return readAssigned(claims, quizId, (ownerId) => {
    const source = readAccountPreviewSource(injections(ownerId), quizId)
    // A stale/missing pinned publication must fail before any runtime opens.
    appearance(ownerId, source.show)

    return source
  })
}

export function readManagedClientPreviewAppearance(
  claims: SessionClaims,
  quizId: string,
) {
  return readAssigned(claims, quizId, (ownerId) => {
    const source = projectAccountPreviewContent({ getPath }, quizId)
    const selected = appearance(ownerId, source.show)

    if (!selected) {
      throw new ManagedClientFailure("client-game-theme-unavailable", 404)
    }

    return { pin: source.show.defaults?.showComposition, appearance: selected }
  })
}

const mediaRequest = z.strictObject({
  urls: z.array(z.string().max(2048)).max(256),
})

export function readManagedClientPreviewAssets(
  claims: SessionClaims,
  quizId: string,
  input: unknown,
) {
  const request = mediaRequest.safeParse(input)

  if (!request.success) {
    throw new ManagedClientFailure("client-invalid-request", 400)
  }

  return readAssigned(claims, quizId, (ownerId) => {
    const source = projectAccountPreviewContent({ getPath }, quizId)
    const urls = selectedMediaUrls(ownerId, source.show)

    if (request.data.urls.some((url) => !urls.has(url))) {
      throw new ManagedClientFailure("client-game-unavailable", 404)
    }

    return {
      assets: readAccountPreviewAssets(injections(ownerId), request.data.urls),
    }
  })
}

/** Media tags carry the same HttpOnly session; grant only exact assigned references.
 * No room is created and no owner credential or general media permission is issued.
 * Re-reading assignments also makes revocation effective for an already open preview.
 */
export async function managedClientPreviewMediaOwner(
  claims: SessionClaims,
  name: string,
) {
  if (process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true") {
    return null
  }

  const principal = requireManagedClientPrincipal(claims)
  const client = new ManagedClientStore().get(principal.ownerId, principal.id)

  return withAccount(principal.ownerId, () => {
    for (const quizId of client.gameIds) {
      try {
        const source = projectAccountPreviewContent({ getPath }, quizId)
        const urls = selectedMediaUrls(principal.ownerId, source.show)

        if ([...urls].some((url) => ownedMediaPath(url) === `/media/${name}`)) {
          return principal.ownerId
        }
      } catch {
        // An unavailable assigned game grants nothing, but other assignments remain usable.
      }
    }

    return null
  })
}
