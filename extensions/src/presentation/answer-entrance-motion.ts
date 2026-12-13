import {
  ANSWER_ENTRANCE_LIBRARY,
  type SharedAnswerEntrancePreset,
} from "../core/answer-entrances"

export interface AnswerEntranceTrack {
  target: Element
  frames: Keyframe[]
  duration: number
  delay: number
}

const CARD_SELECTOR =
  '[data-v4-choice], [data-studio-element^="answer:"], .tdz-answer-card'
const BADGE_SELECTOR =
  '[data-studio-element^="answer-badge:"], .answer-index, .photo-choice-label, .tdz-answer-card__number'

/** Only outer semantic answer cards participate, even if a skin nests markers. */
export function sharedAnswerCards(root: Element): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(CARD_SELECTOR))

  return nodes.filter(
    (node) => !nodes.some((other) => other !== node && other.contains(node)),
  )
}

interface AnswerEntranceFrameOptions {
  width: number
  height: number
  badgeAnchor?: number
}

export function answerEntranceFrames(
  preset: SharedAnswerEntrancePreset,
  index: number,
  { width, height, badgeAnchor = 0.08 }: AnswerEntranceFrameOptions,
): Keyframe[] {
  const directions = [
    [-0.43, -0.44, -22, 35],
    [0.47, -0.12, 21, -30],
    [-0.45, 0.18, 17, 26],
    [0.37, 0.48, -23, -33],
    [0, -0.64, 13, 20],
  ] as const
  const [x, y, rotation, tilt] = directions[index % directions.length]
  const side = index % 2 === 0 ? -1 : 1
  const px = (v: number) => `${Math.round(v)}px`

  if (preset === "cascade-drop") {
    return [
      {
        offset: 0,
        opacity: 0,
        transform: `perspective(1200px) translate3d(${px(width * x)},${px(height * y)},160px) rotate(${rotation}deg) rotateY(${tilt}deg) scale(.83)`,
        easing: "cubic-bezier(.24,.62,.35,1)",
      },
      { offset: 0.08, opacity: 1 },
      {
        offset: 0.49,
        opacity: 1,
        transform: `perspective(1200px) translate3d(${px(width * side * 0.05)},${px(-height * 0.075)},35px) rotate(${rotation * 0.3}deg) rotateY(${tilt * 0.25}deg) scale(1.025)`,
        easing: "cubic-bezier(.45,.02,.88,.7)",
      },
      {
        offset: 0.72,
        opacity: 1,
        transform: `translateY(${px(height * 0.012)}) scale(1.035,.94)`,
        easing: "cubic-bezier(.15,.7,.25,1)",
      },
      {
        offset: 0.85,
        opacity: 1,
        transform: `translateY(${px(-height * 0.011)}) rotate(${-rotation * 0.035}deg) scale(.99,1.015)`,
      },
      {
        offset: 0.94,
        opacity: 1,
        transform: `translateY(${px(height * 0.002)}) scale(1.005,.99)`,
      },
      { offset: 1, opacity: 1, transform: "none" },
    ]
  }

  if (preset === "magnetic-flip") {
    const pivot = side === -1 ? "left center" : "right center"

    return [
      {
        offset: 0,
        opacity: 0,
        transformOrigin: pivot,
        transform: `perspective(950px) rotateY(${side * 94}deg) scale(.95)`,
        filter: "brightness(.8)",
      },
      { offset: 0.09, opacity: 1 },
      {
        offset: 0.31,
        transformOrigin: pivot,
        transform: `perspective(950px) rotateY(${side * 73}deg) scale(.97)`,
        filter: "brightness(1.12)",
        easing: "cubic-bezier(.55,.01,.2,1)",
      },
      {
        offset: 0.66,
        transformOrigin: pivot,
        transform: `perspective(950px) rotateY(${-side * 7}deg) scale(1.025)`,
        filter: "brightness(1.08)",
      },
      {
        offset: 0.83,
        transformOrigin: pivot,
        transform: `perspective(950px) rotateY(${side * 2}deg) scale(.997)`,
        filter: "brightness(1.02)",
      },
      {
        offset: 1,
        opacity: 1,
        transformOrigin: pivot,
        transform: "none",
        filter: "none",
      },
    ]
  }

  const anchor = Math.min(1, Math.max(0, badgeAnchor))
  // A clip opens around the existing number rather than resizing or recreating
  // any theme's background, outline or text. Negative margins retain shadows.
  const narrow = `inset(-32px ${(1 - anchor - 0.13) * 100}% -32px ${(anchor - 0.13) * 100}%)`
  const full = "inset(-32px -32px -32px -32px)"

  return [
    { offset: 0, opacity: 0, clipPath: narrow },
    { offset: 0.12, opacity: 1, clipPath: narrow },
    {
      offset: 0.2,
      opacity: 1,
      clipPath: narrow,
      easing: "cubic-bezier(.22,1,.36,1)",
    },
    { offset: 0.72, opacity: 1, clipPath: full },
    { offset: 1, opacity: 1, clipPath: full },
  ]
}

function preserveSurface(target: Element, frames: Keyframe[]): Keyframe[] {
  const style = getComputedStyle(target)
  const baseTransform = style.transform !== "none" ? style.transform : ""
  const baseFilter = style.filter !== "none" ? style.filter : ""
  const opacity = Number(style.opacity)

  return frames.map((frame) => ({
    ...frame,
    ...(typeof frame.opacity === "number" && Number.isFinite(opacity)
      ? { opacity: frame.opacity * opacity }
      : {}),
    ...(typeof frame.transform === "string" && baseTransform
      ? {
          transform: [
            frame.transform === "none" ? "" : frame.transform,
            baseTransform,
          ]
            .filter(Boolean)
            .join(" "),
        }
      : {}),
    ...(typeof frame.filter === "string" && baseFilter
      ? {
          filter: [baseFilter, frame.filter === "none" ? "" : frame.filter]
            .filter(Boolean)
            .join(" "),
        }
      : {}),
  }))
}

// A finite animation plan consumed by the existing WAAPI owners. No timers,
// theme-specific DOM replacements or independent scene lifecycle.
interface AnswerEntrancePlanOptions {
  stage: HTMLElement
  baseDelay?: number
}

export function planAnswerEntrance(
  preset: SharedAnswerEntrancePreset,
  cards: readonly HTMLElement[],
  { stage, baseDelay = 0 }: AnswerEntrancePlanOptions,
): AnswerEntranceTrack[] {
  const spec = ANSWER_ENTRANCE_LIBRARY[preset]

  return cards.flatMap((card, index) => {
    const delay = baseDelay + index * spec.staggerMs
    const badge = card.querySelector<HTMLElement>(BADGE_SELECTOR)
    const bounds = card.getBoundingClientRect()
    const badgeBounds = badge?.getBoundingClientRect()
    const anchor =
      badgeBounds && bounds.width
        ? (badgeBounds.left + badgeBounds.width / 2 - bounds.left) /
          bounds.width
        : 0.08
    const track = (
      target: Element,
      frames: Keyframe[],
      {
        duration,
        offset = 0,
      }: {
        duration: number
        offset: number | undefined
      },
    ): AnswerEntranceTrack => ({
      target,
      frames: preserveSurface(target, frames),
      duration,
      delay: delay + offset,
    })
    const tracks = [
      track(
        card,
        answerEntranceFrames(preset, index, {
          width: stage.clientWidth || 1920,
          height: stage.clientHeight || 1080,
          badgeAnchor: anchor,
        }),
        { duration: spec.durationMs, offset: undefined },
      ),
    ]

    if (preset === "snap-build") {
      if (badge) {
        tracks.push(
          track(
            badge,
            [
              {
                opacity: 0,
                transform: "translateY(20px) scale(.25) rotate(-18deg)",
              },
              {
                offset: 0.52,
                opacity: 1,
                transform: "scale(1.18) rotate(4deg)",
              },
              { offset: 0.77, opacity: 1, transform: "scale(.94)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: 530, offset: undefined },
          ),
        )
      }

      // Prefer the outer content group on Classic, otherwise the actual
      // existing title/image markers. Never animate the result labels.
      const figure = card.querySelector(".answer-figure")
      const marked = Array.from(
        card.querySelectorAll(
          ".answer-title, .photo-option-label, .answer-image, .tdz-answer-card__caption, .tdz-answer-card__photo",
        ),
      )
      let contents = marked

      if (figure) {
        contents = [figure]
      } else if (!marked.length) {
        contents = Array.from(card.querySelectorAll("p, img"))
      }

      for (const content of contents) {
        tracks.push(
          track(
            content,
            [
              { opacity: 0, transform: "translateX(-12px)" },
              { offset: 0.75, opacity: 1, transform: "translateX(3px)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: 480, offset: 390 },
          ),
        )
      }
    }

    return tracks
  })
}
