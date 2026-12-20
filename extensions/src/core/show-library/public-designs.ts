// Keep the editor and server allowlist independent of loading complete game documents.
// A catalogue parity test checks these IDs against the published ready-made games. 
export const publicDesignIds = [
  "tadazz-classic",
  "family-mixup",
  "royal-quiz",
  "mystery-noir",
  "school-files",
  "story-builder",
  "number-quest",
  "time-travellers",
  "around-the-world",
  "perfect-pair",
  "birthday-spotlight",
  "through-the-years",
  "the-big-12",
  "office-plot-twist-atelier",
] as const

const approved = new Set<string>(publicDesignIds)

export function isPublicDesign({ id }: { id: string }) {
  return approved.has(id)
}

/** Private client games may retain their exact pins, never offer them as new choices. */
export function canOfferInstalledDesign({ id }: { id: string }) {
  return id !== "yhs-atelier"
}
