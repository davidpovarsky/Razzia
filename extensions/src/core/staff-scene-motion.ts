export type StaffMotionClip =
  "opening" | "round" | "leaderboard" | "winner" | "outro"

/**
 * From 1.3.0 the round and podium films play once and rest on their last frame,
 * because their words stand inside the moving paper and boxes. Saved games on
 * an earlier version keep the loop that they were made with.
 */
export function staffMotionLoops(
  clip: StaffMotionClip,
  version?: string,
): boolean {
  return (
    clip === "winner" ||
    ((clip === "round" || clip === "leaderboard") &&
      (version === "1.2.0" || version === "1.2.1"))
  )
}

/** Words stand on the moving paper and drawers of these two films, so a film that
 * loads late must catch up with the scene clock that times the words. */
export function staffMotionFollowsClock(
  clip: StaffMotionClip,
  version?: string,
): boolean {
  return (
    (clip === "round" || clip === "leaderboard") &&
    !staffMotionLoops(clip, version)
  )
}

/** The podium drawers stand still from here to the end of their film. */
export const staffPodiumLandedMs = 3334

/** Where a late film continues, or undefined when it is close enough. */
export function lateFilmPosition(
  film: { currentTime: number; duration: number },
  sceneMs: number,
): number | undefined {
  const target = Math.min(sceneMs / 1000, film.duration)

  return target - film.currentTime > 0.12 ? target : undefined
}

/** Every package version drawn for the approved films; saved games keep theirs. */
const staffMotionVersions = ["1.2.0", "1.2.1", "1.3.0"]

export function usesStaffPartyMotion(definition?: {
  id: string
  version: string
}): boolean {
  return (
    definition?.id === "staff-party-original" &&
    staffMotionVersions.includes(definition.version)
  )
}

/** From 1.3.0 the join screen has its own register of names, so the platform
 * does not add its board below the stage. Published versions still need it. */
export function drawsOwnRegister(definition?: {
  id: string
  version: string
}): boolean {
  return (
    definition?.id === "staff-party-original" && definition.version === "1.3.0"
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
