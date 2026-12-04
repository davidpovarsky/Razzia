import type { UploadedMedia } from "@razzia/common/types/game"
import {
  BUILT_IN_SOUNDS_LIST,
  BUILT_IN_SOUND_PACKS,
  BUILT_IN_MEDIA_CATALOG,
  type BuiltinMediaCatalogItem,
  PLATFORM_AUDIO_ASSETS,
  type MediaLibraryMetadata,
  type ResolvedSoundPack,
  type ShowMediaCatalogItem,
  type ShowThemeDefinition,
} from "@razzia/extensions/core"
import measuredAudio from "@razzia/extensions/core/show-themes/original-audio-assets.json" with { type: "json" }

export type MediaCategory = NonNullable<MediaLibraryMetadata["category"]>

export interface MediaLibraryItem extends UploadedMedia {
  label: string
  builtIn: boolean
  categories: MediaCategory[]
  library: MediaLibraryMetadata
  artworkUrl?: string
}

export interface MediaLibraryFilters {
  query: string
  type: "all" | UploadedMedia["type"]
  category: "all" | MediaCategory
  mood: string
  tag: string
}

export const categorySupportsType = (
  category: "all" | MediaCategory,
  type?: "all" | UploadedMedia["type"],
) =>
  !type ||
  type === "all" ||
  category === "all" ||
  category === "other" ||
  (type === "audio"
    ? category === "music" || category === "sfx"
    : category === "background")

const cleanTags = (tags: string[]) =>
  [
    ...new Set(tags.map((tag) => tag.trim().slice(0, 48)).filter(Boolean)),
  ].slice(0, 12)

/** Classification follows declared playback roles; no mood or seamless-loop guesses. */
export function buildBuiltinMedia({
  theme,
  pack,
  translate,
  locale = "en",
  legacy = false,
  catalog = BUILT_IN_MEDIA_CATALOG.items,
}: {
  theme: ShowThemeDefinition
  pack: ResolvedSoundPack
  translate: (key: string) => string
  locale?: string
  legacy?: boolean
  catalog?: readonly BuiltinMediaCatalogItem[]
}): MediaLibraryItem[] {
  const items = new Map<string, MediaLibraryItem>()
  const byAsset = new Map(theme.assets.map((asset) => [asset.id, asset]))
  const localized =
    theme.localizations?.[
      locale.split("-")[0] as keyof NonNullable<typeof theme.localizations>
    ] ?? theme.localizations?.en
  const label = (key: string) => localized?.[key] ?? translate(key)
  const themeName = label(theme.nameKey)
  const poster = byAsset.get(theme.posterAssetId)
  const artworkUrl = poster?.kind === "image" ? poster.url : undefined
  const add = (item: MediaLibraryItem) => {
    const previous = items.get(item.url)

    if (!previous) {
      items.set(item.url, item)

      return
    }

    previous.categories = [
      ...new Set([...previous.categories, ...item.categories]),
    ]
    previous.library.tags = cleanTags([
      ...(previous.library.tags ?? []),
      ...(item.library.tags ?? []),
    ])

    if (
      previous.library.durationSeconds === undefined &&
      item.library.durationSeconds !== undefined
    ) {
      previous.library.durationSeconds = item.library.durationSeconds
    }

    // A shared recording may serve both one-shot and continuous roles.
    if (previous.library.loop !== item.library.loop) {
      previous.library.loop = undefined
    }

    previous.artworkUrl ??= item.artworkUrl
  }
  const audio = ({
    name,
    url,
    title,
    category,
    tags,
    loop,
    durationSeconds,
    artwork,
  }: {
    name: string
    url: string
    title: string
    category: MediaCategory
    tags: string[]
    loop?: boolean
    durationSeconds?: number
    artwork?: string
  }) =>
    add({
      name,
      url,
      label: title,
      type: "audio",
      builtIn: true,
      categories: [category],
      library: {
        category,
        tags: cleanTags(tags),
        ...(loop !== undefined ? { loop } : {}),
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      },
      ...(artwork ? { artworkUrl: artwork } : {}),
    })
  for (const sound of BUILT_IN_SOUNDS_LIST) {
    const title = translate(
      `extensions:audio.cue${sound.cueId
        .charAt(0)
        .toUpperCase()}${sound.cueId.slice(1)}`,
    )
    audio({
      name: sound.name,
      url: sound.url,
      title,
      category: sound.cueId === "answersMusic" ? "music" : "sfx",
      tags: [title],
      loop: sound.defaultLoop,
    })
  }
  for (const asset of PLATFORM_AUDIO_ASSETS) {
    const title = translate(`extensions:audioPacks.slots.${asset.key}`)
    const configured =
      asset.key === "voting"
        ? pack.cues.answersMusic
        : pack.soundtrack[asset.key]
    audio({
      name: asset.url.split("/").at(-1) ?? asset.assetId,
      url: asset.url,
      title,
      category: "music",
      tags: [title],
      loop: configured?.url === asset.url ? configured.loop : undefined,
    })
  }
  const declaredBuiltinUrls = new Set([
    ...catalog.map((item) => item.url),
    ...BUILT_IN_SOUNDS_LIST.map((item) => item.url),
    ...PLATFORM_AUDIO_ASSETS.map((item) => item.url),
    ...theme.assets.map((item) => item.url),
    ...BUILT_IN_SOUND_PACKS.flatMap((declaredPack) =>
      [
        ...Object.values(declaredPack.cues ?? {}),
        ...Object.values(declaredPack.soundtrack ?? {}),
        ...Object.values(declaredPack.effects ?? {}),
      ].flatMap((setting) => (setting.url ? [setting.url] : [])),
    ),
  ])
  for (const [slot, setting] of Object.entries(pack.soundtrack)) {
    if (!setting.url || !declaredBuiltinUrls.has(setting.url)) {
      continue
    }

    const title = translate(`extensions:audioPacks.slots.${slot}`)
    audio({
      name: setting.url.split("/").at(-1) ?? slot,
      url: setting.url,
      title: `${pack.name} · ${title}`,
      category: "music",
      tags: [title],
      loop: setting.loop,
    })
  }
  for (const [event, setting] of Object.entries(pack.effects)) {
    if (!setting.url || !declaredBuiltinUrls.has(setting.url)) {
      continue
    }

    const title = translate(`extensions:audioPacks.events.${event}`)
    audio({
      name: setting.url.split("/").at(-1) ?? event,
      url: setting.url,
      title,
      category: "sfx",
      tags: [title],
      loop: setting.loop,
    })
  }

  if (!legacy) {
    for (const [event, spec] of Object.entries(theme.audioEvents)) {
      for (const variant of spec.variants) {
        if (!variant.assetId || variant.silent) {
          continue
        }

        const asset = byAsset.get(variant.assetId)

        if (asset?.kind !== "audio") {
          continue
        }

        const measured = measuredAudio.find(
          (entry) => entry.url === asset.url && entry.sha256 === asset.sha256,
        )
        const title = translate(`extensions:themes.audio.${event}`)
        audio({
          name: asset.id,
          url: asset.url,
          title,
          category: event === "answersMusic" ? "music" : "sfx",
          tags: [themeName, title],
          loop: variant.loop,
          durationSeconds: measured?.durationSeconds,
          artwork: artworkUrl,
        })
      }
    }
  }

  const backgroundIds = new Map<string, Set<string>>()
  for (const slot of Object.values(theme.slots)) {
    for (const variant of slot.variants) {
      if (!variant.backgroundAssetId) {
        continue
      }

      const labels =
        backgroundIds.get(variant.backgroundAssetId) ?? new Set<string>()
      labels.add(label(variant.labelKey))
      backgroundIds.set(variant.backgroundAssetId, labels)
    }
  }
  for (const [id, labels] of backgroundIds) {
    const asset = byAsset.get(id)

    if (!asset || (asset.kind !== "image" && asset.kind !== "video")) {
      continue
    }

    add({
      name: asset.id,
      url: asset.url,
      label: `${themeName} · ${[...labels][0] ?? asset.id}`,
      type: asset.kind,
      builtIn: true,
      categories: ["background"],
      library: {
        category: "background",
        tags: cleanTags([themeName, ...labels]),
      },
    })
  }

  for (const entry of catalog) {
    const moods = entry.moodIds.map((mood) =>
      translate(`extensions:mediaLibrary.moodNames.${mood}`),
    )
    const tags = cleanTags([entry.title, ...entry.tags, ...moods])
    const previous = items.get(entry.url)

    if (previous) {
      // Preserve each existing role and loop policy while adding measured facts.
      previous.library.durationSeconds ??= entry.durationSeconds
      previous.library.mood ??= moods[0]
      previous.library.tags = cleanTags([
        ...(previous.library.tags ?? []),
        ...tags,
      ])
      previous.label = `${previous.label} · ${entry.title}`

      continue
    }

    add({
      name: entry.url.split("/").at(-1) ?? entry.id,
      label: entry.title,
      url: entry.url,
      type: entry.type,
      builtIn: true,
      categories: [entry.category],
      library: {
        category: entry.category,
        tags,
        ...(moods[0] ? { mood: moods[0] } : {}),
        ...(entry.durationSeconds !== undefined
          ? { durationSeconds: entry.durationSeconds }
          : {}),
        ...(entry.loop !== undefined ? { loop: entry.loop } : {}),
        ...(entry.seamlessLoop !== undefined
          ? { seamlessLoop: entry.seamlessLoop }
          : {}),
      },
    })
  }

  return [...items.values()]
}

export function uploadedLibraryItems(
  uploads: readonly UploadedMedia[],
  catalog: readonly ShowMediaCatalogItem[] = [],
): MediaLibraryItem[] {
  return uploads.map((item) => {
    const saved = catalog.find((entry) => entry.url === item.url)
    const library = saved?.library ?? {}

    return {
      ...item,
      label: item.name,
      builtIn: false,
      library,
      categories: [library.category ?? "other"],
    }
  })
}

export function filterLibraryItems(
  items: readonly MediaLibraryItem[],
  filters: MediaLibraryFilters,
) {
  const query = filters.query.trim().toLocaleLowerCase()

  return items.filter(
    (item) =>
      (filters.type === "all" || item.type === filters.type) &&
      (filters.category === "all" ||
        item.categories.includes(filters.category)) &&
      (!filters.mood || item.library.mood === filters.mood) &&
      (!filters.tag || item.library.tags?.includes(filters.tag)) &&
      (!query ||
        [item.name, item.label, item.library.mood, ...(item.library.tags ?? [])]
          .filter(Boolean)
          .some((text) => text?.toLocaleLowerCase().includes(query))),
  )
}

export function libraryItemDisabled(
  item: MediaLibraryItem,
  acceptType?: "all" | UploadedMedia["type"],
  allowedBuiltinUrls?: readonly string[],
) {
  return Boolean(
    (acceptType && acceptType !== "all" && item.type !== acceptType) ||
    (item.builtIn &&
      allowedBuiltinUrls &&
      !allowedBuiltinUrls.includes(item.url)),
  )
}
