import type { ResolvedShowTheme } from "../../core/show-themes/resolve"

/** Colours of one join screen. Everything else is shared by all themes. */
interface LobbySkin {
  base: string
  panel: string
  board: string
  card: string
  ink: string
  accent: string
  boardInk?: string
  boardAccent?: string
  cardInk?: string
  /** Replaces the theme's lobby picture where newer approved art exists. */
  art?: string
  font?: string
}

const RUBIK = '"Rubik Variable", Rubik, "Heebo Variable", Arial, sans-serif'

/** Only themes whose own tokens do not already describe their join screen. */
const SKINS: Record<string, Partial<LobbySkin>> = {
  "tadazz-classic": {
    base: "#180837",
    panel: "#372070",
    board: "#1f0d4c",
    card: "#35206f",
    accent: "#ffe36c",
  },
  "story-builder": {
    base: "#0c1036",
    panel: "#1a2560",
    board: "#10163f",
    card: "#24327a",
    accent: "#ffdb80",
  },
  "staff-party": {
    base: "#fff4de",
    panel: "#fffaf0",
    board: "#e2ecf1",
    card: "#fff8ea",
    ink: "#203a47",
    accent: "#a92f28",
  },
  "family-mixup": {
    base: "#f6efe3",
    panel: "#fffaf1",
    board: "#fff3d9",
    card: "#f1ebfa",
    ink: "#173269",
    accent: "#8b5016",
  },
  "perfect-pair": {
    base: "#0a2b21",
    panel: "#123a2f",
    board: "#0e3027",
    card: "#f6ecd3",
    cardInk: "#183c34",
    accent: "#efc77a",
    font: '"Heebo Perfect Pair", "Rubik Variable", Rubik, sans-serif',
  },
  "birthday-spotlight": {
    base: "#090f41",
    panel: "#10205f",
    board: "#0c1850",
    card: "#1b3080",
    accent: "#ffca66",
  },
  "through-the-years": {
    base: "#38100f",
    panel: "#4a1920",
    board: "#f1dfba",
    boardInk: "#342126",
    boardAccent: "#7b3327",
    card: "#fcf3de",
    accent: "#edbf78",
  },
  "the-big-12": {
    base: "#f7e6da",
    panel: "#f5eafa",
    board: "#fff5e8",
    card: "#f8e7f0",
    ink: "#482a54",
    accent: "#9a2f63",
    art: "/tadazz-show/celebrations/the-big-12/1.4.0/assets/12-Gameplay-Background.png",
  },
  "mystery-noir": {
    base: "#15171d",
    panel: "#2b2a30",
    board: "#1d1f26",
    card: "#dccaa3",
    cardInk: "#2b2118",
  },
}

function customised(theme: ResolvedShowTheme): boolean {
  const { fill, mediaUrl, treatment } = theme.slots.lobby

  return Boolean(fill ?? mediaUrl ?? treatment)
}

/**
 * A host's own lobby background stays visible behind the panels: the stage
 * already paints it, so this screen then adds no picture of its own.
 */
export function lobbyArtwork(theme: ResolvedShowTheme | null) {
  if (!theme || customised(theme)) {
    return undefined
  }

  const own = theme.definition.assets.find(
    (asset) =>
      asset.id === theme.slots.lobby.backgroundAssetId &&
      asset.kind === "image",
  )?.url

  return SKINS[theme.definition.id]?.art ?? own
}

/** These approved pictures carry another show name across the top. */
export function hasPaintedShowName(url: string | undefined): boolean {
  return Boolean(url && /\/originals\/[^/]+\/1\.1\.0\//u.test(url))
}

export function lobbySkin(
  theme: ResolvedShowTheme | null,
): Required<Omit<LobbySkin, "art">> {
  const tokens = theme?.definition.tokens
  const skin = {
    base: tokens?.background ?? "#180837",
    panel: tokens?.palette.purple ?? "#372070",
    board: tokens?.background ?? "#1f0d4c",
    card: tokens?.palette.purple ?? "#35206f",
    ink: tokens?.foreground ?? "#fff7e6",
    accent: tokens?.accent ?? "#ffe36c",
    font: RUBIK,
    ...SKINS[theme?.definition.id ?? "tadazz-classic"],
  }

  return {
    ...skin,
    boardInk: skin.boardInk ?? skin.ink,
    boardAccent: skin.boardAccent ?? skin.accent,
    cardInk: skin.cardInk ?? skin.boardInk ?? skin.ink,
  }
}
