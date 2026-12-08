import {
  defaultAnswerEntrance,
  type AnswerEntrancePreset,
} from "../answer-entrances"
import type { BackgroundFill } from "../background-fill"
import type { BackgroundTreatment } from "../background-treatment"
import { findBuiltinMediaCatalogItem } from "../media-library-catalog"
import { TADAZZ_PRODUCT_LOGO_URL } from "../product-branding"
import { platformThemeAudio } from "./platform-audio"
import {
  resolveEditableElementPolicy,
  type ShowThemeDefinition,
} from "./definition"
import { ShowThemeRegistry, showThemeRegistry } from "./registry"
import {
  allowedThemeElementStyle,
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_SLOTS,
  createDefaultShowTheme,
  showThemeSelectionSchema,
  scopedThemeOverridesSchema,
  type ShowThemeRole,
  type ShowThemeSelection,
  type ThemeOverrides,
  type ThemeEditableElement,
  type ThemeInheritance,
  type ShowThemeSlotId,
} from "./selection"

export interface ThemeDiagnostic {
  code:
    | "unknown-theme"
    | "invalid-selection"
    | "incompatible-scope"
    | "invalid-variant"
    | "disallowed-media"
    | "invalid-element-policy"
  slot?: string
}

export interface ResolvedShowTheme {
  role: ShowThemeRole
  answerEntrance?: AnswerEntrancePreset
  scopeOverrides: ThemeOverrides
  elements?: NonNullable<ThemeOverrides["elements"]>
  editableElements?: readonly ThemeEditableElement[]
  audioSelections: NonNullable<ThemeOverrides["audio"]>
  definition: ShowThemeDefinition
  requested: ShowThemeSelection
  diagnostics: ThemeDiagnostic[]
  slots: Record<
    (typeof SHOW_THEME_SLOTS)[number],
    ShowThemeDefinition["slots"]["question"]["variants"][number] & {
      mediaUrl?: string
      fit?: "cover" | "contain"
      treatment?: BackgroundTreatment
      fill?: BackgroundFill
      inheritance: ThemeInheritance
      inheritanceExplicit: boolean
    }
  >
  audio: Record<
    (typeof SHOW_THEME_AUDIO_EVENTS)[number],
    ShowThemeDefinition["audioEvents"]["opening"]["variants"][number] & {
      url?: string
    }
  >
}

const isCustomMedia = (url: string, type: "audio" | "image") =>
  url.startsWith("/media/") ||
  url.startsWith("https://") ||
  findBuiltinMediaCatalogItem(url)?.type === type
function mergeSelections<
  T extends { variantId?: string; mediaUrl?: string; fill?: BackgroundFill },
>(...sources: Array<T | undefined>): T {
  let result = {} as T
  for (const source of sources) {
    if (!source) {
      continue
    }
    // Choosing a new source replaces the earlier source's volume/fit/mute too.

    if (
      source.variantId !== undefined ||
      source.mediaUrl !== undefined ||
      source.fill !== undefined
    ) {
      result = {} as T
    }

    Object.assign(result, source)
  }

  return result
}

/** No side effects, network, game state or locale dependence. Unknown IDs remain in requested. */
export function resolveShowTheme(input: {
  selection?: unknown
  scope?: unknown
  role: ShowThemeRole
  registry?: ShowThemeRegistry
  editableElements?: unknown
}): ResolvedShowTheme {
  const registry = input.registry ?? showThemeRegistry
  const parsed = showThemeSelectionSchema.safeParse(
    input.selection ?? createDefaultShowTheme(),
  )
  const requested = parsed.success ? parsed.data : createDefaultShowTheme()
  const diagnostics: ThemeDiagnostic[] = parsed.success
    ? []
    : [{ code: "invalid-selection" }]
  const installed = registry.get(requested.id, requested.version)
  const definition = installed ?? registry.classic()
  let editableElements: readonly ThemeEditableElement[] = []

  if (installed) {
    try {
      editableElements = resolveEditableElementPolicy(
        definition,
        input.editableElements,
      )
    } catch {
      diagnostics.push({ code: "invalid-element-policy" })
    }
  }

  if (!installed) {
    diagnostics.push({ code: "unknown-theme" })
  }

  const scoped = scopedThemeOverridesSchema.safeParse(input.scope)
  const activeScope = scoped.success
    ? [scoped.data, ...(scoped.data.history ?? [])].find(
        (item) =>
          item.themeId === requested.id &&
          item.themeVersion === requested.version,
      )
    : undefined
  const scopeMatches = Boolean(activeScope && installed)

  // A saved card can retain overrides for a previously selected theme. Keep
  // that valid scope dormant until its theme/version is selected again. It
  // must not invalidate the current theme or make strict preview admission
  // fall back to another renderer. Malformed scopes remain diagnostic.
  if (
    input.scope !== undefined &&
    !scopeMatches &&
    (!scoped.success || !installed)
  ) {
    diagnostics.push({ code: "incompatible-scope" })
  }

  const show = installed ? requested.overrides : {}
  const scope: ThemeOverrides =
    scopeMatches && activeScope ? activeScope.overrides : {}
  const assetUrl = (assetId: string | undefined) =>
    definition.assets.find((asset) => asset.id === assetId)?.url
  const slots = Object.fromEntries(
    SHOW_THEME_SLOTS.map((slot) => {
      const spec = definition.slots[slot]
      const choices = [
        show.slots?.[slot],
        show.roles?.[input.role]?.slots?.[slot],
        scope.slots?.[slot],
        scope.roles?.[input.role]?.slots?.[slot],
      ]
      const choice = mergeSelections(...choices)
      const explicitInheritance = choices
        .map((value) => value?.inheritance)
        .reverse()
        .find((value) => value !== undefined)
      const selected = spec.variants.find(
        (variant) => variant.id === choice.variantId,
      )
      const fallback =
        spec.variants.find((variant) => variant.id === spec.defaultVariantId) ??
        spec.variants[0]

      if (choice.variantId && !selected) {
        diagnostics.push({ code: "invalid-variant", slot })
      }

      let { mediaUrl } = choice

      if (
        mediaUrl &&
        (spec.customMedia === "none" || !isCustomMedia(mediaUrl, "image"))
      ) {
        diagnostics.push({ code: "disallowed-media", slot })
        mediaUrl = undefined
      }

      const preferred = selected ?? fallback
      // A local inherited/extended choice cannot accidentally keep an
      // explicitly standalone variant from an earlier mode.
      const variant =
        (explicitInheritance === "inherited" &&
          preferred.inheritance &&
          preferred.inheritance !== "inherited") ||
        (explicitInheritance === "extended" &&
          preferred.inheritance === "independent")
          ? (spec.variants.find(
              (item) =>
                item.id === spec.defaultVariantId &&
                (!item.inheritance || item.inheritance === "inherited"),
            ) ??
            spec.variants.find(
              (item) => !item.inheritance || item.inheritance === "inherited",
            ) ??
            preferred)
          : preferred
      // Historical, deliberately selected custom media remains a local extension.
      // Only an explicit manifest/selection may opt a screen out of its theme.
      const inheritance =
        explicitInheritance ??
        variant.inheritance ??
        (mediaUrl || choice.fill || choice.treatment ? "extended" : "inherited")

      return [
        slot,
        {
          ...variant,
          inheritance,
          inheritanceExplicit:
            explicitInheritance !== undefined ||
            variant.inheritance !== undefined,
          ...(mediaUrl && inheritance !== "inherited"
            ? { mediaUrl, fit: choice.fit ?? "cover" }
            : {}),
          ...(choice.fill && inheritance !== "inherited"
            ? { fill: choice.fill }
            : {}),
          ...(choice.treatment && inheritance !== "inherited"
            ? { treatment: choice.treatment }
            : {}),
        },
      ]
    }),
  ) as ResolvedShowTheme["slots"]
  const audioSelections: NonNullable<ThemeOverrides["audio"]> = {}
  const audio = Object.fromEntries(
    SHOW_THEME_AUDIO_EVENTS.map((event) => {
      const spec = definition.audioEvents[event]
      const choice = mergeSelections(
        show.audio?.[event],
        show.roles?.[input.role]?.audio?.[event],
        scope.audio?.[event],
        scope.roles?.[input.role]?.audio?.[event],
      )
      audioSelections[event] = choice
      const selected = spec.variants.find(
        (variant) => variant.id === choice.variantId,
      )
      const fallback =
        spec.variants.find((variant) => variant.id === spec.defaultVariantId) ??
        spec.variants[0]

      if (choice.variantId && !selected) {
        diagnostics.push({ code: "invalid-variant", slot: event })
      }

      const variant = selected ?? fallback
      const catalogueMedia = choice.mediaUrl
        ? findBuiltinMediaCatalogItem(choice.mediaUrl)
        : undefined
      const permittedMedia =
        choice.mediaUrl &&
        spec.customMedia &&
        isCustomMedia(choice.mediaUrl, "audio")

      if (choice.mediaUrl && !permittedMedia) {
        diagnostics.push({ code: "disallowed-media", slot: event })
      }

      const inherited = variant.inheritPlatform
        ? platformThemeAudio(event)
        : undefined
      const effective = { ...variant, ...inherited }
      const silent =
        choice.muted === true ||
        !effective.roles.includes(input.role) ||
        (effective.silent && !permittedMedia)
      const url = permittedMedia
        ? choice.mediaUrl
        : (inherited?.url ?? assetUrl(variant.assetId))

      return [
        event,
        {
          ...effective,
          silent,
          // New catalogue one-shots must not inherit a looping theme variant.
          // Existing tracks without an authored loop policy retain their role.
          loop: permittedMedia
            ? (catalogueMedia?.loop ?? effective.loop)
            : effective.loop,
          volume: choice.volume ?? effective.volume,
          url: silent ? undefined : url,
        },
      ]
    }),
  ) as ResolvedShowTheme["audio"]

  const elements: NonNullable<ThemeOverrides["elements"]> = {}
  for (const element of editableElements) {
    if (element.defaultEffect) {
      elements[element.id] = {
        effect: element.defaultEffect,
        ...(element.defaultEffectDurationMs
          ? { effectDurationMs: element.defaultEffectDurationMs }
          : {}),
      }
    }
  }
  for (const group of [
    show.elements,
    show.roles?.[input.role]?.elements,
    scope.elements,
    scope.roles?.[input.role]?.elements,
  ]) {
    for (const [id, style] of Object.entries(group ?? {})) {
      const allowed = allowedThemeElementStyle(
        id,
        style,
        editableElements.find((item) => item.id === id),
      )

      if (Object.keys(allowed).length) {
        elements[id] = { ...elements[id], ...allowed }
      }
    }
  }

  return {
    elements,
    editableElements,
    answerEntrance:
      scope.roles?.[input.role]?.answerEntrance ??
      scope.answerEntrance ??
      show.roles?.[input.role]?.answerEntrance ??
      show.answerEntrance ??
      defaultAnswerEntrance(definition.id, definition.defaultAnswerEntrance),
    definition,
    requested,
    diagnostics,
    slots,
    audio,
    role: input.role,
    audioSelections,
    scopeOverrides: scope,
  }
}

export function themeSlotAsset(
  theme: ResolvedShowTheme,
  slot: (typeof SHOW_THEME_SLOTS)[number],
  kind: "backgroundAssetId" | "logoAssetId" | "mediaAssetId" | "overlayAssetId",
): string | undefined {
  if (kind === "logoAssetId") {
    return TADAZZ_PRODUCT_LOGO_URL
  }

  const selection = theme.slots[slot]

  if (kind === "backgroundAssetId") {
    if (selection.fill) {
      return undefined
    }

    if (selection.mediaUrl) {
      return selection.mediaUrl
    }

    if (
      selection.inheritance === "independent" &&
      !theme.definition.slots[slot].variants.some(
        (variant) =>
          variant.id === selection.id && variant.inheritance === "independent",
      )
    ) {
      return undefined
    }
  }

  return theme.definition.assets.find((asset) => asset.id === selection[kind])
    ?.url
}

/** Scope resets remove only theme overrides; metadata and other scopes survive. */
export function resetThemeScope(
  selection: ShowThemeSelection,
): ShowThemeSelection {
  return { ...selection, overrides: {}, legacyPolicy: "theme-defaults" }
}

/** Theme changes require the editor to keep or discard incompatible scopes explicitly. */
export function planThemeChange(
  current: ShowThemeSelection,
  next: ShowThemeSelection,
) {
  return {
    next,
    previous: structuredClone(current),
    requiresConfirmation:
      current.id !== next.id && Object.keys(current.overrides).length > 0,
  }
}

// Common visual boundary. An explicit independent screen gets no theme backdrop.
// Historical authored media is treated as an extension, never as independent.
export function resolveThemeBackdrop(
  theme: ResolvedShowTheme,
  slot: ShowThemeSlotId,
  authored?: {
    url?: string | null
    fit?: "cover" | "contain"
    position?: "center" | "top" | "bottom" | "left" | "right"
    overlayOpacity?: number
    treatment?: BackgroundTreatment
    fill?: BackgroundFill
  } | null,
) {
  const visual = theme.slots[slot]
  const allowAuthored =
    visual.inheritance !== "inherited" || !visual.inheritanceExplicit
  const localChoices = [
    theme.scopeOverrides.roles?.[theme.role]?.slots?.[slot],
    theme.scopeOverrides.slots?.[slot],
  ]
  const hasLocalSource = localChoices.some(
    (value) => value?.mediaUrl || value?.fill,
  )

  if (
    allowAuthored &&
    (authored?.url || authored?.fill) &&
    !(hasLocalSource && (visual.mediaUrl || visual.fill))
  ) {
    return {
      url: authored.fill ? undefined : (authored.url ?? undefined),
      ...(authored.fill ? { fill: authored.fill } : {}),
      fit: authored.fit ?? "cover",
      position: authored.position ?? "center",
      overlayOpacity: authored.overlayOpacity ?? 0,
      ...((visual.treatment ?? authored.treatment)
        ? { treatment: visual.treatment ?? authored.treatment }
        : {}),
    } as const
  }

  return {
    url: themeSlotAsset(theme, slot, "backgroundAssetId"),
    ...(visual.fill ? { fill: visual.fill } : {}),
    fit: visual.fit ?? "cover",
    position: "center",
    overlayOpacity: 0,
    ...(visual.treatment ? { treatment: visual.treatment } : {}),
  } as const
}
