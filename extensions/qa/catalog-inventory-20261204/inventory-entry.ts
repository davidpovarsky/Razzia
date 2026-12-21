import {
  showThemeRegistry,
  BUILT_IN_SOUNDS_LIST,
  PLATFORM_AUDIO_ASSETS,
  CLASSIC_SOUND_PACK,
} from "@razzia/extensions/core"
interface InventoryEntry {
  url: string
  declarations: unknown[]
  roles: string[]
  events?: string[]
}

const items = new Map<string, InventoryEntry>()
function add(url: string, value: unknown, role?: string) {
  if (!url.startsWith("/")) {
    return
  }

  const existing: InventoryEntry = items.get(url) ?? {
    url,
    declarations: [],
    roles: [],
  }
  existing.declarations.push(value)

  if (role && !existing.roles.includes(role)) {
    existing.roles.push(role)
  }

  items.set(url, existing)
}
for (const theme of showThemeRegistry.listLatest()) {
  for (const asset of theme.assets) {
    const background = Object.values(theme.slots).some((slot) =>
      slot.variants.some((variant) => variant.backgroundAssetId === asset.id),
    )
    const events = Object.entries(theme.audioEvents)
      .filter(([, spec]) =>
        spec.variants.some((variant) => variant.assetId === asset.id),
      )
      .map(([event]) => event)
    const { kind, ...assetFields } = asset

    add(
      asset.url,
      { kind, theme: theme.id, version: theme.version, ...assetFields },
      background ? "background" : undefined,
    )

    if (asset.kind === "audio") {
      for (const event of events) {
        const row = items.get(asset.url)
        const role = event === "answersMusic" ? "music" : "sfx"

        if (!row) {
          throw new Error("Audio asset is missing from the local inventory")
        }

        if (!row.roles.includes(role)) {
          row.roles.push(role)
        }

        row.events ??= []

        if (!row.events.includes(event)) {
          row.events.push(event)
        }
      }
    }
  }
}
for (const item of BUILT_IN_SOUNDS_LIST) {
  add(
    item.url,
    { kind: "legacy-cue", ...item },
    item.cueId === "answersMusic" ? "music" : "sfx",
  )
}
for (const item of PLATFORM_AUDIO_ASSETS) {
  add(item.url, { kind: "owner-authorized-platform", ...item }, "music")
}
for (const [slot, setting] of Object.entries(CLASSIC_SOUND_PACK.soundtrack)) {
  if (setting.url) {
    add(
      setting.url,
      { kind: "classic-soundtrack", slot, loop: setting.loop },
      "music",
    )
  }
}
for (const [event, setting] of Object.entries(CLASSIC_SOUND_PACK.effects)) {
  if (setting.url) {
    add(
      setting.url,
      { kind: "classic-effect", event, loop: setting.loop },
      "sfx",
    )
  }
}
console.log(
  JSON.stringify(
    {
      sourceRevision: "2a157094d9500298259d04890bad69b3bc33ff79",
      themes: showThemeRegistry.listLatest().map((theme) => ({
        id: theme.id,
        version: theme.version,
        assets: theme.assets.length,
      })),
      items: [...items.values()],
    },
    null,
    2,
  ),
)
