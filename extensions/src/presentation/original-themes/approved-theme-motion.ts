import { cubicBezier, spring } from "motion"
import type { OriginalThemeId } from "../../core/show-themes/original-theme-families"
import {
  isApprovedTheme,
  type ApprovedThemeId,
} from "./approved-theme-contract"

interface MotionResult {
  frames: Keyframe[]
  easing?: string
}
type Admission = "question" | "answer"

const profiles: Record<ApprovedThemeId, { bounce: number; duration: number }> =
  {
    "royal-quiz": { bounce: 0.06, duration: 850 },
    "neon-arcade": { bounce: 0.02, duration: 600 },
    "mystery-noir": { bounce: 0, duration: 1000 },
    "sports-arena": { bounce: 0.08, duration: 550 },
    "magic-storybook": { bounce: 0.1, duration: 900 },
    "retro-tv": { bounce: 0.04, duration: 700 },
  }

const lightEnvelope = cubicBezier(0.15, 0.8, 0.3, 1)
const frameCache = new Map<string, Keyframe[]>()
const fixed = (value: number) => Math.round(value * 10000) / 10000

function transformFor(
  family: ApprovedThemeId,
  admission: Admission,
  { remaining, side }: { remaining: number; side: number },
) {
  const r = fixed(remaining)
  const answer = admission === "answer"

  switch (family) {
    case "royal-quiz":
      return `perspective(1400px) translate3d(0,${fixed(r * (answer ? 24 : 18))}px,0) rotateX(${fixed(r * (answer ? -7 : -2))}deg)`

    case "neon-arcade":
      return `translate3d(${fixed(r * (answer ? side * 38 : 0))}px,${fixed(r * (answer ? 0 : 12))}px,0) scaleX(${fixed(1 - r * 0.018)})`

    case "mystery-noir":
      return `translate3d(0,${fixed(r * (answer ? 16 : 12))}px,0)`

    case "sports-arena":
      return `translate3d(${fixed(r * (answer ? side * 64 : -30))}px,0,0) skewX(${fixed(r * (answer ? side * -3 : -2))}deg)`

    case "magic-storybook":
      return answer
        ? `perspective(1500px) translate3d(${fixed(r * side * 12)}px,${fixed(r * 27)}px,0) rotateY(${fixed(r * side * -9)}deg)`
        : `translate3d(0,${fixed(r * 16)}px,0) scale(${fixed(1 - r * 0.012)})`

    case "retro-tv":
      return `perspective(1200px) translate3d(0,${fixed(r * (answer ? 12 : 0))}px,0) rotateX(${fixed(r * (answer ? -28 : 0))}deg) scale(${fixed(1 - r * (answer ? 0 : 0.018))})`
  }
}

/**
 * Motion's MIT spring generator is sampled as a pure curve, never played here.
 * The existing TadazzV4Motion owner owns the WAAPI instances, cue schedule,
 * reduced-motion duration, pause/resume, deadline and cleanup. No library
 * timeline, frame loop, animation completion handler or gameplay timer exists
 * in this module.
 */
export function approvedAdmissionFrames(
  family: ApprovedThemeId,
  admission: Admission,
  side: number,
): Keyframe[] {
  const key = `${family}:${admission}:${side < 0 ? -1 : 1}`
  const cached = frameCache.get(key)

  if (cached) {
    return cached.map((frame) => ({ ...frame }))
  }

  const profile = profiles[family]
  const curve = spring({
    keyframes: [0, 1],
    duration: profile.duration,
    bounce: profile.bounce,
  })
  const frames = Array.from({ length: 25 }, (_, index): Keyframe => {
    const offset = index / 24
    const progress =
      index === 24
        ? 1
        : Math.max(
            0,
            Math.min(1.035, curve.next(offset * profile.duration).value),
          )

    return {
      offset,
      opacity:
        index === 0 ? 0 : fixed(lightEnvelope(Math.min(1, offset * 2.2))),
      transform:
        index === 24
          ? "none"
          : transformFor(family, admission, {
              remaining: 1 - progress,
              side,
            }),
    }
  })

  frameCache.set(key, frames)

  return frames.map((frame) => ({ ...frame }))
}

export function approvedThemeMotion(
  family: OriginalThemeId,
  node: Element,
  frames: Keyframe[],
): MotionResult | null {
  const stage =
    typeof node.closest === "function" ? node.closest(".tzv4-stage") : null

  if (
    !isApprovedTheme(
      family,
      stage?.getAttribute("data-original-version") ?? undefined,
    )
  ) {
    return null
  }

  const entering = frames[0]?.opacity === 0
  const index = Number(node.getAttribute("data-index") ?? 0)
  const side = index % 2 ? 1 : -1

  if (entering && node.matches(".q-text")) {
    // The question panel has one admission; nested text does not disappear
    // again on a delayed generic title animation.
    return {
      frames: [
        { opacity: 1, transform: "none" },
        { opacity: 1, transform: "none" },
      ],
    }
  }

  if (
    entering &&
    node.matches(
      ".q-frame, .photo-question-panel, .interlude-title, .leader-head, .spotlight-name",
    )
  ) {
    return {
      frames: approvedAdmissionFrames(family, "question", side),
      easing: "linear",
    }
  }

  if (entering && node.matches(".choice-slot, .photo-option, .team-row")) {
    return {
      frames: approvedAdmissionFrames(family, "answer", side),
      easing: "linear",
    }
  }

  if (!entering && node.matches(".choice-slot")) {
    // Keep answer numbers and artwork bright through selection and results.
    // The existing owner still animates entry, result fills and winner badges.
    return {
      frames: frames.map((frame) => ({
        ...frame,
        transform: "none",
        opacity: 1,
      })),
    }
  }

  if (node.matches(".countdown-floater")) {
    return {
      frames: [
        { opacity: 0, transform: "scale(.96)" },
        { opacity: 1, transform: "none" },
      ],
      easing: "cubic-bezier(.18,.8,.24,1)",
    }
  }

  return { frames }
}
