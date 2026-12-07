import {
  clientRequest,
  readManagedClientSession,
} from "../../adapters/managed-clients"
import { SiteApiError } from "../../adapters/client"
import { applicationAppearanceSchema } from "../../../core/show-library/application-preview-schema"
import { applicationCompositionPinSchema } from "../../../core/show-library/application-composition-pin"
import {
  createStoredGamePreviewProvider,
  sourceSchema,
  mediaBindingsSchema,
  type StoredGamePreviewAccess,
} from "./account-provider"

/** Uses the same native runtime with a current, assigned-client transport. */
export function createManagedClientPreviewProvider(clientId: string) {
  return createStoredGamePreviewProvider((quizId): StoredGamePreviewAccess => {
    const path = `/games/${encodeURIComponent(quizId)}/preview`
    const assertSession = async (signal: AbortSignal) => {
      const session = await readManagedClientSession(signal)

      if (session.client.id !== clientId) {
        throw new SiteApiError(403, "preview-client-changed")
      }
    }

    return {
      async readSource(id, signal) {
        if (id !== quizId) {
          throw new SiteApiError(403, "preview-game-changed")
        }

        await assertSession(signal)
        const source = sourceSchema.parse(await clientRequest(path, { signal }))
        await assertSession(signal)

        if (
          source.source.kind !== "account-owned" ||
          source.source.quizId !== quizId
        ) {
          throw new SiteApiError(403, "preview-game-changed")
        }

        return source
      },
      async readComposition(pin, signal) {
        await assertSession(signal)
        const result = await clientRequest<{
          pin: unknown
          appearance: unknown
        }>(
          `${path}/appearance?pin=${encodeURIComponent(JSON.stringify(pin))}`,
          { signal },
        )
        const actualPin = applicationCompositionPinSchema.parse(result.pin)

        if (JSON.stringify(actualPin) !== JSON.stringify(pin)) {
          throw new SiteApiError(409, "preview-composition-changed")
        }

        const appearance = applicationAppearanceSchema.parse(result.appearance)
        await assertSession(signal)

        return appearance
      },
      async authorizeMedia(urls, signal) {
        await assertSession(signal)
        const result = await clientRequest<{ assets: unknown }>(
          `${path}/assets`,
          {
            method: "POST",
            body: JSON.stringify({ urls }),
            signal,
          },
        )
        const assets = mediaBindingsSchema.parse(result.assets)
        await assertSession(signal)

        if (
          JSON.stringify(assets.map((asset) => asset.url)) !==
          JSON.stringify(urls)
        ) {
          throw new SiteApiError(403, "preview-assets-changed")
        }

        return assets
      },
    }
  }, "managed-client")
}
