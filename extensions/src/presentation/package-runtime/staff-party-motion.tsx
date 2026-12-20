import type { RuntimeSnapshot } from "../../core/packages/protocol"
import { StageMotionLayer } from "../celebrations/StageMotionLayer"
import "./staff-party-motion.css"

const staffMotion = {
  opening: "01-Opening-Stationery",
  round: "02-Round-Folder-Reveal",
  leaderboard: "03-Leaderboard-Podium",
  winner: "04-Winner-Golden-Goblet",
  outro: "05-Outro-Rubber-Stamp",
} as const

const base = "/tadazz-show/celebrations/staff-party-original/1.2.0/motion"

type StaffMotion = keyof typeof staffMotion

export const usesStaffPartyMotion = (definition?: {
  id: string
  version: string
}) =>
  definition?.id === "staff-party-original" && definition.version === "1.2.0"

export function staffMotionFor(
  snapshot: RuntimeSnapshot,
): StaffMotion | undefined {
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
    const caption = snapshot.cardTitle?.trim()
    const customClosing = Boolean(
      snapshot.scene?.subtitle?.trim() ||
      snapshot.scene?.description?.trim() ||
      (caption && !/^thanks for playing[.!]?$/iu.test(caption)),
    )

    if (!customClosing) {
      return "outro"
    }
  }

  return undefined
}

export function StaffPartyMotionLayer({
  clip,
  snapshot,
  onPosterUnavailable,
}: {
  clip: StaffMotion
  snapshot: Pick<RuntimeSnapshot, "paused" | "reducedMotion" | "phaseElapsedMs">
  onPosterUnavailable?: () => void
}) {
  const path = `${base}/${staffMotion[clip]}`

  return (
    <StageMotionLayer
      videoUrl={`${path}.mp4`}
      posterUrl={`${path}.jpg`}
      clip={clip}
      className="tdz-staff-motion-image"
      loop={clip === "winner"}
      closingPrelude={clip === "outro"}
      paused={snapshot.paused}
      reducedMotion={snapshot.reducedMotion}
      elapsedMs={snapshot.phaseElapsedMs}
      onPosterUnavailable={onPosterUnavailable}
    />
  )
}
