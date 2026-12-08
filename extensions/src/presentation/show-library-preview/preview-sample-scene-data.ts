import type { ActiveSceneData } from "../../core/studio-timeline-schema"

/** This data is only used by the readonly renderer, never by the game engine. */
export function previewSampleSceneData(
  kind: string | undefined,
  supplied: ActiveSceneData | null | undefined,
  locale: string,
): ActiveSceneData | null | undefined {
  if (kind !== "leaderboard" && kind !== "closing") {
    return supplied
  }

  if (supplied?.leaderboard?.entries.length) {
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

  return {
    ...supplied,
    leaderboard: {
      ...supplied?.leaderboard,
      isFinal: kind === "closing",
      entries: [1480, 1320, 1150, 960].map((points, index) => ({
        rank: index + 1,
        displayName:
          (sampleNames[locale] ?? sampleNames.en) + " " + (index + 1),
        points,
      })),
    },
  }
}
