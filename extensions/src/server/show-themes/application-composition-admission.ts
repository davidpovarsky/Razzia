import { findBuiltinMediaCatalogItem } from "../../core/media-library-catalog"
import { z } from "zod"
import { getApplicationPreviewManifest } from "../../core/show-library/application-preview-resolve"
import { resolveApplicationTemplate } from "../../core/show-library/application-library"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import {
  createShowThemeRegistry,
  showThemeRegistry,
} from "../../core/show-themes/registry"
import type { ShowThemeDefinition } from "../../core/show-themes/definition"
import { canonicalJson } from "../../core/show-library/digest"
import build from "../../core/show-library/application-preview-build.json" with { type: "json" }
import {
  parseBuilderDocument,
  type BuilderDocument,
} from "../../components/theme-builder/document"
import { readApplicationPreviewRuntime } from "../api/application-preview-runtime"
import {
  readAccountPreviewAssets,
  type AccountPreviewInjections,
} from "../api/account-preview-source"

const digest = z.string().regex(/^[a-f0-9]{64}$/u)

export const builderPublicationAdmissionSchema = z.strictObject({
  kind: z.literal("first-party-composition"),
  rendererBuildSha256: digest,
  assets: z
    .array(
      z.strictObject({
        url: z.string().max(160),
        sha256: digest,
        bytes: z.number().int().positive().max(100_000_000),
      }),
    )
    .max(256),
})

export type BuilderPublicationAdmission = z.infer<
  typeof builderPublicationAdmissionSchema
>

// Bounded configuration around an existing renderer. External definitions must
// match the account's already installed immutable package; authoring cannot
// approve portable code or grant execution authority.
export function admitApplicationComposition(
  input: BuilderDocument,
  injections: AccountPreviewInjections,
  installedDefinitions: readonly ShowThemeDefinition[] = [],
): BuilderPublicationAdmission {
  const document = parseBuilderDocument(input)
  const registry = createShowThemeRegistry(installedDefinitions)
  const { selection } = document.content
  const definition = registry.get(selection.id, selection.version)

  if (
    !definition ||
    (document.themeDefinition &&
      canonicalJson(document.themeDefinition) !== canonicalJson(definition)) ||
    (!showThemeRegistry.get(selection.id, selection.version) &&
      !document.themeDefinition)
  ) {
    throw new Error("theme-builder:installed-definition-mismatch")
  }

  const sandbox = definition.kind === "sandboxed-react"

  if (sandbox && !definition.runtime) {
    throw new Error("theme-builder:runtime-unavailable")
  }

  const pin = getApplicationPreviewManifest().pins.find(
    (candidate) =>
      candidate.renderer.id ===
      (sandbox ? "tadazz-classic-stage" : definition.rendererId),
  )

  const rendererBuildSha256 = sandbox
    ? definition.runtime?.buildDigest
    : pin?.rendererBuildSha256

  if (
    !build.available ||
    !pin ||
    !rendererBuildSha256 ||
    (build.files as Array<{ sha256: string; name: string }>).some(
      (file) => !readApplicationPreviewRuntime(file.sha256, file.name),
    )
  ) {
    throw new Error("theme-builder:runtime-unavailable")
  }

  const appearance = { registry: document.registry, document: document.content }
  resolveApplicationTemplate(appearance, "spectator", "question")
  for (const role of ["manager", "player", "spectator"] as const) {
    const theme = resolveShowTheme({
      selection: document.content.selection,
      editableElements: document.content.editableElements,
      role,
      registry,
    })

    if (
      theme.diagnostics.length ||
      ![
        "tadazz-classic-stage",
        "razzia-native-stage",
        "tadazz-original-stage",
        "tadazz-sandbox-stage",
      ].includes(theme.definition.rendererId)
    ) {
      throw new Error("theme-builder:unsupported-family")
    }

    for (const scope of document.content.scopes) {
      if (
        resolveShowTheme({
          selection: document.content.selection,
          editableElements: document.content.editableElements,
          scope: scope.selection,
          role,
          registry,
        }).diagnostics.length
      ) {
        throw new Error("theme-builder:unsupported-scope")
      }
    }
  }
  const builtins = new Set(
    showThemeRegistry
      .list()
      .flatMap((theme) => theme.assets.map((asset) => asset.url)),
  )
  const urls = new Set<string>()
  const visit = (value: unknown, key = "") => {
    if (typeof value === "string" && /url$/iu.test(key) && value) {
      if (value.startsWith("/media/")) {
        urls.add(value)
      } else if (!builtins.has(value) && !findBuiltinMediaCatalogItem(value)) {
        throw new Error("theme-builder:unbound-asset")
      }
    }

    if (Array.isArray(value)) {
      value.forEach((item) => {
        visit(item)
      })
    } else if (value && typeof value === "object") {
      Object.entries(value).forEach(([name, item]) => {
        visit(item, name)
      })
    }
  }
  visit(document)

  return builderPublicationAdmissionSchema.parse({
    kind: "first-party-composition",
    rendererBuildSha256,
    assets: readAccountPreviewAssets(injections, [...urls].sort()),
  })
}
