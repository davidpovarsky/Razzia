import type { TadaShowV1 } from "../show-authoring-schema"

/**
 * Give public sequences without an authored opening an editable cover scene.
 * Existing cards keep their keys and order; saved private shows never use this.
 */
export function ensurePublicationOpening(show: TadaShowV1): TadaShowV1 {
  if (
    !show.posterUrl ||
    show.cards.length === 0 ||
    show.cards.some((card) => card.kind === "opening")
  ) {
    return show
  }

  const keys = new Set(show.cards.map((card) => card.key))
  const baseKey = "publication-opening"
  let key = baseKey
  let suffix = 1

  while (keys.has(key)) {
    key = `${baseKey}-${suffix}`
    suffix += 1
  }

  return {
    ...show,
    cards: [
      {
        key,
        kind: "opening",
        title: show.title,
        background: { url: show.posterUrl },
        durationMs: 4000,
        advance: "auto",
      },
      ...show.cards,
    ],
  }
}
