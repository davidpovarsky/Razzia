import artwork from "./celebration-cover-art.json" with { type: "json" }

/** Original generated title artwork, kept separate from editable stage data.
 * The 1.0.0 definitions remain available for existing version-pinned games.
 */
export const CELEBRATION_COVER_VERSION = "1.1.0" as const

export const celebrationCoverArt = Object.freeze(artwork)

export function celebrationCover(id: string) {
  return celebrationCoverArt.find((item) => item.id === id)
}
