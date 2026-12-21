import {
  compositionSelectionKey,
  sequenceAppearanceReferences,
  hasThemeSequence,
} from "../../../core/show-themes/sequence"
import { createShowThemeRegistry } from "../../../core/show-themes/registry"
import type { ShowThemeSelection } from "../../../core/show-themes/selection"
import type { ApplicationPreviewFrame } from "../../../core/show-library/application-preview-schema"
import { applicationThemePreviewContextSchema } from "../../../core/show-library/application-package-preview"
import { requireLibraryValue } from "../../../core/show-library/required"
// oxlint-disable typescript/no-unnecessary-condition -- Persisted optional theme fields are checked at the runtime account boundary.
import { z } from "zod"
import { getClientId } from "@razzia/web/lib/session"
import {
  siteRequest,
  SiteApiError,
  currentAccount,
} from "../../adapters/client"
import { tadaShowV1Schema } from "../../../core/show-authoring-schema"
import { normalizeApplicationPreviewDraft } from "../../../core/show-library/application-preview-input"
import {
  resolveApplicationPreviewPlan,
  getApplicationPreviewManifest,
} from "../../../core/show-library/application-preview-resolve"
import {
  previewSourceSchema,
  type GamePreviewProvider,
  type PreviewPreferences,
} from "./contracts"
import { loadApplicationPreviewRuntime } from "./application-runtime"
import { createApplicationPreviewSession } from "./application-session"
import { type ApplicationCompositionPin } from "../../../core/show-library/application-composition-pin"
import {
  builderDigest,
  parseBuilderDocument,
} from "../../../components/theme-builder/document"

export const sourceSchema = z.strictObject({
  source: previewSourceSchema,
  show: tadaShowV1Schema,
  packageContext: applicationThemePreviewContextSchema.optional(),
  assets: z
    .array(
      z.strictObject({
        url: z.string().max(2048),
        bytes: z.number().int().positive().max(100_000_000),
        sha256: z.string().regex(/^[a-f0-9]{64}$/u),
      }),
    )
    .max(256),
  chapters: z.array(z.unknown()).max(1024),
  sampleData: z.literal(true),
  scopeIds: z.record(z.string().max(160), z.uuid()),
})

export const mediaBindingsSchema = sourceSchema.shape.assets

/** No private cache. Every open and chapter change rechecks the current account. */
export function createAccountPreviewAccess(
  accountId: string,
  purpose: "playback" | "poster" = "playback",
) {
  const read = async (quizId: string, signal: AbortSignal) => {
    if (getClientId() !== accountId) {
      throw new SiteApiError(403, "preview-account-changed")
    }

    const source = sourceSchema.parse(
      await siteRequest(
        `/api/extensions/preview/quizzes/${encodeURIComponent(quizId)}${purpose === "poster" ? "?purpose=poster" : ""}`,
        { signal },
      ),
    )

    if (
      getClientId() !== accountId ||
      source.source.kind !== "account-owned" ||
      source.source.quizId !== quizId
    ) {
      throw new SiteApiError(403, "preview-account-changed")
    }

    return source
  }
  const readComposition = async (
    pin: ApplicationCompositionPin,
    signal: AbortSignal,
  ) => {
    if (getClientId() !== accountId) {
      throw new SiteApiError(403, "preview-account-changed")
    }

    const result = await siteRequest<{
      document: unknown
      digest: string
      version: string
      admission: { rendererBuildSha256: string; assets: unknown }
    }>(
      `/api/themes/builder/${encodeURIComponent(pin.workspaceId)}/documents/${encodeURIComponent(pin.documentId)}/published/${encodeURIComponent(pin.version)}`,
      { signal },
    )
    const document = parseBuilderDocument(result.document)

    if (
      getClientId() !== accountId ||
      document.id !== pin.documentId ||
      result.version !== pin.version ||
      result.digest !== pin.digest ||
      builderDigest(document) !== pin.digest ||
      result.admission.rendererBuildSha256 !== pin.rendererBuildSha256
    ) {
      throw new SiteApiError(409, "preview-composition-changed")
    }

    const retainedAssets = mediaBindingsSchema.parse(result.admission.assets)

    if (retainedAssets.length) {
      if (pin.workspaceId !== accountId) {
        throw new SiteApiError(403, "preview-workspace-media-denied")
      }

      const response = await siteRequest<{ assets: unknown }>(
        "/api/extensions/preview/assets",
        {
          method: "POST",
          body: JSON.stringify({
            urls: retainedAssets.map((asset) => asset.url),
          }),
          signal,
        },
      )
      const actual = mediaBindingsSchema.parse(response.assets)

      if (
        getClientId() !== accountId ||
        JSON.stringify(actual) !== JSON.stringify(retainedAssets)
      ) {
        throw new SiteApiError(409, "preview-composition-assets-changed")
      }
    }

    return { registry: document.registry, document: document.content }
  }

  return {
    readSource: read,
    readComposition,
    async readThemeSource(
      quizId: string,
      selection: Pick<ShowThemeSelection, "id" | "version">,
      signal: AbortSignal,
    ) {
      if (getClientId() !== accountId) {
        throw new SiteApiError(403, "preview-account-changed")
      }

      const source = sourceSchema.parse(
        await siteRequest(
          `/api/extensions/preview/quizzes/${encodeURIComponent(quizId)}/theme`,
          { method: "POST", body: JSON.stringify(selection), signal },
        ),
      )

      if (
        getClientId() !== accountId ||
        source.source.kind !== "account-owned" ||
        source.source.quizId !== quizId ||
        source.show.defaults?.showTheme?.id !== selection.id ||
        source.show.defaults.showTheme.version !== selection.version
      ) {
        throw new SiteApiError(403, "preview-account-changed")
      }

      return source
    },
    async authorizeMedia(urls: string[], signal: AbortSignal) {
      if (getClientId() !== accountId) {
        throw new SiteApiError(403, "preview-account-changed")
      }

      const result = await siteRequest<{ assets: unknown }>(
        "/api/extensions/preview/assets",
        { method: "POST", body: JSON.stringify({ urls }), signal },
      )
      const assets = mediaBindingsSchema.parse(result.assets)

      if (
        getClientId() !== accountId ||
        JSON.stringify(assets.map((asset) => asset.url)) !==
          JSON.stringify(urls)
      ) {
        throw new SiteApiError(403, "preview-assets-changed")
      }

      return assets
    },
    async assertSession(signal: AbortSignal) {
      if (getClientId() !== accountId) {
        throw new SiteApiError(403, "preview-account-changed")
      }

      const account = await currentAccount(signal)

      if (
        account.id !== accountId ||
        !account.verified ||
        getClientId() !== accountId
      ) {
        throw new SiteApiError(403, "preview-account-changed")
      }
    },
  }
}

export function createAccountPreviewProvider(
  accountId: string,
  purpose: "playback" | "poster" = "playback",
): GamePreviewProvider {
  return createStoredGamePreviewProvider(() =>
    createAccountPreviewAccess(accountId, purpose),
  )
}

export type StoredGamePreviewAccess = Pick<
  ReturnType<typeof createAccountPreviewAccess>,
  "readSource" | "readComposition" | "authorizeMedia"
> &
  Partial<
    Pick<ReturnType<typeof createAccountPreviewAccess>, "readThemeSource">
  >

/** The source authorization changes; renderer, engine, clock and lifecycle do not. */
export function createStoredGamePreviewProvider(
  createAccess: (quizId: string) => StoredGamePreviewAccess,
  runtimeMode: Parameters<typeof loadApplicationPreviewRuntime>[1] = false,
): GamePreviewProvider {
  return {
    async open(
      selection,
      signal,
      preferences: Readonly<PreviewPreferences> = {
        locale: "en",
        reducedMotion: false,
      },
    ) {
      if (selection.kind !== "account-owned") {
        return { status: "unavailable", reason: "source-unavailable" }
      }

      const access = createAccess(selection.quizId)
      const { readSource: read, readComposition } = access

      try {
        const selectionQuizId = selection.quizId
        const source = await read(selection.quizId, signal)
        let { packageContext } = source
        let packageReceiptAt = Date.now()
        let authoredTheme:
          Pick<ShowThemeSelection, "id" | "version"> | undefined = undefined
        let authoredThemeBinding: string | undefined = undefined
        let themeRequest = 0
        const packageBinding = (context: typeof packageContext) => {
          if (!context) {
            return undefined
          }

          const { runtimeUrls: _tickets, ...immutable } = context

          return JSON.stringify(immutable)
        }
        const draft = normalizeApplicationPreviewDraft(
          {
            source: source.source,
            show: source.show,
            assets: source.assets,
            ...(packageContext ? { packageContext } : {}),
          },
          { role: "spectator", ...preferences },
        )
        const plan = resolveApplicationPreviewPlan(draft)

        if (plan.resolution.kind === "unavailable") {
          return { status: "unavailable", reason: "renderer-unavailable" }
        }

        const mixed = hasThemeSequence(source.show.cards)
        const pin = source.show.defaults?.showComposition
        const registry = createShowThemeRegistry(
          source.packageContext?.definitions,
        )
        const appearances: Record<
          string,
          NonNullable<ApplicationPreviewFrame["appearance"]>
        > = {}
        const references = sequenceAppearanceReferences(
          source.show.defaults,
          source.show.cards,
        )
        await references.reduce<Promise<void>>(async (previous, reference) => {
          await previous
          const { selection: themeSelection, composition } = reference

          if (!composition) {
            return
          }

          if (!themeSelection) {
            throw new SiteApiError(409, "preview-theme-changed")
          }

          const definition = registry.get(
            themeSelection.id,
            themeSelection.version,
          )
          const rendererPin = getApplicationPreviewManifest().pins.find(
            (entry) => entry.renderer.id === definition?.rendererId,
          )
          const expectedBuild =
            definition?.kind === "sandboxed-react"
              ? definition.runtime?.buildDigest
              : rendererPin?.rendererBuildSha256

          if (
            !expectedBuild ||
            expectedBuild !== composition.rendererBuildSha256
          ) {
            throw new SiteApiError(409, "preview-composition-changed")
          }

          const published = await readComposition(composition, signal)

          if (
            published.document.selection.id !== themeSelection.id ||
            published.document.selection.version !== themeSelection.version
          ) {
            throw new SiteApiError(409, "preview-theme-changed")
          }

          const isBase =
            pin &&
            compositionSelectionKey(pin) ===
              compositionSelectionKey(composition)
          appearances[compositionSelectionKey(composition)] = {
            ...published,
            document: {
              ...published.document,
              selection: isBase ? themeSelection : published.document.selection,
            },
          }
        }, Promise.resolve())
        const appearance = pin
          ? appearances[compositionSelectionKey(pin)]
          : undefined
        const runtime = await loadApplicationPreviewRuntime(signal, runtimeMode)
        signal.throwIfAborted()
        const session = createApplicationPreviewSession({
          fullPlayback: true,
          source: source.source,
          show: draft.show,
          scopeIds: source.scopeIds,
          plan,
          preferences,
          runtime,
          ...(mixed ? { sequenceAppearances: appearances } : {}),
          getPackageContext: () => packageContext,
          authorizeTheme: async (themeSelection, nextSignal) => {
            if (!access.readThemeSource) {
              return
            }

            themeRequest += 1
            const request = themeRequest
            const selected = {
              id: themeSelection.id,
              version: themeSelection.version,
            }
            const latest = await access.readThemeSource(
              selectionQuizId,
              selected,
              nextSignal,
            )

            if (request !== themeRequest || nextSignal.aborted) {
              throw new DOMException("Theme preview cancelled", "AbortError")
            }

            if (
              latest.source.immutableRevision !==
              source.source.immutableRevision
            ) {
              throw new SiteApiError(409, "preview-source-changed")
            }

            ;({ packageContext } = latest)
            authoredTheme = selected
            authoredThemeBinding = packageBinding(latest.packageContext)
            packageReceiptAt = Date.now()
          },
          authorizeMedia: (urls, nextSignal) =>
            access.authorizeMedia(urls, nextSignal),
          revalidate: async (nextSignal) => {
            const latest = await read(selection.quizId, nextSignal)

            if (
              latest.source.immutableRevision !==
                source.source.immutableRevision ||
              JSON.stringify(latest.assets) !== JSON.stringify(source.assets) ||
              packageBinding(latest.packageContext) !==
                packageBinding(source.packageContext)
            ) {
              throw new SiteApiError(409, "preview-source-changed")
            }

            if (authoredTheme && access.readThemeSource) {
              const selected = authoredTheme
              const authored = await access.readThemeSource(
                selectionQuizId,
                selected,
                nextSignal,
              )

              if (authoredTheme === selected) {
                if (
                  authored.source.immutableRevision !==
                    source.source.immutableRevision ||
                  packageBinding(authored.packageContext) !==
                    authoredThemeBinding
                ) {
                  throw new SiteApiError(409, "preview-theme-changed")
                }

                if (Date.now() - packageReceiptAt > 240_000) {
                  ;({ packageContext } = authored)
                  packageReceiptAt = Date.now()
                }
              }
            } else if (Date.now() - packageReceiptAt > 240_000) {
              ;({ packageContext } = latest)
              packageReceiptAt = Date.now()
            }

            await references.reduce<Promise<void>>(
              async (previous, { composition }) => {
                await previous

                if (composition) {
                  await readComposition(composition, nextSignal)
                }
              },
              Promise.resolve(),
            )
          },
        })

        if (appearance && !mixed) {
          try {
            await requireLibraryValue(session.setAppearance?.bind(session))(
              appearance,
              signal,
            )
          } catch (error) {
            await session.dispose()
            throw error
          }
        }

        return { status: "ready", session }
      } catch (error) {
        if (signal.aborted) {
          throw error
        }

        return {
          status: "unavailable",
          reason:
            error instanceof SiteApiError
              ? ((
                  {
                    401: "access-denied",
                    403: "access-denied",
                    409: "stale-revision",
                  } as const
                )[error.status as 401 | 403 | 409] ?? "source-unavailable")
              : "source-unavailable",
        }
      }
    },
  }
}
