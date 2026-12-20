import type { ActiveSceneData } from "../../core/studio-timeline-schema"

interface PreviewSampleSceneOptions {
  locale: string
  scored?: boolean
  celebration?: "leaderboard" | "podium" | "winner" | "closing"
}

/** This data is only used by the readonly renderer, never by the game engine. */
export function previewSampleSceneData(
  kind: string | undefined,
  supplied: ActiveSceneData | null | undefined,
  { locale, celebration, scored }: PreviewSampleSceneOptions,
): ActiveSceneData | null | undefined {
  if (supplied?.leaderboard?.entries.length) {
    return supplied
  }

  if (
    scored === false ||
    celebration === "closing" ||
    (kind !== "leaderboard" && kind !== "closing" && celebration !== "winner")
  ) {
    return supplied
  }

  const sampleNames: Record<string, string> = {
    en: "Sample player",
    he: "שחקן לדוגמה",
    fr: "Joueur exemple",
    de: "Beispielspieler",
    es: "Jugador de ejemplo",
    it: "Giocatore esempio",
    ja: "サンプルプレイヤー",
    tr: "Örnek oyuncu",
    vi: "Người chơi mẫu",
  }
  let revealFromRank: 3 | 5 | undefined = undefined

  if (celebration === "podium") {
    revealFromRank = 3
  } else if (celebration === "leaderboard") {
    revealFromRank = 5
  }

  const scores = [1480, 1320, 1150, 960, 830]

  return {
    ...supplied,
    leaderboard: {
      ...supplied?.leaderboard,
      isFinal:
        kind === "closing" ||
        celebration === "podium" ||
        celebration === "winner",
      ...(revealFromRank ? { revealFromRank } : {}),
      entries: scores.slice(0, revealFromRank ?? 4).map((points, index) => ({
        rank: index + 1,
        displayName: `${sampleNames[locale] ?? sampleNames.en} ${index + 1}`,
        points,
      })),
    },
  }
}
