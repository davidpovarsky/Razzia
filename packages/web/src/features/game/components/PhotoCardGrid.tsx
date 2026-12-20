// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import { useTranslation } from "react-i18next"
import NativeButton from "@razzia/web/components/Button"
import type {
  AnswerVisual,
  ResolvedCardStageAnimations,
  StageAnimationSlot,
} from "@razzia/extensions/core"
import { isValidAnswerVisual } from "@razzia/extensions/media"
import {
  AnswerOptionText,
  AnswerPercentageBar,
  readableTextColor,
} from "@razzia/extensions/media/answer-button"
import { answerImageTreatmentStyle } from "@razzia/extensions/media/answer-image-treatment"
import {
  CANONICAL_ANSWER_COLORS,
  computePollRanking,
  type PollOptionItem,
} from "@razzia/extensions/presentation/poll-ranking"
import { useStageFit } from "@razzia/extensions/presentation/stage-fit"
import { ANSWERS_LABELS } from "@razzia/web/features/game/utils/answer-style"
import clsx from "clsx"
import { Check, ImageOff, Trophy, Users, X } from "lucide-react"
import { type CSSProperties, useEffect, useState } from "react"

export interface PhotoCardGridProps {
  answers: string[]
  visuals?: AnswerVisual[]
  onSubmit?: (_key: number) => void
  readOnly?: boolean
  selectedKey?: number | null
  // Results / reveal mode props:
  isRevealed?: boolean
  responses?: Record<number, number> | number[]
  percentages?: Record<number, number>
  /** Authored quiz solutions; never inferred from audience vote totals. */
  solutions?: number[]
  winners?: number[]
  isTie?: boolean
  isSurvey?: boolean
  className?: string
  stageAnimations?: ResolvedCardStageAnimations
  animationEpochKey?: string
}

const buildSlotStyle = (
  slot: StageAnimationSlot | undefined,
  index: number,
  extra?: CSSProperties,
): CSSProperties => {
  if (!slot || slot.preset === "none") {
    return extra ?? {}
  }

  const delayMs =
    slot.timing === "sequential" ? index * (slot.staggerMs ?? 90) : 0

  return {
    ...extra,
    animationDuration: `${slot.durationMs ?? 800}ms`,
    animationDelay: `${delayMs}ms`,
    animationFillMode: "both",
  }
}

export const PhotoCardGrid = ({
  answers,
  visuals,
  onSubmit,
  readOnly = false,
  selectedKey = null,
  isRevealed = false,
  responses,
  percentages,
  solutions,
  winners: _winners = [],
  isTie: _isTie = false,
  isSurvey = true,
  className,
  stageAnimations,
  animationEpochKey = "static",
}: PhotoCardGridProps) => {
  const { t } = useTranslation()
  const voteLabel = (count: number) =>
    t("extensions:reveal.votes", {
      count,
      defaultValue: count === 1 ? "{{count}} vote" : "{{count}} votes",
    })

  const [imageErrors, setImageErrors] = useState<Record<number, boolean>>({})
  const {
    isUltraCompact,
    isCompact,
    isNarrowMobile,
    isPortrait,
    availableHeight,
  } = useStageFit()

  // Reset image errors when question or media changes
  /* oxlint-disable react/set-state-in-effect -- Synchronize external server/media/editor state without remounting this surface. */
  useEffect(() => {
    setImageErrors({})
  }, [answers, visuals])

  // Preload images into browser cache
  /* oxlint-enable react/set-state-in-effect */
  useEffect(() => {
    if (!visuals) {
      return
    }

    for (const v of visuals) {
      if (v?.url) {
        const img = new Image()
        img.src = v.url
      }
    }
  }, [visuals])
  const heroPhotoHeightPx = (() => {
    if (isUltraCompact) {
      return Math.min(80, Math.max(50, Math.floor(availableHeight * 0.14)))
    }

    if (isCompact || isPortrait || isNarrowMobile) {
      return Math.min(120, Math.max(70, Math.floor(availableHeight * 0.18)))
    }

    return 180
  })()
  const runnerPhotoHeightPx = (() => {
    if (isUltraCompact) {
      return Math.min(48, Math.max(36, Math.floor(availableHeight * 0.08)))
    }

    if (isCompact || isPortrait || isNarrowMobile) {
      return Math.min(68, Math.max(44, Math.floor(availableHeight * 0.1)))
    }

    return 96
  })()
  const votingPhotoHeightPx = (() => {
    if (isUltraCompact) {
      return Math.min(88, Math.max(56, Math.floor(availableHeight * 0.16)))
    }

    if (isNarrowMobile || isPortrait) {
      return Math.min(110, Math.max(64, Math.floor(availableHeight * 0.18)))
    }

    if (isCompact) {
      return Math.min(140, Math.max(80, Math.floor(availableHeight * 0.22)))
    }

    return 160
  })()
  const totalVotes = responses
    ? Object.values(responses).reduce((acc: number, c) => acc + (c || 0), 0)
    : 0
  const hasZeroVotes = totalVotes === 0
  const hasResults = responses !== undefined || percentages !== undefined
  const getCardColor = (index: number) =>
    CANONICAL_ANSWER_COLORS[index] ?? "#334155"

  // Layout classes for voting state (5 options: 3 on top row, 2 centered below; 2 columns on mobile too so zero-scroll holds on 390x844 and 320x568)
  const getCardColumnClass = (count: number, index: number) => {
    if (count === 5) {
      if (index === 0) {
        return "col-span-3 sm:col-span-2 sm:col-start-1"
      }

      if (index === 1) {
        return "col-span-3 sm:col-span-2 sm:col-start-3"
      }

      if (index === 2) {
        return "col-span-3 sm:col-span-2 sm:col-start-5"
      }

      if (index === 3) {
        return "col-span-3 sm:col-span-2 sm:col-start-2"
      }

      if (index === 4) {
        return "col-span-6 sm:col-span-2 sm:col-start-4"
      }
    }

    if (count === 4) {
      return "col-span-3 sm:col-span-3"
    }

    if (count === 3) {
      if (index === 2) {
        return "col-span-6 sm:col-span-2"
      }

      return "col-span-3 sm:col-span-2"
    }

    return "col-span-3 sm:col-span-3"
  }
  const activeCardSlot = isRevealed
    ? stageAnimations?.resultsRevealEntrance
    : stageAnimations?.answerEntrance
  const activeBadgeSlot = stageAnimations?.answerBadgeEntrance

  // Authoritative ranking when revealed with votes
  if (isRevealed && isSurvey && !hasZeroVotes) {
    const optionItems: PollOptionItem[] = answers.map((answer, index) => {
      const visual = visuals?.find((v) => v.answerIndex === index)
      const count = responses
        ? ((Array.isArray(responses) ? responses[index] : responses[index]) ??
          0)
        : 0
      const percentage = percentages ? (percentages[index] ?? 0) : 0

      return {
        answerIndex: index,
        label: answer,
        count,
        percentage,
        imageUrl: visual?.url,
        alt: visual?.alt,
      }
    })
    const ranking = computePollRanking(optionItems)
    const { winners: rankedWinners, runnersUp, isTie: rankingTie } = ranking

    return (
      <div
        className={clsx(
          "flex min-h-0 w-full flex-1 flex-col items-center justify-center px-1.5 py-0.5 sm:px-2",
          className,
        )}
        data-testid="photo-card-grid"
        data-stage-answer-group=""
        data-studio-element="answers"
        data-answers-count={answers.length}
        data-revealed="true"
      >
        {/* Top Dominant Hero Section */}
        <div
          data-testid="results-hero-section"
          className="mb-2 flex w-full max-w-5xl flex-wrap items-center justify-center gap-2 sm:mb-3 sm:gap-4"
        >
          {rankedWinners.map((winner, wIdx) => {
            const index = winner.answerIndex
            const visual = visuals?.find((v) => v.answerIndex === index)
            const hasValidVisual = visual && isValidAnswerVisual(visual)
            const displayMode = hasValidVisual ? visual.display : "text"
            const showImage =
              hasValidVisual &&
              (displayMode === "image" || displayMode === "both")
            const showText = !showImage || displayMode === "both"
            const label = ANSWERS_LABELS[index] ?? String(index + 1)
            const hasError = imageErrors[index]
            const cardBg = getCardColor(index)
            const cardInk = readableTextColor(undefined, cardBg)
            const cardPreset = activeCardSlot?.preset ?? "none"
            const badgePreset = activeBadgeSlot?.preset ?? "none"

            return (
              <div
                key={`${animationEpochKey}-winner-${index}`}
                data-testid={`photo-card-choice-${index}`}
                data-studio-element={`answer:${index}`}
                data-answer-index={index}
                data-winner="true"
                data-tada-entrance={
                  cardPreset !== "none" ? cardPreset : undefined
                }
                style={buildSlotStyle(activeCardSlot, wIdx, {
                  backgroundColor: cardBg,
                  color: cardInk,
                })}
                className={clsx(
                  "relative flex flex-col items-center justify-between overflow-hidden rounded-xl border-2 border-amber-300 p-2 text-center shadow-2xl ring-2 shadow-amber-500/30 ring-amber-400 transition-all duration-500 sm:rounded-2xl sm:p-3 sm:ring-4",
                  cardPreset !== "none" && `tada-entrance-${cardPreset}`,
                  rankedWinners.length === 1
                    ? "w-full max-w-xs sm:max-w-sm md:max-w-md"
                    : "w-[calc(50%-0.5rem)] max-w-xs sm:max-w-sm",
                )}
              >
                <AnswerPercentageBar
                  percentage={winner.percentage}
                  lightInk={cardInk === "#fff8ec" || cardInk === "#ffffff"}
                  leader
                  testId={`photo-card-bar-${index}`}
                />
                {/* Top bar inside Hero */}
                <div className="z-10 mb-1 flex w-full shrink-0 flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={clsx(
                      "flex size-6 shrink-0 items-center justify-center rounded-lg border border-white/25 bg-[#21122f] text-xs font-black text-white shadow-md sm:size-7 sm:text-sm",
                      badgePreset !== "none" && `tada-entrance-${badgePreset}`,
                    )}
                    style={buildSlotStyle(activeBadgeSlot, wIdx)}
                    data-tada-entrance={
                      badgePreset !== "none" ? badgePreset : undefined
                    }
                    data-testid={`photo-card-label-${index}`}
                    data-studio-element={`answer-badge:${index}`}
                  >
                    {label}
                  </span>

                  <span
                    data-testid="card-winner-badge"
                    className="flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black tracking-wider text-black uppercase shadow-lg sm:px-3 sm:text-xs"
                  >
                    <Trophy className="size-3.5 fill-black sm:size-4" />
                    <span>
                      {t(
                        rankingTie
                          ? "extensions:reveal.coLeader"
                          : "extensions:reveal.leader",
                        { defaultValue: rankingTie ? "Co-leader" : "Leader" },
                      )}
                    </span>
                  </span>

                  <div
                    className="flex items-center gap-1 rounded-full bg-[#21122f] px-2 py-0.5 font-mono text-[10px] font-bold text-white shadow-md sm:text-xs"
                    data-testid={`photo-card-overlay-${index}`}
                    data-studio-element="results"
                  >
                    <span>{winner.percentage}%</span>
                    <span className="text-white/80">
                      ({voteLabel(winner.count)})
                    </span>
                  </div>
                </div>

                {/* Photo frame inside Hero */}
                <div
                  className="relative flex min-h-0 w-full shrink items-center justify-center overflow-hidden rounded-lg border border-black/20 shadow-inner sm:rounded-xl"
                  data-testid={`photo-card-media-${index}`}
                  data-media-kind={showImage ? "image" : "text"}
                  style={{
                    backgroundColor: showImage ? cardBg : "transparent",
                    height: `${heroPhotoHeightPx}px`,
                    maxHeight: `${heroPhotoHeightPx}px`,
                  }}
                >
                  {(() => {
                    if (showImage && !hasError && winner.imageUrl) {
                      return (
                        <img
                          src={winner.imageUrl}
                          style={answerImageTreatmentStyle(
                            visual?.imageTreatment,
                          )}
                          alt={winner.alt || winner.label}
                          data-testid={`photo-card-image-${index}`}
                          loading="eager"
                          onError={() =>
                            setImageErrors((prev) => ({
                              ...prev,
                              [index]: true,
                            }))
                          }
                          className="h-full w-full rounded-lg object-contain p-1 transition-transform duration-300"
                        />
                      )
                    }

                    if (showImage) {
                      return (
                        <div
                          className="flex flex-col items-center justify-center gap-1 p-2 text-current"
                          data-testid={`photo-card-image-error-${index}`}
                          role="img"
                          aria-label={winner.alt || winner.label}
                        >
                          <ImageOff
                            className="size-6 sm:size-8"
                            aria-hidden="true"
                          />
                          {!showText && (
                            <span className="text-xs leading-tight font-semibold break-words">
                              {winner.alt || winner.label}
                            </span>
                          )}
                        </div>
                      )
                    }

                    return (
                      <AnswerOptionText
                        text={winner.label}
                        constrained
                        className="flex h-full w-full min-w-0 items-center px-1 text-center text-xs leading-tight font-bold sm:text-sm md:text-base"
                        testId={`photo-card-caption-${index}`}
                      />
                    )
                  })()}
                </div>

                {/* Image captions stay separate; text-only answers occupy the card body. */}
                {(() => {
                  if (!showImage) {
                    return null
                  }

                  return showText ? (
                    <div className="relative z-10 mt-1 flex w-full flex-col items-center justify-center px-1 sm:mt-1.5">
                      <AnswerOptionText
                        text={winner.label}
                        className="w-full min-w-0 px-1 text-center text-xs leading-tight font-bold sm:text-sm md:text-base"
                        testId={`photo-card-caption-${index}`}
                      />
                    </div>
                  ) : (
                    <span className="sr-only">{winner.label}</span>
                  )
                })()}
              </div>
            )
          })}
        </div>

        {/* Runners-up Section: Smaller cards sorted descending by votes */}
        {runnersUp.length > 0 && (
          <div
            data-testid="results-runners-up-section"
            className="grid w-full max-w-5xl grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2.5"
          >
            {runnersUp.map((runner, rIdx) => {
              const index = runner.answerIndex
              const visual = visuals?.find((v) => v.answerIndex === index)
              const hasValidVisual = visual && isValidAnswerVisual(visual)
              const displayMode = hasValidVisual ? visual.display : "text"
              const showImage =
                hasValidVisual &&
                (displayMode === "image" || displayMode === "both")
              const showText = !showImage || displayMode === "both"
              const label = ANSWERS_LABELS[index] ?? String(index + 1)
              const hasError = imageErrors[index]
              const cardBg = getCardColor(index)
              const cardInk = readableTextColor(undefined, cardBg)
              const orderIdx = rankedWinners.length + rIdx
              const cardPreset = activeCardSlot?.preset ?? "none"
              const badgePreset = activeBadgeSlot?.preset ?? "none"

              return (
                <div
                  key={`${animationEpochKey}-runner-${index}`}
                  data-testid={`photo-card-choice-${index}`}
                  data-studio-element={`answer:${index}`}
                  data-answer-index={index}
                  data-winner="false"
                  data-tada-entrance={
                    cardPreset !== "none" ? cardPreset : undefined
                  }
                  style={buildSlotStyle(activeCardSlot, orderIdx, {
                    backgroundColor: cardBg,
                    color: cardInk,
                  })}
                  className={clsx(
                    "relative flex flex-col items-center justify-between overflow-hidden rounded-lg border border-black/20 p-1.5 text-center opacity-95 shadow-lg transition-all duration-300 sm:rounded-xl sm:p-2",
                    cardPreset !== "none" && `tada-entrance-${cardPreset}`,
                  )}
                >
                  <AnswerPercentageBar
                    percentage={runner.percentage}
                    lightInk={cardInk === "#fff8ec" || cardInk === "#ffffff"}
                    testId={`photo-card-bar-${index}`}
                  />
                  {/* Top Bar */}
                  <div className="z-10 mb-0.5 flex w-full items-center justify-between gap-1">
                    <span
                      className={clsx(
                        "flex size-5 shrink-0 items-center justify-center rounded-md border border-white/20 bg-[#21122f] text-[10px] font-black text-white shadow-md sm:size-6 sm:text-xs",
                        badgePreset !== "none" &&
                          `tada-entrance-${badgePreset}`,
                      )}
                      style={buildSlotStyle(activeBadgeSlot, orderIdx)}
                      data-tada-entrance={
                        badgePreset !== "none" ? badgePreset : undefined
                      }
                      data-testid={`photo-card-label-${index}`}
                      data-studio-element={`answer-badge:${index}`}
                    >
                      {label}
                    </span>
                    <span
                      className="rounded-full bg-[#21122f] px-1.5 py-0.5 text-[10px] font-bold text-white"
                      data-testid={`photo-card-overlay-${index}`}
                      data-studio-element="results"
                    >
                      {runner.percentage}% ({voteLabel(runner.count)})
                    </span>
                  </div>

                  {/* Photo Frame */}
                  <div
                    className="relative flex min-h-0 w-full shrink items-center justify-center overflow-hidden rounded-md border border-black/15 shadow-inner sm:rounded-lg"
                    data-testid={`photo-card-media-${index}`}
                    data-media-kind={showImage ? "image" : "text"}
                    style={{
                      backgroundColor: showImage ? cardBg : "transparent",
                      height: `${runnerPhotoHeightPx}px`,
                      maxHeight: `${runnerPhotoHeightPx}px`,
                    }}
                  >
                    {(() => {
                      if (showImage && !hasError && runner.imageUrl) {
                        return (
                          <img
                            src={runner.imageUrl}
                            style={answerImageTreatmentStyle(
                              visual?.imageTreatment,
                            )}
                            alt={runner.alt || runner.label}
                            data-testid={`photo-card-image-${index}`}
                            loading="eager"
                            onError={() =>
                              setImageErrors((prev) => ({
                                ...prev,
                                [index]: true,
                              }))
                            }
                            className="h-full w-full rounded-md object-contain p-0.5 transition-transform duration-300"
                          />
                        )
                      }

                      if (showImage) {
                        return (
                          <div
                            className="flex flex-col items-center justify-center gap-0.5 p-1 text-current"
                            data-testid={`photo-card-image-error-${index}`}
                            role="img"
                            aria-label={runner.alt || runner.label}
                          >
                            <ImageOff
                              className="size-4 sm:size-5"
                              aria-hidden="true"
                            />
                            {!showText && (
                              <span className="text-[10px] leading-tight font-semibold break-words">
                                {runner.alt || runner.label}
                              </span>
                            )}
                          </div>
                        )
                      }

                      return (
                        <AnswerOptionText
                          text={runner.label}
                          constrained
                          className="flex h-full w-full min-w-0 items-center px-1 text-center text-xs leading-tight font-bold sm:text-sm md:text-base"
                          testId={`photo-card-caption-${index}`}
                        />
                      )
                    })()}
                  </div>

                  {/* Caption */}
                  {(() => {
                    if (!showImage) {
                      return null
                    }

                    return showText ? (
                      <div className="relative z-10 mt-1 flex w-full flex-col items-center justify-center px-0.5">
                        <AnswerOptionText
                          text={runner.label}
                          className="w-full min-w-0 px-1 text-center text-xs leading-tight font-bold sm:text-sm md:text-base"
                          testId={`photo-card-caption-${index}`}
                        />
                      </div>
                    ) : (
                      <span className="sr-only">{runner.label}</span>
                    )
                  })()}
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // Voting stage or Zero Votes state

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center">
      {isRevealed && hasZeroVotes && (
        <div
          data-testid="zero-votes-notice"
          className="mb-1.5 flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-black/40 px-3 py-0.5 text-xs font-semibold text-white/70 backdrop-blur-md sm:text-sm"
        >
          <Users className="size-3.5 text-white/50" />
          <span>
            {t("extensions:tadazzShow.v4.noVotes", {
              defaultValue: "No votes yet",
            })}
          </span>
        </div>
      )}
      {/* Shrink rows to the actual answer region after the question and HUD.
          Captions and badges keep their size; photos absorb the height change. */}
      <div
        className={clsx(
          "mx-auto grid min-h-0 w-full max-w-6xl flex-1 auto-rows-fr grid-cols-6 content-center items-stretch gap-1.5 px-1.5 py-0.5 sm:gap-2.5 sm:px-2 md:gap-3.5",
          className,
        )}
        data-testid="photo-card-grid"
        data-stage-answer-group=""
        data-studio-element="answers"
        data-answers-count={answers.length}
      >
        {answers.map((answer, index) => {
          const visual = visuals?.find((v) => v.answerIndex === index)
          const hasValidVisual = visual && isValidAnswerVisual(visual)
          const displayMode = hasValidVisual ? visual.display : "text"
          const showImage =
            hasValidVisual &&
            (displayMode === "image" || displayMode === "both")
          const showText = !showImage || displayMode === "both"
          const isSelected = selectedKey === index
          const count = responses
            ? ((Array.isArray(responses)
                ? responses[index]
                : responses[index]) ?? 0)
            : undefined
          const pct = percentages ? (percentages[index] ?? 0) : undefined
          const label = ANSWERS_LABELS[index] ?? String(index + 1)
          const hasError = imageErrors[index]
          const colClass = getCardColumnClass(answers.length, index)
          const correct =
            isRevealed && !isSurvey ? solutions?.includes(index) : undefined
          const CorrectIcon = correct ? Check : X
          const cardBg = (() => {
            if (correct === undefined) {
              return getCardColor(index)
            }

            return correct ? "#059669" : "#b91c1c"
          })()
          const cardInk = readableTextColor(undefined, cardBg)
          const cardPreset = activeCardSlot?.preset ?? "none"
          const badgePreset = activeBadgeSlot?.preset ?? "none"

          return (
            <div
              key={`${animationEpochKey}-vote-${index}`}
              className={clsx("flex min-h-0 flex-col", colClass)}
            >
              <NativeButton
                size="sm"
                classNameContent="contents"
                type="button"
                disabled={readOnly}
                onClick={() => !readOnly && onSubmit?.(index)}
                aria-label={`${label}: ${answer}${visual?.alt ? ` (${visual.alt})` : ""}`}
                data-testid={`photo-card-choice-${index}`}
                data-studio-element={`answer:${index}`}
                data-answer-index={index}
                data-winner="false"
                data-correct={correct}
                data-tada-entrance={
                  cardPreset !== "none" ? cardPreset : undefined
                }
                style={buildSlotStyle(activeCardSlot, index, {
                  backgroundColor: cardBg,
                  color: cardInk,
                  // A rewind must remove verdict color immediately, even while paused.
                  ...(!isSurvey && solutions !== undefined
                    ? { transitionProperty: "transform, box-shadow" }
                    : {}),
                })}
                className={clsx(
                  "group relative flex h-full min-h-0 flex-col items-center justify-between overflow-hidden rounded-xl border border-black/20 text-center shadow-lg transition-all duration-300 ease-out sm:rounded-2xl",
                  isUltraCompact ? "p-1" : "p-1.5 sm:p-2.5",
                  cardPreset !== "none" && `tada-entrance-${cardPreset}`,
                  !readOnly &&
                    "cursor-pointer hover:scale-[1.01] focus-visible:ring-4 focus-visible:ring-white active:scale-[0.98]",
                  readOnly && "cursor-default disabled:opacity-100",
                  isSelected && "scale-[1.01] shadow-2xl ring-4 ring-white",
                )}
              >
                {hasResults && (
                  <AnswerPercentageBar
                    percentage={pct}
                    correct={correct}
                    lightInk={cardInk === "#fff8ec" || cardInk === "#ffffff"}
                    testId={`photo-card-bar-${index}`}
                  />
                )}
                {/* Top bar inside Card */}
                <div className="z-10 mb-1 flex w-full shrink-0 items-center justify-between gap-1">
                  <span
                    className={clsx(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border border-white/20 bg-[#21122f] text-xs font-black text-white shadow-md sm:size-6 sm:rounded-lg sm:text-sm md:size-7 md:text-base",
                      badgePreset !== "none" && `tada-entrance-${badgePreset}`,
                    )}
                    style={buildSlotStyle(activeBadgeSlot, index)}
                    data-tada-entrance={
                      badgePreset !== "none" ? badgePreset : undefined
                    }
                    data-testid={`photo-card-label-${index}`}
                    data-studio-element={`answer-badge:${index}`}
                  >
                    {label}
                  </span>

                  {/* Keep the distribution legible without covering authored media. */}
                  {hasResults && pct !== undefined && (
                    <div
                      className="flex min-w-0 flex-wrap items-baseline justify-center gap-x-1 rounded-md bg-[#21122f] px-1 text-[#fff8ec]"
                      data-testid={`photo-card-overlay-${index}`}
                      data-studio-element="results"
                    >
                      <span
                        className="text-xs font-black whitespace-nowrap tabular-nums sm:text-sm"
                        dir="ltr"
                      >
                        {pct}%
                      </span>
                      {count !== undefined && (
                        <span className="text-[10px] font-semibold text-white/80">
                          ({voteLabel(count)})
                        </span>
                      )}
                    </div>
                  )}
                  {correct !== undefined && (
                    <span
                      data-testid={`photo-card-verdict-${index}`}
                      title={
                        correct
                          ? t("extensions:tadazzShow.correctAnswer")
                          : undefined
                      }
                      className="flex size-5 items-center justify-center rounded-full bg-white text-black shadow-md sm:size-6"
                    >
                      <CorrectIcon className="size-3.5 stroke-[3] sm:size-4" />
                    </span>
                  )}
                  {isSelected && !isRevealed && (
                    <span className="flex size-5 items-center justify-center rounded-full bg-white text-black shadow-md sm:size-6">
                      <Check className="size-3.5 stroke-[3] sm:size-4" />
                    </span>
                  )}
                </div>

                {/* Photo Frame */}
                <div
                  className="relative flex min-h-0 w-full shrink items-center justify-center overflow-hidden rounded-lg border border-black/15 shadow-inner sm:rounded-xl"
                  data-testid={`photo-card-media-${index}`}
                  data-media-kind={showImage ? "image" : "text"}
                  style={{
                    backgroundColor:
                      showImage || !hasResults ? cardBg : "transparent",
                    height: `${votingPhotoHeightPx}px`,
                    maxHeight: `${votingPhotoHeightPx}px`,
                  }}
                >
                  {(() => {
                    if (showImage && !hasError && visual?.url) {
                      return (
                        <img
                          src={visual.url}
                          style={answerImageTreatmentStyle(
                            visual.imageTreatment,
                          )}
                          alt={visual.alt || answer}
                          data-testid={`photo-card-image-${index}`}
                          loading="eager"
                          onError={() =>
                            setImageErrors((prev) => ({
                              ...prev,
                              [index]: true,
                            }))
                          }
                          className="h-full w-full rounded-lg object-contain p-0.5 transition-transform duration-300 group-hover:scale-105 sm:p-1"
                        />
                      )
                    }

                    if (showImage) {
                      return (
                        <div
                          className="flex flex-col items-center justify-center gap-1 p-1.5 text-current"
                          data-testid={`photo-card-image-error-${index}`}
                          role="img"
                          aria-label={visual?.alt || answer}
                        >
                          <ImageOff
                            className="size-5 sm:size-7"
                            aria-hidden="true"
                          />
                          {!showText && (
                            <span className="text-[10px] leading-tight font-semibold break-words sm:text-xs">
                              {visual?.alt || answer}
                            </span>
                          )}
                        </div>
                      )
                    }

                    return (
                      <AnswerOptionText
                        text={answer}
                        constrained
                        className="flex h-full w-full min-w-0 items-center px-1 text-center text-xs leading-tight font-bold sm:text-sm md:text-base"
                        testId={`photo-card-caption-${index}`}
                      />
                    )
                  })()}
                </div>

                {/* Caption / Label Text */}
                {(() => {
                  if (!showImage) {
                    return null
                  }

                  return showText ? (
                    <div className="relative z-10 mt-1 flex w-full shrink-0 flex-col items-center justify-center px-0.5 sm:mt-1.5">
                      <AnswerOptionText
                        text={answer}
                        className="w-full min-w-0 px-1 text-center text-xs leading-tight font-bold sm:text-sm md:text-base"
                        testId={`photo-card-caption-${index}`}
                      />
                    </div>
                  ) : (
                    <span className="sr-only">{answer}</span>
                  )
                })()}
              </NativeButton>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default PhotoCardGrid
