/* oxlint-disable eslint/max-params -- Preview tickets explicitly bind claims, workspace, artifact and revision. */
/** Server-owned installation policy. Nothing here trusts tenant/grants from JSON. */
import { createHmac } from "node:crypto"
import { join, resolve } from "node:path"
import { existsSync } from "node:fs"
import { z } from "zod"
import {
  installedPackageThemes,
  packageInstallerEnabled,
  packageStore,
  packageRuntimeSecret,
} from "./package-installation"
import {
  demoThemeDefinitions,
  ThemeInstallationError,
  ThemeInstallationStore,
  readRuntimeAccess,
  type TrustedThemeBuild,
  type ThemePrincipal,
  admitApplicationComposition,
} from "@razzia/extensions/server"
import {
  applicationCompositionPinSchema,
  hasThemeSequence,
  sequenceAppearanceReferences,
  themeSelectionKey,
  compositionSelectionKey,
  showThemeRegistry,
  type AnyQuizExtras,
  isQuizExtrasV2,
  type ShowThemeDefinition,
} from "@razzia/extensions/core"
import { resolveConfigRoot } from "./config-scope"
import { accountsEnabled } from "./account-scope"
import { sign, verify } from "hono/jwt"
import { jwtSecret } from "@razzia/socket/env"
import { isAccountSessionValid } from "./account-auth"
import type { SessionClaims } from "@razzia/common/types/auth"

const assignmentSchema = z.record(
  z.uuid(),
  z.record(
    z.string().regex(/^(platform|[a-f0-9-]{36})$/u),
    z.array(z.enum(["author", "review", "publish", "platform"])).max(4),
  ),
)
// Code-backed additions require a reviewed, committed build record here AND a
// source-controlled renderer registration. HTTP uploads cannot populate this map.
const TRUSTED_THEME_BUILDS: ReadonlyMap<string, TrustedThemeBuild> = new Map()
let store: ThemeInstallationStore | undefined = undefined

/** Resolve once at room creation. Updating a workspace head never changes a game pin. */
export function publishedCompositionForPin(
  userId: string,
  input: unknown,
  title = "",
) {
  if (input === undefined || !themeInstallerEnabled()) {
    return null
  }

  try {
    const pin = applicationCompositionPinSchema.parse(input)
    const principal = themeWorkspacePrincipal(userId, pin.workspaceId)
    const publication = themeInstallationStore().readPublishedBuilderVersion(
      principal,
      pin.documentId,
      pin.version,
    )

    if (
      publication.digest !== pin.digest ||
      publication.admission.rendererBuildSha256 !== pin.rendererBuildSha256
    ) {
      return null
    }

    const root = join(resolveConfigRoot(), "tenants", pin.workspaceId)
    const admission = admitApplicationComposition(
      publication.document,
      {
        getPath: (relative = "") => join(root, relative),
        readInstalledMedia: (name) =>
          readInstalledThemeMedia(pin.workspaceId, name),
      },
      enabledDemoThemes().concat(
        themeInstallationStore().catalog(pin.workspaceId),
        pin.workspaceId === "platform"
          ? []
          : themeInstallationStore().catalog("platform"),
        installedPackageThemes(pin.workspaceId),
      ),
    )

    if (JSON.stringify(admission) !== JSON.stringify(publication.admission)) {
      return null
    }

    // Shared configuration grants do not grant another tenant's private media.
    if (pin.workspaceId !== userId && admission.assets.length) {
      return null
    }

    return {
      registry: publication.document.registry,
      document: publication.document.content,
      showTitle: title.slice(0, 240),
    }
  } catch {
    return null
  }
}

let storeRoot: string | undefined = undefined

/** Operator-owned demo catalog, deliberately independent of customer publication. */
export const demoCatalogEnabled = () =>
  process.env.TADAZZ_DEMO_CATALOG_ENABLED === "true"

export const enabledDemoThemes = () =>
  demoCatalogEnabled() ? demoThemeDefinitions : []

export const themeInstallerEnabled = () =>
  process.env.TADAZZ_THEME_INSTALLER_ENABLED === "true" && accountsEnabled()

function persistentThemeInstallationStore() {
  const secret = process.env.JWT_SECRET

  if (!secret || secret.length < 32) {
    throw new Error("Persistent JWT_SECRET required for theme signing")
  }

  const root = resolveConfigRoot()

  if (!store || storeRoot !== root) {
    store?.close()
    store = new ThemeInstallationStore(
      resolve(root, "extensions/theme-installation.sqlite"),
      createHmac("sha256", secret)
        .update("tadazz-theme-installation-v1")
        .digest(),
      TRUSTED_THEME_BUILDS,
    )
    storeRoot = root
  }

  return store
}

export function themeInstallationStore() {
  if (!themeInstallerEnabled()) {
    throw new ThemeInstallationError("Not found", 404)
  }

  return persistentThemeInstallationStore()
}

/** Disabling the installer cannot release media retained by existing versions. */
export function isSavedThemeMediaReferenced(
  userId: string,
  name: string,
): boolean {
  if (
    !existsSync(
      resolve(resolveConfigRoot(), "extensions/theme-installation.sqlite"),
    )
  ) {
    return false
  }

  return (
    persistentThemeInstallationStore().builderMediaReferences(
      themeWorkspacePrincipal(userId, userId),
      `/media/${name}`,
    ).length > 0
  )
}

export function themeWorkspaceAssignments(
  userId: string,
): Record<string, ThemePrincipal["grants"]> {
  const input = process.env.TADAZZ_THEME_WORKSPACE_GRANTS
  const configured = input ? assignmentSchema.parse(JSON.parse(input)) : {}

  return { [userId]: ["author"], ...(configured[userId] ?? {}) }
}

export function themeWorkspacePrincipal(
  userId: string,
  tenantId: string,
): ThemePrincipal {
  const grants = themeWorkspaceAssignments(userId)[tenantId]

  // oxlint-disable-next-line typescript/no-unnecessary-condition -- Runtime policy lookup can miss an unassigned workspace despite Record index typing.
  if (!grants || (tenantId === "platform" && !grants.includes("platform"))) {
    throw new ThemeInstallationError("Not found", 404)
  }

  return { userId, tenantId, grants }
}

/** Exact definitions visible to one account; private packages never enter a global registry. */
export function installedThemeDefinitions(
  tenantId: string,
): ShowThemeDefinition[] {
  const definitions = enabledDemoThemes().concat(
    themeInstallerEnabled() ? themeInstallationStore().catalog(tenantId) : [],
    installedPackageThemes(tenantId),
    themeInstallerEnabled() ? themeInstallationStore().catalog("platform") : [],
  )
  const unique = new Map<string, ShowThemeDefinition>()
  for (const definition of definitions) {
    const key = `${definition.id}@${definition.version}`

    if (!unique.has(key)) {
      unique.set(key, definition)
    }
  }

  return [...unique.values()]
}

/** Capture approved definitions once per room. Later publishing cannot mutate an active room. */
export function installedThemeForSelection(
  tenantId: string,
  selection: unknown,
): ShowThemeDefinition | null {
  if (!selection || typeof selection !== "object") {
    return null
  }

  const { id, version } = selection as { id?: unknown; version?: unknown }

  return (
    installedThemeDefinitions(tenantId).find(
      (theme) => theme.id === id && theme.version === version,
    ) ?? null
  )
}

export function closeThemeInstallationStore() {
  store?.close()
  store = undefined
  storeRoot = undefined
}

export function readInstalledThemeMedia(ownerId: string, name: string) {
  if (packageInstallerEnabled() && name.startsWith("pkg_")) {
    return packageStore().readMedia(ownerId, name)
  }

  if (!themeInstallerEnabled() || !name.startsWith("theme_")) {
    return null
  }

  const installation = themeInstallationStore()

  return (
    installation.readPublishedMedia(ownerId, name) ??
    installation.readPublishedMedia("platform", name)
  )
}

export function createThemePreviewTicket(
  claims: SessionClaims,
  tenantId: string,
  artifactId: string,
  revision: number,
) {
  if (!claims.sid) {
    throw new ThemeInstallationError("Account session required", 403)
  }

  return sign(
    {
      purpose: "theme-preview",
      actor: claims.sub,
      sid: claims.sid,
      tenantId,
      artifactId,
      revision,
      exp: Math.min(claims.exp, Math.floor(Date.now() / 1000) + 300),
    },
    jwtSecret,
    "HS256",
  )
}

export async function readThemePreviewMedia(ticket: string, name: string) {
  if (ticket.startsWith("pkg.") && packageInstallerEnabled()) {
    const portableStore = packageStore()
    const { row, scope } = readRuntimeAccess(
      portableStore,
      ticket.slice(4),
      packageRuntimeSecret(),
    )

    if (
      scope !== "package-preview" ||
      !name.startsWith(`pkg_${row.source.slice(0, 24)}_`)
    ) {
      return null
    }

    return portableStore.readMedia(row.tenant, name, row.source)
  }

  if (!themeInstallerEnabled() || !name.startsWith("theme_")) {
    return null
  }

  const value = await verify(ticket, jwtSecret, "HS256")

  if (
    value.purpose !== "theme-preview" ||
    typeof value.actor !== "string" ||
    typeof value.sid !== "string" ||
    typeof value.tenantId !== "string" ||
    typeof value.artifactId !== "string" ||
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    !isAccountSessionValid(value.actor, value.sid)
  ) {
    throw new ThemeInstallationError("Invalid preview access", 403)
  }

  const p = themeWorkspacePrincipal(value.actor, value.tenantId)

  return themeInstallationStore().readPreviewMedia(
    p,
    value.artifactId,
    name,
    value.revision,
  )
}

// Resolve every pinned choice from the room's content owner before allocating a
// room or billing grant. Never let a timeline reference grant package access.
export function admitRoomThemeSequence(
  ownerId: string,
  extras: AnyQuizExtras | null,
  title: string,
) {
  const definitions = new Map<string, ShowThemeDefinition>()
  const compositions = new Map<
    string,
    NonNullable<ReturnType<typeof publishedCompositionForPin>>
  >()

  if (
    !extras ||
    !isQuizExtrasV2(extras) ||
    !hasThemeSequence(extras.timeline)
  ) {
    return { definitions: [], compositions, showTitle: title.slice(0, 240) }
  }

  for (const { selection, composition } of sequenceAppearanceReferences(
    extras.defaults,
    extras.timeline,
  )) {
    if (!selection) {
      continue
    }

    const builtIn = showThemeRegistry.get(selection.id, selection.version)
    const definition = builtIn ?? installedThemeForSelection(ownerId, selection)

    if (!definition) {
      throw new ThemeInstallationError("Selected theme unavailable", 409)
    }

    if (!builtIn) {
      definitions.set(themeSelectionKey(definition), definition)
    }

    if (composition) {
      const published = publishedCompositionForPin(ownerId, composition, title)

      if (
        !published ||
        published.document.selection.id !== selection.id ||
        published.document.selection.version !== selection.version
      ) {
        throw new ThemeInstallationError(
          "Selected composition unavailable",
          409,
        )
      }

      compositions.set(compositionSelectionKey(composition), published)
    }
  }

  return {
    definitions: [...definitions.values()],
    compositions,
    showTitle: title.slice(0, 240),
  }
}
