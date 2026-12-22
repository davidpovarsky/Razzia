export type StaffMotionClip =
  "opening" | "round" | "leaderboard" | "winner" | "outro"

export function staffMotionLoops(clip: StaffMotionClip): boolean {
  return clip === "round" || clip === "leaderboard" || clip === "winner"
}

/** Every package version drawn for the approved films; saved games keep theirs. */
const staffMotionVersions = ["1.2.0", "1.2.1"]

export function usesStaffPartyMotion(definition?: {
  id: string
  version: string
}): boolean {
  return (
    definition?.id === "staff-party-original" &&
    staffMotionVersions.includes(definition.version)
  )
}

interface StaffClosingCaption {
  title?: string
  subtitle?: string
  description?: string
}

export function hasStaffClosingCopy(scene: StaffClosingCaption): boolean {
  const title = scene.title?.trim()

  return Boolean(
    scene.subtitle?.trim() ||
    scene.description?.trim() ||
    (title && !/^thanks for playing[.!]?$/iu.test(title)),
  )
}

export function isStaffClosingPrelude(
  definition: { id: string; version: string } | undefined,
  scene?: StaffClosingCaption & {
    kind: string
    mediaUrl?: string
    media?: unknown
  },
): boolean {
  return Boolean(
    usesStaffPartyMotion(definition) &&
    scene?.kind === "closing" &&
    !scene.mediaUrl &&
    !scene.media &&
    hasStaffClosingCopy(scene),
  )
}
