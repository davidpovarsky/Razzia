import { createShowThemeRegistry } from "../../core/show-themes/registry.ts"
import type { ShowThemeDefinition } from "../../core/show-themes/definition.ts"
import type { AuthoringPolicy } from "./dependencies.ts"
import type {
  SemanticAssetContext,
  SemanticAssetChoice,
  SemanticAssetResolver,
  SemanticAssetRef,
} from "../contracts/semantic-edit.ts"
import { canonicalJson } from "../contracts/canonical.ts"
import { ToolError } from "./errors.ts"

export const privateThemeAssetUrl = (url: string) =>
  /^\/media\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/u.test(url)

const mimeFor = (url: string): string | undefined => {
  const ext = url.split(".").at(-1)?.toLowerCase()
  const types: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    avif: "image/avif",
    svg: "image/svg+xml",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    m4a: "audio/mp4",
    aac: "audio/aac",
  }

  return ext ? types[ext] : undefined
}

/** Immutable installed definitions are scoped to one account by the caller. */
export function withThemeDefinitions(
  policy: AuthoringPolicy,
  definitions: readonly ShowThemeDefinition[],
  installedAssets: ReadonlyArray<ShowThemeDefinition["assets"][number]> = [],
): AuthoringPolicy {
  const registry = createShowThemeRegistry()
  for (const definition of definitions) {
    const existing = registry.get(definition.id, definition.version)

    if (existing) {
      if (canonicalJson(existing) !== canonicalJson(definition)) {
        throw new ToolError("DEPENDENCY_UNAVAILABLE")
      }
    } else {
      registry.register(definition)
    }
  }
  const urls = new Set(policy.allowedPrivateAssetUrls)
  const candidates = (context: SemanticAssetContext) => {
    if (
      !["store", "preview", "json-reference-export"].includes(context.operation)
    ) {
      return []
    }

    const definition = registry.get(context.theme.id, context.theme.version)

    if (!definition) {
      return []
    }

    return [...definition.assets, ...installedAssets].filter(
      (asset) =>
        privateThemeAssetUrl(asset.url) &&
        (context.purpose === "audio"
          ? asset.kind === "audio"
          : asset.kind === "image"),
    )
  }
  for (const asset of installedAssets) {
    if (privateThemeAssetUrl(asset.url)) {
      urls.add(asset.url)
    }
  }
  for (const definition of registry.list()) {
    for (const asset of definition.assets) {
      if (privateThemeAssetUrl(asset.url)) {
        urls.add(asset.url)
      }
    }
  }
  const inherited = policy.semantic?.assets
  const choice = (
    asset: ShowThemeDefinition["assets"][number],
    context: SemanticAssetContext,
  ): SemanticAssetChoice | undefined => {
    const mime = mimeFor(asset.url)

    if (!mime) {
      return undefined
    }

    return {
      ref: {
        assetId: asset.id,
        sha256: asset.sha256,
        theme: { ...context.theme },
      },
      publicUrl: asset.url,
      mime,
      label: asset.id.replace(/[-_]+/gu, " ").slice(0, 160),
    }
  }
  const resolve = (ref: SemanticAssetRef, context: SemanticAssetContext) => {
    if (
      ref.theme.id !== context.theme.id ||
      ref.theme.version !== context.theme.version
    ) {
      return undefined
    }

    const asset = candidates(context).find(
      (entry) => entry.id === ref.assetId && entry.sha256 === ref.sha256,
    )
    const found = asset ? choice(asset, context) : undefined

    return found ? { ref: found.ref, publicUrl: found.publicUrl } : undefined
  }
  const assets: SemanticAssetResolver = {
    resolveAsset: (ref, context) =>
      resolve(ref, context) ?? inherited?.resolveAsset(ref, context),
    resolveStoredUrl(url, context) {
      const asset = candidates(context).find((entry) => entry.url === url)
      const found = asset ? choice(asset, context) : undefined

      return found
        ? { ref: found.ref, publicUrl: found.publicUrl }
        : inherited?.resolveStoredUrl(url, context)
    },
    listAssets(context, locale) {
      const own = candidates(context).flatMap((asset) => {
        const result = choice(asset, context)

        return result ? [result] : []
      })
      const values = [...own, ...(inherited?.listAssets(context, locale) ?? [])]

      return [
        ...new Map(
          values.map((asset) => [canonicalJson(asset.ref), asset]),
        ).values(),
      ].slice(0, 64)
    },
  }

  return {
    ...policy,
    themeRegistry: registry,
    allowedPrivateAssetUrls: urls,
    semantic: { ...policy.semantic, assets },
  }
}

/** The account identifier is supplied by the trusted issuer, never tool input. */
export function resolveAuthoringPolicy(
  policy: AuthoringPolicy,
  accountId?: string,
): AuthoringPolicy {
  if ((!policy.installedThemes && !policy.installedAssets) || !accountId) {
    return policy
  }

  const { installedThemes, installedAssets, ...base } = policy

  return withThemeDefinitions(
    base,
    installedThemes?.(accountId) ?? [],
    installedAssets?.(accountId) ?? [],
  )
}
