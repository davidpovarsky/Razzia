import {
  hasStaffClosingCopy,
  staffMotionFollowsClock,
  staffMotionLoops,
  staffPodiumLandedMs,
  type StaffMotionClip,
} from "../../core/staff-scene-motion"
import type { RuntimeSnapshot } from "../../core/packages/protocol"
import { useOptionalShowTheme } from "../show-themes/context"
import { StageMotionLayer } from "../celebrations/StageMotionLayer"
import "./staff-party-motion.css"

const staffMotion = {
  opening: "01-Opening-Stationery",
  round: "02-Round-Folder-Reveal",
  leaderboard: "03-Leaderboard-Podium",
  winner: "04-Winner-Golden-Goblet",
  outro: "05-Outro-Rubber-Stamp",
} satisfies Record<StaffMotionClip, string>

const base = "/tadazz-show/celebrations/staff-party-original/1.2.0/motion"
const starts = "/tadazz-show/celebrations/staff-party-original/1.3.0/film-start"

// Held for the whole game: a picture that nothing holds is dropped, and the
// winner then stood on an empty wall while it was fetched again.
const heldFilmStarts: HTMLImageElement[] = []

/** Loads the pictures that must stand the moment their scene begins. */
export function preloadStaffFilmStarts(): void {
  if (heldFilmStarts.length > 0) {
    return
  }

  for (const url of [
    ...Object.values(staffMotion).map((name) => `${starts}/${name}.webp`),
    "/tadazz-show/celebrations/staff-party-original/1.3.0/winner-wall.webp",
  ]) {
    const image = new Image()
    image.src = url
    heldFilmStarts.push(image)
  }
}

export function staffMotionFor(
  snapshot: RuntimeSnapshot,
): StaffMotionClip | undefined {
  if (snapshot.role === "player" || snapshot.media) {
    return undefined
  }

  if (snapshot.phase === "opening") {
    return "opening"
  }
  if (
    snapshot.phase === "interlude" &&
    (snapshot.cardKind === "transition" ||
      /^(round-one|round-two|round-three|round-four)$/u.test(
        snapshot.scene?.preset ?? "",
      )) &&
    snapshot.cardTitle?.trim()
  ) {
    return "round"
  }
  if (
    snapshot.phase === "leaderboard" &&
    snapshot.leaders.some((leader) => leader.score > 0)
  ) {
    return "leaderboard"
  }
  if (snapshot.phase === "closing" && snapshot.cardKind === "closing") {
    if (
      !hasStaffClosingCopy({
        title: snapshot.cardTitle,
        subtitle: snapshot.scene?.subtitle,
        description: snapshot.scene?.description,
      })
    ) {
      return "outro"
    }
  }

  return undefined
}

export function StaffPartyMotionLayer({
  clip,
  snapshot,
  onLanded,
  onPosterUnavailable,
}: {
  clip: StaffMotionClip
  snapshot: Pick<RuntimeSnapshot, "paused" | "reducedMotion" | "phaseElapsedMs">
  onLanded?: () => void
  onPosterUnavailable?: () => void
}) {
  const path = `${base}/${staffMotion[clip]}`
  const version = useOptionalShowTheme()?.definition.version

  return (
    <StageMotionLayer
      videoUrl={`${path}.mp4`}
      posterUrl={`${path}.jpg`}
      startUrl={`${starts}/${staffMotion[clip]}.webp`}
      clip={clip}
      className="tdz-staff-motion-image"
      loop={staffMotionLoops(clip, version)}
      followClock={staffMotionFollowsClock(clip, version)}
      closingPrelude={clip === "outro"}
      paused={snapshot.paused}
      reducedMotion={snapshot.reducedMotion}
      elapsedMs={snapshot.phaseElapsedMs}
      settledAtMs={
        clip === "leaderboard" && staffMotionFollowsClock(clip, version)
          ? staffPodiumLandedMs
          : undefined
      }
      onSettled={onLanded}
      onPosterUnavailable={onPosterUnavailable}
    />
  )
}

/** A trusted film in the existing platform curtain hold, after a custom caption. */
export function StaffPartyClosingSweep({
  elapsedMs,
  paused = false,
}: {
  elapsedMs: number
  paused?: boolean
}) {
  return (
    <StaffPartyMotionLayer
      clip="outro"
      snapshot={{ paused, reducedMotion: false, phaseElapsedMs: elapsedMs }}
    />
  )
}
