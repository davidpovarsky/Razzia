// oxlint-disable typescript/no-unnecessary-condition -- Preserve runtime guards for sparse legacy/authored snapshots at the extension boundary.
import { answerImageTreatmentStyle } from "./answer-image-treatment"
import type { AnswerVisual, StageAnimationSlot } from "../core/index"
import type { CSSProperties, ReactNode } from "react"
import { isValidAnswerVisual } from "./rich-answer-card"
import { StageFitText } from "../presentation/stage-fit-text"
export { readableTextColor } from "../presentation/show-themes/text-contrast"

export function prepareAnswerButton({
  visual,
  label,
  children,
  answerIndex,
  cardEntrance,
  badgeEntrance,
  style,
}: {
  visual?: AnswerVisual
  label: string
  children: ReactNode
  answerIndex: number
  cardEntrance?: StageAnimationSlot
  badgeEntrance?: StageAnimationSlot
  style?: CSSProperties
}) {
  const hasValidVisual = visual && isValidAnswerVisual(visual)
  const displayMode = hasValidVisual ? visual.display : "text"
  const showImage =
    hasValidVisual && (displayMode === "image" || displayMode === "both")
  const showText = !showImage || displayMode === "both"

  const accessibleLabel = showImage
    ? `${label}: ${typeof children === "string" ? children : ""} (${visual.alt})`
    : undefined

  const cardPreset = cardEntrance?.preset ?? "none"
  const cardDelayMs =
    cardEntrance?.timing === "sequential"
      ? answerIndex * (cardEntrance.staggerMs ?? 90)
      : 0
  const cardStyle: CSSProperties =
    cardPreset !== "none"
      ? {
          ...style,
          animationDuration: `${cardEntrance?.durationMs ?? 800}ms`,
          animationDelay: `${cardDelayMs}ms`,
          animationFillMode: "both",
        }
      : (style ?? {})

  const badgePreset = badgeEntrance?.preset ?? "none"
  const badgeDelayMs =
    badgeEntrance?.timing === "sequential"
      ? answerIndex * (badgeEntrance.staggerMs ?? 90)
      : 0
  const badgeStyle: CSSProperties | undefined =
    badgePreset !== "none"
      ? {
          animationDuration: `${badgeEntrance?.durationMs ?? 800}ms`,
          animationDelay: `${badgeDelayMs}ms`,
          animationFillMode: "both",
        }
      : undefined

  return {
    image: showImage ? visual : undefined,
    showText,
    accessibleLabel,
    cardPreset,
    cardStyle,
    badgePreset,
    badgeStyle,
  }
}

export function AnswerOptionText({
  text,
  className,
  testId,
  constrained = false,
}: {
  text: string
  className: string
  testId?: string
  constrained?: boolean
}) {
  return (
    <StageFitText
      as="p"
      className={className}
      text={text}
      testId={testId}
      sharedAnswer={constrained ? true : "flow"}
    />
  )
}

export function AnswerVisualContent({
  image,
  showText,
  large,
  children,
}: {
  image?: AnswerVisual
  showText: boolean
  large?: boolean
  children: ReactNode
}) {
  const labelClass = large
    ? "w-full max-w-full min-w-0 text-lg leading-tight font-semibold [overflow-wrap:anywhere] break-words sm:text-2xl md:text-3xl xl:text-4xl"
    : "w-full max-w-full min-w-0 text-base leading-tight [overflow-wrap:anywhere] break-words sm:text-lg md:text-2xl"

  return (
    <div className="col-span-3 row-start-2 flex min-w-0 flex-col items-start gap-1.5 wrap-break-word sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:gap-2">
      {image && (
        <div className="relative max-h-20 w-auto overflow-hidden rounded-lg bg-black/10 sm:max-h-28 md:max-h-32">
          <img
            src={image.url}
            style={answerImageTreatmentStyle(image.imageTreatment)}
            alt={image.alt}
            data-testid="answer-visual-image"
            className="max-h-20 w-auto rounded-lg object-contain sm:max-h-28 md:max-h-32"
            loading="lazy"
          />
        </div>
      )}

      {showText ? (
        typeof children === "string" ? (
          <AnswerOptionText text={children} className={labelClass} />
        ) : (
          <p className={labelClass}>{children}</p>
        )
      ) : (
        <span className="sr-only" data-testid="accessible-answer-text">
          {children}
        </span>
      )}
    </div>
  )
}

// The shared response timeline supplies percentage samples. Fill the card,
// not a separate track, and never lag a pause/seek with a CSS transition.
export function AnswerPercentageBar({
  percentage,
  correct,
  leader = false,
  lightInk = false,
  testId = "answer-horizontal-bar",
}: {
  percentage?: number
  correct?: boolean
  leader?: boolean
  lightInk?: boolean
  testId?: string
}) {
  if (percentage === undefined) {
    return null
  }

  return (
    <span
      className="pointer-events-none absolute inset-y-0 left-0"
      style={{
        width: `${Math.min(100, Math.max(0, percentage))}%`,
        backgroundColor: (() => {
          if (correct === true) {
            return lightInk ? "#14532d70" : "#4ade8073"
          }

          if (correct === false) {
            return lightInk ? "#7f1d1d70" : "#f8717173"
          }

          if (leader) {
            return lightInk ? "#70440059" : "#fbbf2459"
          }

          return lightInk ? "#21122f40" : "#ffffff40"
        })(),
      }}
      aria-hidden="true"
      data-testid={testId}
      data-studio-element="results"
    />
  )
}

export function AnswerPercentageLabel({
  percentage,
  count,
}: {
  percentage?: number
  count?: number
}) {
  return (
    <>
      {" "}
      {percentage !== undefined && (
        <div
          data-studio-element="results"
          className="flex flex-col items-end rounded-md bg-[#21122f] px-1.5 py-0.5 text-right leading-tight text-[#fff8ec]"
        >
          <span
            className="text-base font-extrabold whitespace-nowrap tabular-nums md:text-xl"
            dir="ltr"
          >
            {percentage}%
          </span>
          {count !== undefined && (
            <span className="text-xs font-medium text-current">{count}</span>
          )}
        </div>
      )}
    </>
  )
}
