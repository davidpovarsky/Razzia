import { normalizeApplicationPreviewDraft } from "../../../core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../../core/show-library/application-preview-resolve"
import type { GamePreviewProvider } from "./contracts"
import { createApplicationPreviewSession } from "./application-session"
import { loadApplicationPreviewRuntime } from "./application-runtime"
import { canonicalJson } from "../../../core/show-library/digest"

/** Retry only transient network/HTTP failures. Retired and denied IDs stay denied. */
export async function readPublicPreviewResponse(
  id: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<Response> {
  const url = `/api/extensions/preview/public/${encodeURIComponent(id)}`
  signal.throwIfAborted()

  try {
    const response = await request(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    })

    if (
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500
    ) {
      await response.body?.cancel()
    } else {
      return response
    }
  } catch (error) {
    signal.throwIfAborted()

    if (!(
      error instanceof TypeError ||
      (error instanceof DOMException && error.name === "TimeoutError")
    )) {
      throw error
    }
  }

  signal.throwIfAborted()

  try {
    const response = await request(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    })

    return response
  } catch (error) {
    signal.throwIfAborted()

    throw error
  }
}

function publicPreviewParentOrigin(
  parentLocation: Pick<Location, "origin"> | null | undefined,
) {
  return parentLocation?.origin
}

/** Fixed public projection only. Never falls back to an account or accepts a tenant ID. */
export function createPublicPreviewProvider(): GamePreviewProvider {
  return {
    async open(
      selection,
      signal,
      preferences = { locale: "en", reducedMotion: false },
    ) {
      if (selection.kind !== "published-demo") {
        return { status: "unavailable", reason: "source-unavailable" }
      }

      const read = async (nextSignal: AbortSignal) => {
        const response = await readPublicPreviewResponse(
          selection.catalogueId,
          nextSignal,
        )

        if (
          !response.ok ||
          Number(response.headers.get("Content-Length")) > 262144
        ) {
          throw new Error("Public example unavailable")
        }

        const value: unknown = await response.json()
        const draft = normalizeApplicationPreviewDraft(value, {
          ...preferences,
          role: "spectator",
        })

        if (
          draft.source.kind !== "published-demo" ||
          draft.source.catalogueId !== selection.catalogueId
        ) {
          throw new Error("Public example changed")
        }

        const { packageContext } = draft

        if (
          packageContext &&
          "kind" in packageContext &&
          packageContext.kind === "published-package"
        ) {
          const parentOrigin = publicPreviewParentOrigin(globalThis.location)

          if (
            !parentOrigin ||
            packageContext.publication.runtimeOrigin === parentOrigin
          ) {
            throw new Error(
              "Public package runtime must use an isolated origin",
            )
          }
        }

        return draft
      }

      try {
        const draft = await read(signal)
        const packageBinding = canonicalJson(draft.packageContext ?? null)
        const plan = resolveApplicationPreviewPlan(draft)

        if (plan.resolution.kind !== "exact") {
          return { status: "unavailable", reason: "renderer-unavailable" }
        }

        const runtime = await loadApplicationPreviewRuntime(signal, true)
        signal.throwIfAborted()

        return {
          status: "ready",
          session: createApplicationPreviewSession({
            source: draft.source,
            show: draft.show,
            plan,
            preferences,
            runtime,
            ...(draft.packageContext
              ? { getPackageContext: () => draft.packageContext }
              : {}),
            authorizeMedia: (urls, nextSignal) =>
              new Promise((resolve) => {
                nextSignal.throwIfAborted()

                resolve(
                  urls.map((url) => {
                    const asset = draft.packageContext?.assets.find(
                      (item) => item.url === url,
                    )

                    if (!asset) {
                      throw new Error("Public account media denied")
                    }

                    return asset
                  }),
                )
              }),
            revalidate: async (nextSignal) => {
              const latest = await read(nextSignal)

              if (
                latest.source.immutableRevision !==
                  draft.source.immutableRevision ||
                canonicalJson(latest.packageContext ?? null) !== packageBinding
              ) {
                throw new Error("Public example changed")
              }
            },
          }),
        }
      } catch (error) {
        if (signal.aborted) {
          throw error
        }

        return { status: "unavailable", reason: "source-unavailable" }
      }
    },
  }
}
