import type { ShowThemeDefinition } from "./definition"
import type { ShowThemeRegistry } from "./registry"
import { themeSelectionKey, type ThemeSequenceItem } from "./sequence"
import type { StudioDefaults } from "../studio-timeline-schema"
import type { TadaShowV1 } from "../show-authoring-schema"
import { gamePosterUrlSchema } from "../game-poster"
import {
  createDefaultShowTheme,
  showThemeSelectionSchema,
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_ROLES,
  isSafeThemeAssetUrl,
  type ShowThemeAudioEvent,
  type ShowThemeSelection,
  type ThemeOverrides,
} from "./selection"

type AudioSelection = NonNullable<ThemeOverrides["audio"]>[ShowThemeAudioEvent]

function portableAudio({
  choice,
  event,
  previous,
  next,
}: {
  choice: NonNullable<AudioSelection>
  event: ShowThemeAudioEvent
  previous: ShowThemeDefinition
  next: ShowThemeDefinition
}): AudioSelection {
  const sourceVariant = previous.audioEvents[event].variants.find(
    (variant) => variant.id === choice.variantId,
  )
  const url =
    choice.mediaUrl ??
    previous.assets.find((asset) => asset.id === sourceVariant?.assetId)?.url
  const settings = {
    ...(choice.muted !== undefined ? { muted: choice.muted } : {}),
    ...(choice.volume !== undefined ? { volume: choice.volume } : {}),
  }

  if (!choice.variantId && !choice.mediaUrl) {
    return settings
  }

  if (sourceVariant?.silent && !choice.mediaUrl) {
    const silent = next.audioEvents[event].variants.find(
      (variant) => variant.silent,
    )

    return silent
      ? { variantId: silent.id, ...settings }
      : { ...settings, muted: true }
  }

  if (!url || !isSafeThemeAssetUrl(url)) {
    return undefined
  }

  // Variant identifiers belong to their theme. Match the actual recording,
  // never an identically named foreign variant with different media.
  const matching = next.audioEvents[event].variants.find((variant) =>
    next.assets.some(
      (asset) => asset.id === variant.assetId && asset.url === url,
    ),
  )

  if (matching) {
    return { variantId: matching.id, ...settings }
  }

  if (
    next.audioEvents[event].customMedia &&
    (url.startsWith("/media/") || url.startsWith("https://"))
  ) {
    return { mediaUrl: url, ...settings }
  }

  return undefined
}

/**
 * Change presentation while retaining the game's compatible soundtrack.
 * Canonical questions, timers and saved audio (including excerpt offsets) stay
 * in their original fields. Incompatible theme settings remain in the editor's
 * existing theme history; they are never reinterpreted by another renderer.
 */
export function preserveCompatibleThemeAudio({
  current,
  next,
  previousDefinition,
  nextDefinition,
}: {
  current: ShowThemeSelection
  next: ShowThemeSelection
  previousDefinition: ShowThemeDefinition
  nextDefinition: ShowThemeDefinition
}): ShowThemeSelection {
  const selection = structuredClone(next)
  selection.legacyPolicy ??= "preserve-saved"

  const copyAudio = (
    source: ThemeOverrides["audio"],
    target: ThemeOverrides["audio"],
  ): ThemeOverrides["audio"] => {
    const merged = { ...target }

    for (const event of SHOW_THEME_AUDIO_EVENTS) {
      const choice = source?.[event]

      // A previously saved choice for the destination theme takes precedence.
      if (!choice || target?.[event]) {
        continue
      }

      const compatible = portableAudio({
        choice,
        event,
        previous: previousDefinition,
        next: nextDefinition,
      })

      if (compatible) {
        merged[event] = compatible
      }
    }

    return Object.keys(merged).length ? merged : undefined
  }

  const audio = copyAudio(current.overrides.audio, selection.overrides.audio)

  if (audio) {
    selection.overrides.audio = audio
  }

  for (const role of SHOW_THEME_ROLES) {
    if (!nextDefinition.capabilities.roles.includes(role)) {
      continue
    }

    const roleAudio = copyAudio(
      current.overrides.roles?.[role]?.audio,
      selection.overrides.roles?.[role]?.audio,
    )

    if (roleAudio) {
      selection.overrides.roles ??= {}
      selection.overrides.roles[role] = {
        ...selection.overrides.roles[role],
        audio: roleAudio,
      }
    }
  }

  return selection
}

// Cover art is obtained from the exact admitted definition, never the latest
// version of a family or a guessed path. Private /media assets are only passed
// in by the existing account-scoped registry.
export function themePosterForDefinition(
  definition: ShowThemeDefinition | undefined,
) {
  const asset = definition?.assets.find(
    (candidate) =>
      candidate.id === definition.posterAssetId && candidate.kind === "image",
  )

  return asset && isSafeThemeAssetUrl(asset.url) && asset.url.startsWith("/")
    ? asset.url
    : undefined
}

// One game-wide selection transaction, used by Studio and semantic authoring.
// Round/card assignments remain explicit; content, scene settings, media, audio
// and history are not rewritten. The old theme's scoped choices are archived
// instead of interpreted by an unrelated renderer.
type ThemeChangeFields = Pick<
  StudioDefaults,
  | "showTheme"
  | "showComposition"
  | "showCompositionScopeAliases"
  | "stageLook"
  | "motionKit"
  | "themeHistory"
>

export function planGameThemeChange({
  defaults = {},
  items,
  posterUrl,
  next,
  registry,
  composition,
}: {
  defaults?: NonNullable<TadaShowV1["defaults"]>
  items: readonly ThemeSequenceItem[]
  posterUrl?: string
  next: ShowThemeSelection
  registry: ShowThemeRegistry
  composition?: StudioDefaults["showComposition"]
}): { defaults: ThemeChangeFields; posterUrl: string | undefined } | undefined {
  const selected = showThemeSelectionSchema.parse(
    defaults.showTheme ?? createDefaultShowTheme(),
  )
  const currentKey = themeSelectionKey(selected)
  const nextKey = themeSelectionKey(next)
  const definition = registry.get(next.id, next.version)

  if (!definition) {
    return undefined
  }

  const history = (defaults.themeHistory ?? []).map((item) =>
    showThemeSelectionSchema.parse(item),
  )
  const archived = history.filter(
    (item) => ![currentKey, nextKey].includes(themeSelectionKey(item)),
  )
  const different = currentKey !== nextKey

  if (different && defaults.showTheme && archived.length >= 32) {
    return undefined
  }

  const changedComposition =
    JSON.stringify(defaults.showComposition) !== JSON.stringify(composition)
  const previous = registry.get(selected.id, selected.version)
  let destination = structuredClone(next)

  if (different) {
    const saved = [...history]
      .reverse()
      .find((item) => themeSelectionKey(item) === nextKey)
    destination = structuredClone(saved ?? next)
  } else if (!changedComposition) {
    destination = structuredClone(selected)
  }

  const selection = previous
    ? preserveCompatibleThemeAudio({
        current: selected,
        next: destination,
        previousDefinition: previous,
        nextDefinition: definition,
      })
    : {
        ...destination,
        legacyPolicy: destination.legacyPolicy ?? ("preserve-saved" as const),
      }

  // Bundled cover art is derived. Existing owner-uploaded covers are retained
  // unless they are themselves declared posters from an installed theme.
  const customPoster =
    posterUrl?.startsWith("/media/") &&
    !registry
      .list()
      .some((theme) => themePosterForDefinition(theme) === posterUrl)
  const candidate = composition
    ? undefined
    : themePosterForDefinition(definition)
  const admissible = gamePosterUrlSchema.safeParse(candidate)
  let updatedPoster = posterUrl

  if (!customPoster && (different || changedComposition)) {
    updatedPoster = admissible.success ? admissible.data : undefined
  }

  return {
    defaults: {
      showTheme: selection,
      showComposition: composition,
      showCompositionScopeAliases: items.some((item) =>
        [item.themeAssignment?.round, item.themeAssignment?.card].some(
          (choice) => typeof choice === "object" && choice.composition,
        ),
      )
        ? defaults.showCompositionScopeAliases
        : undefined,
      stageLook: "theme",
      motionKit: undefined,
      themeHistory:
        different && defaults.showTheme
          ? [...archived, structuredClone(selected)]
          : history,
    },
    posterUrl: updatedPoster,
  }
}
