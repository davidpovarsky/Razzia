import { findBuiltinMediaCatalogItem } from "../../core/media-library-catalog"
import { z } from "zod"
import { getClientId } from "@razzia/web/lib/session"
import { createAccountPreviewAccess } from "../../site/components/game-preview/account-provider"
import { siteRequest, SiteApiError } from "../../site/adapters/client"
import { packageManifestSchema } from "../../core/packages/manifest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import type { ShowThemeRegistry } from "../../core/show-themes/registry"
import type { ShowThemeSelection } from "../../core/show-themes/selection"
import type { ApplicationCompositionPin } from "../../core/show-library/application-composition-pin"
import {
  applicationAppearanceSchema,
  type ApplicationPreviewFrame,
} from "../../core/show-library/application-preview-schema"
import { applicationPackagePreviewSchema } from "../../core/show-library/application-package-preview"
import { getApplicationPreviewManifest } from "../../core/show-library/application-preview-resolve"
import { resolveApplicationTemplate } from "../../core/show-library/application-library"
import { assertBoundedJson } from "../../core/show-library/primitives"

export interface StudioPreviewAdmission {
  appearance?: ApplicationPreviewFrame["appearance"]
  packageContext?: ApplicationPreviewFrame["packageContext"]
}

const nativeRenderers = new Set([
  "razzia-native-stage",
  "tadazz-classic-stage",
  "tadazz-original-stage",
  "tadazz-sandbox-stage",
])

/** Keep account-owned URL bindings separate from authored values. */
export function studioPreviewMediaUrls(value: unknown): string[] {
  const urls = new Set<string>()
  const visit = (entry: unknown) => {
    if (typeof entry === "string" && entry.startsWith("/media/")) {
      urls.add(entry)
    } else if (Array.isArray(entry)) {
      entry.forEach(visit)
    } else if (entry && typeof entry === "object") {
      Object.values(entry).forEach(visit)
    }
  }
  visit(value)

  return [...urls].sort()
}

/** Same immutable build and bounded native-template admission as full-show preview. */
export function admitStudioComposition(
  input: unknown,
  {
    selection,
    pin,
    registry,
  }: {
    selection: ShowThemeSelection
    pin: ApplicationCompositionPin
    registry: ShowThemeRegistry
  },
): NonNullable<ApplicationPreviewFrame["appearance"]> {
  assertBoundedJson(input)
  const appearance = applicationAppearanceSchema.parse(input)
  const theme = resolveShowTheme({
    selection,
    registry,
    role: "manager",
    editableElements: appearance.document.editableElements,
  })
  const build = getApplicationPreviewManifest().pins.find(
    (entry) => entry.renderer.id === theme.definition.rendererId,
  )

  const expectedBuild =
    theme.definition.kind === "sandboxed-react"
      ? theme.definition.runtime?.buildDigest
      : build?.rendererBuildSha256

  if (
    theme.diagnostics.length ||
    !nativeRenderers.has(theme.definition.rendererId) ||
    !expectedBuild ||
    expectedBuild !== pin.rendererBuildSha256 ||
    appearance.document.selection.id !== selection.id ||
    appearance.document.selection.version !== selection.version
  ) {
    throw new SiteApiError(409, "preview-composition-changed")
  }

  const scopes = [
    undefined,
    ...appearance.document.composition.scopes.map((scope) => scope.scopeId),
  ]
  for (const role of ["manager", "spectator"] as const) {
    for (const template of appearance.registry.templates) {
      if (template.roles.includes(role)) {
        for (const scope of scopes) {
          resolveApplicationTemplate(appearance, role, template.phase, scope)
        }
      }
    }
  }

  return appearance
}

const installedPackagesSchema = z.object({
  packages: z
    .array(
      z.object({
        upload: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/u),
        package_id: z.string(),
        version: z.string(),
        phase: z.string(),
        revision: z.number().int().positive(),
        build: z.string().nullable(),
      }),
    )
    .max(1024),
})
const packageReceiptSchema = z.object({
  uploadId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/u),
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  buildDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  revision: z.number().int().positive(),
  phase: z.literal("installed"),
  manifest: packageManifestSchema,
})

/**
 * Reuses authenticated catalog, receipt, runtime-ticket and media endpoints.
 * Never creates a runtime grant or reconstructs an executable from catalog JSON.
 */
export async function loadStudioPreviewAdmission({
  accountId,
  selection,
  pin,
  registry,
  mediaUrls,
  signal,
}: {
  accountId: string
  selection: ShowThemeSelection
  pin?: ApplicationCompositionPin
  registry: ShowThemeRegistry
  mediaUrls: readonly string[]
  signal: AbortSignal
}): Promise<StudioPreviewAdmission> {
  const assertAccount = () => {
    signal.throwIfAborted()

    if (getClientId() !== accountId) {
      throw new SiteApiError(403, "preview-account-changed")
    }
  }
  assertAccount()
  const access = createAccountPreviewAccess(accountId)
  await access.assertSession(signal)
  assertAccount()
  const theme = resolveShowTheme({ selection, registry, role: "manager" })

  if (theme.diagnostics.length) {
    throw new SiteApiError(409, "preview-theme-unavailable")
  }

  let appearance: StudioPreviewAdmission["appearance"] = undefined
  const requested = new Set<string>(mediaUrls)

  if (pin) {
    const published = await access.readComposition(pin, signal)
    appearance = admitStudioComposition(published, { selection, pin, registry })
    const builtins = new Set(
      registry
        .list()
        .flatMap((entry) => entry.assets.map((asset) => asset.url)),
    )
    const check = (value: unknown, key = "") => {
      if (typeof value === "string" && /url$/iu.test(key) && value) {
        if (value.startsWith("/media/")) {
          requested.add(value)
        } else if (
          !builtins.has(value) &&
          !findBuiltinMediaCatalogItem(value)
        ) {
          throw new SiteApiError(403, "preview-composition-asset-denied")
        }
      }

      if (Array.isArray(value)) {
        value.forEach((item) => {
          check(item)
        })
      } else if (value && typeof value === "object") {
        Object.entries(value).forEach(([name, item]) => {
          check(item, name)
        })
      }
    }
    check(appearance)

    if (requested.size) {
      await access.authorizeMedia([...requested].sort(), signal)
    }

    assertAccount()
  }

  if (theme.definition.kind !== "sandboxed-react") {
    return appearance ? { appearance } : {}
  }

  const { runtime } = theme.definition

  if (!runtime) {
    throw new SiteApiError(409, "preview-package-unavailable")
  }

  const listing = installedPackagesSchema.parse(
    await siteRequest("/api/packages", { signal }),
  )
  assertAccount()
  const row = listing.packages.find(
    (entry) =>
      entry.package_id === runtime.packageId &&
      entry.version === runtime.version &&
      entry.build === runtime.buildDigest &&
      entry.phase === "installed",
  )

  if (!row) {
    throw new SiteApiError(409, "preview-package-changed")
  }

  const receipt = packageReceiptSchema.parse(
    await siteRequest(
      `/api/packages/uploads/${encodeURIComponent(row.upload)}`,
      { signal },
    ),
  )
  assertAccount()

  if (
    receipt.uploadId !== row.upload ||
    receipt.revision !== row.revision ||
    receipt.sourceDigest !== runtime.sourceDigest ||
    receipt.buildDigest !== runtime.buildDigest ||
    receipt.manifest.id !== runtime.packageId ||
    receipt.manifest.version !== runtime.version ||
    !receipt.manifest.contents.some(
      (entry) =>
        entry.id === theme.definition.id &&
        entry.kind === "sandboxed-react-theme",
    )
  ) {
    throw new SiteApiError(409, "preview-package-changed")
  }

  const bindingUrls = [
    ...new Set([
      ...theme.definition.assets.map((asset) => asset.url),
      ...requested,
    ]),
  ].sort()
  const [runtimeResponse, assets] = await Promise.all([
    siteRequest<{ url: string }>(
      `/api/packages/runtime/${encodeURIComponent(runtime.sourceDigest)}/${encodeURIComponent(theme.definition.id)}`,
      { signal },
    ),
    bindingUrls.length
      ? access.authorizeMedia(bindingUrls, signal)
      : Promise.resolve([]),
  ])
  assertAccount()
  const packageContext = applicationPackagePreviewSchema.parse({
    uploadId: receipt.uploadId,
    revision: receipt.revision,
    sourceDigest: receipt.sourceDigest,
    buildDigest: receipt.buildDigest,
    definitions: [theme.definition],
    runtimeUrls: { [theme.definition.id]: runtimeResponse.url },
    assets,
  })

  return { packageContext, ...(appearance ? { appearance } : {}) }
}
