import { z } from "zod"
import { ownedMediaPath } from "../../core/owned-media-reference.ts"
import {
  showThemeDefinitionSchema,
  type ShowThemeDefinition,
} from "../../core/show-themes/definition.ts"
import {
  issueMcpPreviewMediaAccess,
  assertMcpPreviewMediaBytes,
  mcpPreviewAncestors,
  type McpPreviewMediaClaim,
} from "../../server/packages/mcp-preview-access.ts"
import { hashJson } from "../contracts/canonical.ts"
import { runtimeDeliveredUrlSchema } from "../contracts/runtime-frame.ts"
import type { FullShowRuntimePolicyV3 } from "./full-show-frame.ts"
import { ToolError } from "./errors.ts"

export interface PackagePreviewDeliveryAuthority {
  origin: string
  runtimeOrigin?: string
  secret: string
  now?: () => number
  installedTheme(
    ownerId: string,
    ref: { id: string; version: string },
  ): ShowThemeDefinition | null
  readOwnedMedia(
    ownerId: string,
    sourceUrl: string,
  ): {
    sha256: string
    bytes: Uint8Array
    contentType: McpPreviewMediaClaim["contentType"]
  }
  publicAsset(
    sourceUrl: string,
  ): { url: string; sha256: string; bytes: number } | undefined
  runtimeTicket(
    ownerId: string,
    definition: ShowThemeDefinition,
    ancestors: readonly string[],
  ): string
}

const unavailable = () => new ToolError("PREVIEW_UNAVAILABLE")
const enabled = (value: unknown) => value === true

function exactOrigin(value: string) {
  const url = new URL(value)

  if (
    url.protocol !== "https:" ||
    url.origin !== value ||
    url.hostname.includes("*")
  ) {
    throw unavailable()
  }

  return value
}

/** Verified authority, exact installed bytes and the current frame are the only inputs. */
export function createPackagePreviewDelivery(
  authority: PackagePreviewDeliveryAuthority,
): NonNullable<FullShowRuntimePolicyV3["deliver"]> {
  const origin = exactOrigin(authority.origin)
  const runtimeOrigin = authority.runtimeOrigin
    ? exactOrigin(authority.runtimeOrigin)
    : undefined

  if (runtimeOrigin === origin || authority.secret.length < 32) {
    throw unavailable()
  }

  const ancestors = mcpPreviewAncestors(origin)

  return (principal, rawDefinition, requestedUrls) =>
    Promise.resolve().then(() => {
      const now = (authority.now ?? Date.now)()

      if (
        !enabled(principal.active) ||
        !enabled(principal.accountsEnabled) ||
        !z.uuid().safeParse(principal.accountId).success ||
        principal.expiresAt <= now ||
        requestedUrls.length > 1024
      ) {
        throw unavailable()
      }

      const definition = showThemeDefinitionSchema.parse(rawDefinition)
      const installed = authority.installedTheme(
        principal.accountId,
        definition,
      )

      if (!installed || hashJson(installed) !== hashJson(definition)) {
        throw unavailable()
      }

      const urls: Record<string, string> = {}
      const hashes: Record<string, string> = {}
      for (const sourceUrl of new Set(requestedUrls)) {
        if (!sourceUrl || sourceUrl.length > 2048) {
          throw unavailable()
        }

        const declared = definition.assets.filter(
          (asset) => asset.url === sourceUrl,
        )
        const admitted = (() => {
          if (ownedMediaPath(sourceUrl) !== sourceUrl) {
            const current = authority.publicAsset(sourceUrl)

            if (!current || new URL(current.url).origin !== origin) {
              throw unavailable()
            }

            return current
          }

          const current = authority.readOwnedMedia(
            principal.accountId,
            sourceUrl,
          )
          const { sha256 } = current
          const bytes = current.bytes.byteLength
          assertMcpPreviewMediaBytes({ sha256, bytes }, current.bytes)
          const token = issueMcpPreviewMediaAccess(
            {
              ownerId: principal.accountId,
              parentOrigin: origin,
              sourceUrl,
              sha256,
              bytes,
              contentType: current.contentType,
            },
            authority.secret,
            { expiresAt: Math.min(principal.expiresAt, now + 300_000), now },
          )

          return {
            sha256,
            bytes,
            url: `${origin}/api/packages/mcp-preview-media/${token}/${sourceUrl.slice(7)}`,
          }
        })()

        if (
          declared.some(
            (asset) =>
              asset.sha256 !== admitted.sha256 ||
              asset.bytes !== admitted.bytes,
          )
        ) {
          throw unavailable()
        }

        Object.defineProperty(hashes, sourceUrl, {
          value: admitted.sha256,
          enumerable: true,
        })
        Object.defineProperty(urls, sourceUrl, {
          value: runtimeDeliveredUrlSchema.parse(admitted.url),
          enumerable: true,
        })
      }
      let runtimeUrl: string | undefined = undefined

      if (definition.kind === "sandboxed-react") {
        if (!runtimeOrigin || !definition.runtime) {
          throw unavailable()
        }

        const ticket = authority.runtimeTicket(
          principal.accountId,
          definition,
          ancestors,
        )

        if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(ticket)) {
          throw unavailable()
        }

        runtimeUrl = `${runtimeOrigin}/render?ticket=${encodeURIComponent(ticket)}&theme=${encodeURIComponent(definition.id)}`
      }

      return { ...(runtimeUrl ? { runtimeUrl } : {}), urls, sha256: hashes }
    })
}
