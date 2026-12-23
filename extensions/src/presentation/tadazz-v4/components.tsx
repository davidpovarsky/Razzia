import {
  isAroundTheWorldTheme,
  sentenceCase,
} from "../../core/show-themes/around-the-world"
import { AroundTheWorldSeal } from "../celebrations/AroundTheWorldMotion"
import { hasPerfectPairPodium, PerfectPairPodium } from "../perfect-pair-instructions/PerfectPairMotion"
import { isPerfectPairTheme } from "../../core/show-themes/perfect-pair-theme"
import {
  isThroughTheYearsTheme,
  THROUGH_THE_YEARS_REGISTER_ART,
  throughTheYearsAnswerPhoto,
} from "../../core/show-themes/through-the-years"
import { BirthdayMotionLayer } from "../celebrations/BirthdayMotion"
import { BackgroundTreatmentLayers } from "../background/BackgroundTreatmentLayers"
import { QuestBlocks } from "./CatalogueStageArt"
import { useAnswerImageLayout } from "../answer-image-layout"
import { StageFitText } from "../stage-fit-text"
import {
  supportsNativeStagePortrait,
  useNativeStageCapability,
  useNativeStageLayout,
} from "./native-stage-layout"
import { Big12StarListArt } from "../celebrations/Big12StarListArt"
import { Big12ChoiceMark } from "../celebrations/Big12ChoiceMark"
import { BIG12_DESIGN_ID, big12Art } from "../../core/big12-scene"
import { answerImageTreatmentStyle } from "../../media/answer-image-treatment"
import { PlatformButton } from "../platform-controls"
import { FullShowSceneView, isFullShowScene } from "./FullShowScenes"
import { useState, type CSSProperties } from "react"
import { CountdownValue } from "./countdown-value"
import { AnswerResultBadge } from "./AnswerResultBadge"
import { ResultCardFill } from "./ResultCardFill"
import { presentationNote } from "./presentation-note"
import { stageQuestionIdentity } from "./stage-question-identity"
import {
  themeAdapterAsset,
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import { themeSlotAsset } from "../../core/show-themes/resolve"
import { themeSlotForStageScene } from "../show-themes/scene"
import {
  TADAZZ_V4_ASSET_BASE,
  TADAZZ_V4_LABELS,
  TADAZZ_V4_SHOW_SCENES,
  percentagesFor,
  topIndicesFor,
  type TadazzV4Answer,
  type TadazzV4Data,
  type TadazzV4Labels,
  type TadazzV4Scene,
} from "./types"
function asset(base: string, name: string) {
  return `${base || TADAZZ_V4_ASSET_BASE}${name}`
}
const id2 = (n: number) => String(Math.max(0, n)).padStart(2, "0")

/** Perfect Pair and Birthday Spotlight share occasion-gameplay.css. */
const isFramedOccasion = (
  definition: Parameters<typeof isPerfectPairTheme>[0],
) =>
  isPerfectPairTheme(definition) || definition?.id === "birthday-spotlight"

const isOccasion = (
  definition: Parameters<typeof isPerfectPairTheme>[0],
) =>
  isFramedOccasion(definition) ||
  isThroughTheYearsTheme(definition) ||
  definition?.id === "the-big-12"

export function labelsFor(data: TadazzV4Data): TadazzV4Labels {
  return {
    ...TADAZZ_V4_LABELS,
    ...(data.labels ?? {}),
  }
}

function resultLabelFor(data: TadazzV4Data): string {
  const labels = labelsFor(data)

  return data.mode === "quiz" ? labels.correctAnswer : labels.audienceResults
}

export function StageIdentityV4({
  data,
  scene,
}: {
  data: TadazzV4Data
  scene: TadazzV4Scene
}) {
  const theme = useOptionalShowTheme()
  const tx = labelsFor(data)

  if (scene === "z-wipe" || scene === "interlude") {
    return null
  }

  // Standings of the occasion games carry the round in their heading; the last
  // question's chip lay across it.
  if (scene === "leaderboard" && isOccasion(theme?.definition)) {
    return null
  }

  const identity = stageQuestionIdentity(data, scene)
  const world = isAroundTheWorldTheme(theme?.definition)
  // The approved framed designs read "Round 1 · Question 4", not "ROUND 01".
  const plain =
    world ||
    isPerfectPairTheme(theme?.definition) ||
    isThroughTheYearsTheme(theme?.definition)
  const questionNumber = (value: number) => (plain ? value : id2(value))
  const hideRound = world && identity?.number !== null

  return identity ? (
    <div className="stage-round-pill">
      {identity.round !== null && !hideRound && (
        <>
          {plain ? sentenceCase(tx.storyRound) : tx.storyRound}{" "}
          {questionNumber(identity.round)}
        </>
      )}
      {identity.number !== null && (
        <>
          {identity.round !== null && !hideRound && " · "}
          {plain ? sentenceCase(tx.questionLabel) : tx.questionLabel}{" "}
          <bdi dir="ltr">
            {questionNumber(identity.number)}
            {identity.totalQuestions ? ` / ${identity.totalQuestions}` : ""}
          </bdi>
        </>
      )}
    </div>
  ) : null
}

export function QuestionFrameV4({
  data,
  results = false,
}: {
  data: TadazzV4Data
  results?: boolean
}) {
  const tx = labelsFor(data)
  const { portrait } = useNativeStageLayout()
  const question = data.question ?? ""
  const note = presentationNote(data.note)
  const hasResultNote = results && Boolean(note)
  const eyebrow =
    data.eyebrow &&
    data.eyebrow !== tx.nextQuestion &&
    data.eyebrow !== TADAZZ_V4_LABELS.nextQuestion
      ? data.eyebrow
      : undefined
  const size = (() => {
    if (hasResultNote) {
      return 42
    }

    if (question.length > 65) {
      return 49
    }

    if (question.length > 48) {
      return 56
    }

    return undefined
  })()

  return (
    <div
      className="q-frame"
      data-has-result-note={hasResultNote ? "true" : undefined}
      data-v4="question-frame"
      data-testid="tadazz-question-panel"
      data-studio-element="title"
      tabIndex={portrait ? 0 : undefined}
    >
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      {portrait ? (
        <span className="q-text native-question-text" dir="auto">
          {question}
        </span>
      ) : (
        <StageFitText
          className="q-text"
          text={question}
          tabIndex={hasResultNote ? 0 : undefined}
          style={size ? { fontSize: size } : undefined}
        />
      )}
      {note && results && (
        <div
          className="q-note"
          data-testid="tadazz-question-note"
          dir="auto"
          tabIndex={0}
        >
          {note}
        </div>
      )}
    </div>
  )
}

export interface AnswerSlotProps {
  answer: TadazzV4Answer
  index: number
  result?: boolean
  percentage?: number
  favourite?: boolean
  correct?: boolean
  incorrect?: boolean
  tie?: boolean
  selected?: boolean
  interactive?: boolean
  multiSelect?: boolean
  onSelect?: (index: number) => void
  showPercentages?: boolean
  recap?: boolean
  assetBase?: string
  textOnly?: boolean
  onImageError?: (url: string) => void
  labels?: Partial<TadazzV4Labels>
}

export function AnswerSlotV4({
  answer,
  index,
  result,
  percentage = 0,
  favourite,
  correct,
  incorrect,
  tie,
  selected,
  interactive,
  multiSelect,
  onSelect,
  showPercentages = true,
  recap = false,
  textOnly = false,
  onImageError,
  labels = {},
}: AnswerSlotProps) {
  const tx = {
    ...TADAZZ_V4_LABELS,
    ...labels,
  }
  const { portrait } = useNativeStageLayout()
  const throughYears = isThroughTheYearsTheme(
    useOptionalShowTheme()?.definition,
  )
  const world = isAroundTheWorldTheme(useOptionalShowTheme()?.definition)
  const perfectPair = isPerfectPairTheme(useOptionalShowTheme()?.definition)
  const birthday =
    useOptionalShowTheme()?.definition.id === "birthday-spotlight"
  const big12 = useOptionalShowTheme()?.definition.id === BIG12_DESIGN_ID && !recap
  const displayTitle =
    answer.title ||
    answer.alt ||
    (
      answer as {
        label?: string
      }
    ).label ||
    `${tx.choiceLabel} ${index + 1}`
  const imageUrl = throughYears
    ? throughTheYearsAnswerPhoto(answer.imageUrl ?? undefined)
    : answer.imageUrl
  const [failedImage, setFailedImage] = useState<string | null>(null)
  const hasImage =
    !textOnly && Boolean(imageUrl && failedImage !== imageUrl)
  const slotClasses = [
    "choice-slot",
    "tz-card",
    !hasImage && "is-text-answer",
    !result && "is-vote-open",
    favourite && "is-favourite",
    correct && "is-correct",
    incorrect && "is-incorrect",
    selected && "is-selected",
    interactive && "is-selectable",
  ]
    .filter(Boolean)
    .join(" ")
  const tagText = (() => {
    if (correct) {
      return tx.correctAnswer
    }

    if (tie) {
      return tx.jointAudienceFavourite
    }

    return tx.audienceFavourite
  })()
  const roundedPct = Math.round(percentage)
  const isResultActive = Boolean(result && showPercentages)
  const pctText = isResultActive ? `${roundedPct}%` : ""

  return (
    <PlatformButton
      type="button"
      size="sm"
      classNameContent="contents"
      disabled={!interactive}
      className={`border-0 bg-transparent p-0 disabled:opacity-100 ${slotClasses}`}
      data-v4-choice={index}
      data-studio-element={recap ? "results" : `answer:${index}`}
      data-index={index}
      data-testid={`tadazz-card-${index}`}
      data-multi={multiSelect ? "true" : undefined}
      data-answer-layout={hasImage ? "image" : "text"}
      data-result-aria-label={(big12 || throughYears || world) && result && (showPercentages || correct)
        ? [index + 1, displayTitle, showPercentages ? pctText : undefined, correct ? tx.correctAnswer : undefined].filter(Boolean).join(", ")
        : undefined}
      data-result={result ? "true" : "false"}
      data-result-visible={isResultActive ? "true" : "false"}
      aria-pressed={interactive ? Boolean(selected) : undefined}
      aria-label={interactive ? `${index + 1} ${displayTitle}` : undefined}
      onClick={interactive ? () => onSelect?.(index) : undefined}
    >
      <article className="answer-card">
        <figure className="answer-figure">
          {hasImage && (
            <div className="tz-photo-frame">
              <img
                className="answer-image"
                src={imageUrl ?? undefined}
                style={answerImageTreatmentStyle(answer.imageTreatment)}
                alt={answer.alt ?? displayTitle}
                loading="eager"
                decoding="async"
                onError={() => {
                  setFailedImage(imageUrl ?? null)

                  if (answer.imageUrl) {
                    onImageError?.(answer.imageUrl)
                  }
                }}
              />
            </div>
          )}
          {(!hasImage || answer.display !== "image") && (
            <figcaption
              className="answer-title"
              data-has-caption="true"
              dir="auto"
            >
              <StageFitText
                className={
                  portrait ? "answer-text-fit native-answer-text" : "answer-text-fit"
                }
                text={displayTitle}
                sharedAnswer={portrait ? "flow" : true}
                minFontSize={12}
              />
            </figcaption>
          )}
        </figure>
        <div
          className="result-percentage tz-result-number"
          data-studio-element="results"
          data-target-percentage={roundedPct}
          style={{
            visibility: isResultActive ? "visible" : "hidden",
            opacity: isResultActive ? 1 : 0,
          }}
        >
          {pctText}
        </div>
        <ResultCardFill result={Boolean(result)} percentage={percentage} />
      </article>
      {!big12 && !throughYears && !world && <AnswerResultBadge label={tagText} visible={Boolean(favourite || correct)} /> }
      {world && correct && <AroundTheWorldSeal />}
      <div
        className="answer-index"
        data-studio-element={recap ? "results" : `answer-badge:${index}`}
      >
        {big12 ? <Big12ChoiceMark digit={index + 1} /> : perfectPair || throughYears || world || birthday ? index + 1 : id2(index + 1)}
      </div>
    </PlatformButton>
  )
}

export function FivePictureAnswersV4({
  data,
  results = false,
  recap = false,
}: {
  data: TadazzV4Data
  results?: boolean
  recap?: boolean
}) {
  const { portrait } = useNativeStageLayout()
  const throughYears = isThroughTheYearsTheme(useOptionalShowTheme()?.definition)
  const world = isAroundTheWorldTheme(useOptionalShowTheme()?.definition)
  const framedOccasion = isFramedOccasion(useOptionalShowTheme()?.definition)
  const rawAnswers = (recap ? data.winners : data.answers) ?? []
  const page = Math.max(0, data.page ?? 0)
  const pageSize = recap ? (data.recapPageSize ?? 5) : 5
  const answers = rawAnswers.slice(
    recap ? page * pageSize : 0,
    recap ? (page + 1) * pageSize : 5,
  )
  const { hasImages, hasImage, fail } = useAnswerImageLayout(answers)
  const isQuiz =
    results &&
    data.mode === "quiz" &&
    Array.isArray(data.solutions) &&
    data.solutions.length > 0
  const top = results ? topIndicesFor(data, answers.length) : []
  const percentages = percentagesFor(data, answers.length)
  const selectedSet = new Set<number>(
    (() => {
      if (Array.isArray(data.selectedIndices)) {
        return data.selectedIndices
      }

      if (typeof data.selectedIndex === "number" && data.selectedIndex >= 0) {
        return [data.selectedIndex]
      }

      return []
    })(),
  )
  const dynamicStyle: CSSProperties | undefined =
    answers.length === 5
      ? undefined
      : {
          gridTemplateColumns: `repeat(${Math.max(1, answers.length)}, minmax(0, 1fr))`,
          left:
            answers.length > 0
              ? `${77 + (5 - answers.length) * 175}px`
              : "77px",
          right:
            answers.length > 0
              ? `${77 + (5 - answers.length) * 175}px`
              : "77px",
        }
  const canSelect = Boolean(
    data.interactive && !results && !recap && answers.length > 0,
  )

  return (
    <div
      className={[
        "answers",
        !hasImages && "text-answers",
        recap && "recap-answers",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        (throughYears && answers.length === 4 && !recap) ||
          (framedOccasion && !recap) ||
          (world && !recap) ||
          portrait || !hasImages || (recap && answers.length === 5)
          ? undefined
          : dynamicStyle
      }
      data-answer-layout={hasImages ? "image" : "text"}
      data-count={answers.length}
      data-v4="answer-cards"
      data-stage-answer-group=""
      data-studio-element={recap ? "results" : "answers"}
      role={canSelect || portrait ? "group" : undefined}
      tabIndex={portrait ? 0 : undefined}
      aria-label={portrait ? data.question : undefined}
    >
      {answers.map((answer, i) => {
        const isTop = top.includes(i)

        return (
          <AnswerSlotV4
            key={i}
            answer={answer}
            index={recap ? page * pageSize + i : i}
            result={results}
            percentage={percentages[i]}
            favourite={isTop}
            correct={isQuiz && isTop}
            incorrect={isQuiz && !isTop}
            tie={!isQuiz && top.length > 1}
            selected={selectedSet.has(i)}
            interactive={canSelect}
            multiSelect={data.multiSelect}
            onSelect={data.onSelectOption}
            showPercentages={data.showPercentages !== false}
            labels={data.labels}
            recap={recap}
            textOnly={!hasImage(answer)}
            onImageError={fail}
          />
        )
      })}
    </div>
  )
}

export function VoteStatusV4({
  data,
  locked,
  chosen = false,
}: {
  data: TadazzV4Data
  locked?: boolean
  chosen?: boolean
}) {
  const tx = labelsFor(data)
  const text = (() => {
    if (chosen) {
      return tx.choiceSelected
    }

    if (locked) {
      return tx.votesLocked
    }

    return tx.votingOpen
  })()
  const left = data.remainingSeconds
  const time =
    !locked &&
    !chosen &&
    left !== null &&
    left !== undefined &&
    Number.isFinite(left)
      ? `${id2(Math.floor(left / 60))}:${id2(Math.max(0, Math.ceil(left) % 60))}`
      : null

  return (
    <div
      className={["vote-status", locked && "locked-status"]
        .filter(Boolean)
        .join(" ")}
      data-v4="vote-status"
      data-testid="tadazz-status"
    >
      <i className="vote-dot" aria-hidden="true" />
      <strong>{text}</strong>
      {time && (
        <span data-testid="tadazz-timer" data-studio-element="timer">
          • {time}
        </span>
      )}
    </div>
  )
}

export function CountdownFloaterV4({
  data,
  motionOwnsCountdownText = false,
}: {
  data: TadazzV4Data
  motionOwnsCountdownText?: boolean
}) {
  const tx = labelsFor(data)
  const big12 = useOptionalShowTheme()?.definition.id === BIG12_DESIGN_ID
  const total = Math.max(
    0,
    Math.ceil(data.remainingSeconds ?? data.seconds ?? 0),
  )
  const value = `${id2(Math.floor(total / 60))}:${id2(total % 60)}`

  return (
    <div
      className="countdown-floater"
      data-clock-format="mm:ss"
      data-v4="countdown-floater"
      data-studio-element="timer"
    >
      {big12 ? (
        <img className="big12-clock-art" src={big12Art.clock} alt="" draggable={false} />
      ) : (
        <div className="countdown-label">{tx.timeLeft}</div>
      )}
      <div className="countdown-ring">
        <svg viewBox="0 0 170 170" aria-hidden="true">
          <circle className="timer-track" cx="85" cy="85" r="73" />
          <circle className="timer-progress" cx="85" cy="85" r="73" />
        </svg>
      </div>
      <CountdownValue
        as="div"
        value={value}
        motionOwned={motionOwnsCountdownText}
      />
    </div>
  )
}

export function TopPickV4({ data }: { data: TadazzV4Data }) {
  const tx = labelsFor(data)
  const answers = data.answers ?? []
  const top =
    data.topIndex !== null && data.topIndex !== undefined
      ? [data.topIndex]
      : topIndicesFor(data, answers.length)
  const winner = top.length === 1 ? answers[top[0]] : null
  const emptyMessage =
    data.emptyMessage === data.subtitle ? undefined : data.emptyMessage
  const [failedImage, setFailedImage] = useState<string | null>(null)
  const hasImage = Boolean(winner?.imageUrl && winner.imageUrl !== failedImage)

  return (
    <>
      <div
        className="spotlight-top"
        data-studio-element="title"
        dir="auto"
        style={
          data.title
            ? {
                fontSize: data.title.length > 70 ? 32 : 42,
                letterSpacing: "normal",
                lineHeight: 1.2,
                paddingInline: 120,
              }
            : undefined
        }
      >
        {data.title || tx.mostChosenAnswer}
      </div>
      <div className="spotlight-plate" />
      {(() => {
        if (hasImage && winner?.imageUrl) {
          return (
            <img
              className="spotlight-portrait"
              src={winner.imageUrl}
              alt={
                winner.alt ??
                (winner.title ||
                  winner.alt ||
                  `${tx.choiceLabel} ${(top[0] ?? 0) + 1}`)
              }
              onError={() => setFailedImage(winner.imageUrl ?? null)}
            />
          )
        }

        return null
      })()}
      <div
        className={`spotlight-name ${hasImage ? "" : "spotlight-text-only"}`}
        data-testid="tadazz-top-pick-name"
        data-studio-element="results"
        dir="auto"
      >
        {winner
          ? winner.title
          : (emptyMessage ??
            (top.length > 1 ? tx.jointAudienceFavourite : tx.noVotes))}
      </div>
      {data.subtitle ? (
        <div
          data-studio-element="subtitle"
          dir="auto"
          style={{
            position: "absolute",
            left: 220,
            right: 220,
            bottom: 82,
            textAlign: "center",
            fontSize: 30,
            lineHeight: 1.25,
          }}
        >
          {data.subtitle}
        </div>
      ) : null}
    </>
  )
}

export function QuestionImageV4({
  data,
  results,
}: {
  data: TadazzV4Data
  results?: boolean
}) {
  const tx = labelsFor(data)
  const canSelect = Boolean(data.interactive)
  const definition = useOptionalShowTheme()?.definition
  const big12 = definition?.id === BIG12_DESIGN_ID
  const throughYears = isThroughTheYearsTheme(definition)
  const world = isAroundTheWorldTheme(definition)
  const { portrait } = useNativeStageLayout()
  // The same card as in every other question of the game, photo or no photo.
  const framedOccasion = !portrait && isFramedOccasion(definition)
  const options: TadazzV4Answer[] = data.answers?.length
    ? data.answers
    : (data.questionOptions ?? []).map((o) => ({
        title: typeof o === "string" ? o : o.title,
      }))
  const { hasImages, hasImage, fail } = useAnswerImageLayout(options)
  const rows = Math.max(
    1,
    hasImages ? Math.ceil(options.length / 2) : options.length,
  )
  const selected = new Set(
    data.selectedIndices ??
      (typeof data.selectedIndex === "number" && data.selectedIndex >= 0
        ? [data.selectedIndex]
        : []),
  )
  const result =
    results ??
    Boolean(
      data.counts?.length || data.percentages?.length || data.solutions?.length,
    )
  const winners = result ? topIndicesFor(data, options.length) : []
  const quiz = result && data.mode === "quiz" && Boolean(data.solutions?.length)
  const percentages = percentagesFor(data, options.length)
  const audienceLabel =
    winners.length > 1 ? tx.jointAudienceFavourite : tx.audienceFavourite
  const resultLabel = quiz ? tx.correctAnswer : audienceLabel

  return (
    <div
      className="photo-question"
      data-testid="tadazz-question-image-scene"
      data-photo-count={options.length}
      data-years-no-main-photo={throughYears && !data.questionImage ? "" : undefined}
      data-big12-no-main-photo={big12 && !data.questionImage ? "" : undefined}
    >
      <div
        className="photo-question-panel"
        data-testid="tadazz-question-panel"
        data-studio-element="title"
        data-v4="question-frame"
      >
        <StageFitText
          className="photo-question-head q-text"
          text={data.questionImageText ?? data.question ?? ""}
        />
      </div>
      {data.questionImage ? (
        <img
          className="photo-question-img"
          data-studio-element="media"
          src={data.questionImage}
          alt={data.photoAlt ?? ""}
        />
      ) : (
        !big12 && !throughYears && !world && <div className="photo-question-img answer-image-empty" />
      )}
      <div
        className="photo-options"
        data-result={result ? "true" : "false"}
        data-studio-element="answers"
        data-v4="answer-cards"
        data-stage-answer-group=""
        data-count={options.length}
        data-answer-layout={hasImages ? "image" : "text"}
        role={canSelect ? "group" : undefined}
        style={
          world || (throughYears && options.length === 4)
            ? undefined
            : { gridTemplateRows: `repeat(${rows}, minmax(0,1fr))` }
        }
      >
        {options.map((answer, i) => {
          const title =
            answer.title || answer.alt || `${tx.choiceLabel} ${i + 1}`
          const winner = winners.includes(i)
          if (throughYears || world || framedOccasion) {
            return (
              <AnswerSlotV4
                key={i}
                answer={answer}
                index={i}
                result={result}
                percentage={percentages[i]}
                favourite={winner}
                correct={quiz && winner}
                incorrect={quiz && !winner}
                tie={!quiz && winners.length > 1}
                selected={selected.has(i)}
                interactive={canSelect && !result}
                multiSelect={data.multiSelect}
                onSelect={data.onSelectOption}
                showPercentages={data.showPercentages !== false}
                labels={data.labels}
                textOnly={!hasImage(answer)}
                onImageError={fail}
              />
            )
          }
          const cls = [
            "photo-option",
            "tz-card",
            canSelect && "is-selectable",
            selected.has(i) && "is-selected",
            winner && "is-favourite",
            quiz && winner && "is-correct",
            quiz && !winner && "is-incorrect",
          ]
            .filter(Boolean)
            .join(" ")

          return (
            <PlatformButton
              type="button"
              size="sm"
              classNameContent="contents"
              disabled={!canSelect}
              key={i}
              className={`disabled:opacity-100 ${cls}`}
              data-v4-choice={i}
              data-studio-element={`answer:${i}`}
              data-index={i}
              data-testid={`tadazz-card-${i}`}
              data-result-aria-label={big12 && result && (data.showPercentages !== false || (quiz && winner))
                ? [i + 1, title, data.showPercentages !== false ? Math.round(percentages[i]) + "%" : undefined, quiz && winner ? tx.correctAnswer : undefined].filter(Boolean).join(", ")
                : undefined}
              aria-pressed={canSelect ? selected.has(i) : undefined}
              aria-label={`${i + 1} ${title}`}
              onClick={canSelect ? () => data.onSelectOption?.(i) : undefined}
            >
              <span
                className="photo-choice-label"
                data-studio-element={`answer-badge:${i}`}
              >
                {big12 ? <Big12ChoiceMark digit={i + 1} /> : i + 1}
              </span>
              {hasImage(answer) && answer.imageUrl && (
                <img
                  className="photo-answer-image answer-image"
                  src={answer.imageUrl ?? undefined}
                  style={answerImageTreatmentStyle(answer.imageTreatment)}
                  alt={answer.alt ?? title}
                  onError={() => fail(answer.imageUrl)}
                />
              )}
              {!(
                hasImage(answer) &&
                answer.display === "image" &&
                answer.imageUrl
              ) && (
                <StageFitText
                  as="span"
                  className="photo-option-label"
                  text={title}
                  sharedAnswer
                  minFontSize={12}
                />
              )}
              <span
                className="photo-choice-result"
                aria-hidden={!result || data.showPercentages === false}
                data-target-percentage={Math.round(percentages[i])}
                dir="ltr"
                data-studio-element="results"
                style={{
                  visibility:
                    result && data.showPercentages !== false ? "visible" : "hidden",
                }}
              >
                {Math.round(percentages[i])}%
              </span>
              <ResultCardFill result={result} percentage={percentages[i]} />
              {!big12 && !throughYears && <AnswerResultBadge label={resultLabel} visible={winner} />}
            </PlatformButton>
          )
        })}
      </div>
    </div>
  )
}

export function LeaderboardV4({ data }: { data: TadazzV4Data }) {
  const tx = labelsFor(data)
  const layout = useNativeStageLayout()
  const definition = useOptionalShowTheme()?.definition
  const themeId = definition?.id
  const perfectPair = isPerfectPairTheme(definition)
  const big12 = themeId === "the-big-12"
  const birthday = themeId === "birthday-spotlight"
  const throughYears = isThroughTheYearsTheme(definition)
  const world = isAroundTheWorldTheme(definition)
  const allTeams = data.teams ?? []
  if (perfectPair && !layout.portrait && data.revealFromRank === 3 && hasPerfectPairPodium(allTeams)) {
    return (
      <PerfectPairPodium
        teams={allTeams}
        paused={data.scenePaused}
        title={data.title || tx.leaderboard}
        points={tx.points}
      />
    )
  }

  const birthdayPodium =
    birthday &&
    data.revealFromRank === 3 &&
    allTeams.some((team) => team.score > 0)

  const topThree = allTeams.slice(0, 3)
  const big12Podium =
    big12 && data.revealFromRank === 3 && topThree.length === 3 &&
    topThree.every((team) => team.score > 0) &&
    new Set(topThree.map((team) => team.score)).size === topThree.length &&
    allTeams[3]?.score !== topThree[2].score
  // The catalogue title is "The Family Scoreboard · Round 1"; the approved
  // design sets the round on its own line. Any other title stays whole.
  const scoreboardTitle =
    (perfectPair || throughYears) &&
    !layout.portrait &&
    data.revealFromRank === 5
      ? /^(.+) · (Round \d+)$/u.exec(data.title ?? "")
      : null
  const page = Math.max(0, data.page ?? 0)
  const pageSize = throughYears || world ? 5 : 4
  const visibleTeams = birthdayPodium || big12Podium
    ? allTeams.slice(0, 3)
    : (big12 || perfectPair) && data.revealFromRank
      ? allTeams.slice(0, data.revealFromRank)
      : !data.revealFromRank && allTeams.length > pageSize
      ? allTeams.slice(page * pageSize, (page + 1) * pageSize)
      : allTeams
  const rankOffset = !data.revealFromRank && allTeams.length > pageSize ? page * pageSize : 0

  return (
    <div
      data-testid="tadazz-leaderboard-screen"
      data-studio-element="leaderboard"
      className={
        birthdayPodium ? "is-visible tdz-birthday-podium" : "is-visible"
      }
      style={{ position: "absolute", inset: 0 }}
      data-birthday-podium={birthdayPodium ? "" : undefined}
      data-birthday-standings={birthday ? "" : undefined}
      data-total-entries={allTeams.length}
      data-reveal-from-rank={data.revealFromRank}
      data-big12-podium={big12Podium ? "" : undefined}
      data-perfect-pair-scoreboard={perfectPair && data.revealFromRank === 5 ? "" : undefined}
      data-years-leaderboard={throughYears ? "" : undefined}
      data-world-leaderboard={world ? "" : undefined}
    >
      <Big12StarListArt data={data} />
      {throughYears && !layout.portrait && (
        <img
          className="through-years-leader-hero"
          src={THROUGH_THE_YEARS_REGISTER_ART}
          alt=""
          fetchPriority="high"
        />
      )}
      {birthdayPodium && (
        <BirthdayMotionLayer clip="podium" paused={data.scenePaused} />
      )}
      <header className="leader-head">
        <h2 data-studio-element="title">
          {scoreboardTitle?.[1] ||
            data.title ||
            (data.teamMode === false ? tx.leaderboard : tx.teamLeaderboard)}
        </h2>
        {scoreboardTitle && (
          <p className="pp-scoreboard-round">
            {perfectPair && "After "}
            {scoreboardTitle[2]}
          </p>
        )}
      </header>
      <div className="leader-board">
        {visibleTeams.map((team, i) => {
          const rank = rankOffset + i + 1
          const place =
            big12 || birthday || perfectPair || throughYears || world
              ? allTeams.findIndex(
                  (candidate) => candidate.score === team.score,
                ) + 1
              : rank

          return (
            <div
              className="team-row tz-leader-row"
              key={team.id ?? rank}
              data-id={team.id ?? String(rank)}
              data-place={rank}
            >
              <div className="team-rank tz-rank" data-big12-rank={big12 ? place : undefined}>
                {big12 || birthday || perfectPair || throughYears || world ? place : id2(place)}
              </div>
              <div
                className="team-icon"
                style={
                  rank === 1
                    ? {
                        background: "linear-gradient(120deg,#fed963,#edff73)",
                        color: "#2d104a",
                      }
                    : undefined
                }
              >
                {team.icon || team.name[0] || ""}
              </div>
              {big12 || birthday || perfectPair || throughYears || world ? (
                <StageFitText
                  as="div"
                  className="team-name tz-team-name"
                  text={team.name}
                  minFontSize={layout.portrait ? 16 / layout.scale : 24}
                  tabIndex={layout.portrait ? 0 : undefined}
                />
              ) : (
                <div className="team-name tz-team-name">{team.name}</div>
              )}
              <div className="team-score tz-team-score">
                {data.revealFromRank || throughYears || world ? (
                  <span className="tz-rolling-score" data-score={team.score}>
                    {team.score.toLocaleString()}
                  </span>
                ) : (
                  team.score
                )}
                <small>{tx.points}</small>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function RoundRecapV4({ data }: { data: TadazzV4Data }) {
  const tx = labelsFor(data)
  const title = data.title || data.subtitle || tx.storyBegin
  const subtitle = data.title ? data.subtitle : undefined

  return (
    <div className="round-recap" data-testid="tadazz-screen-recap">
      <FivePictureAnswersV4 data={data} recap />
      <div className="story-connection" />
      <div className="story-finale">
        <h2
          className="story-title"
          data-testid="tadazz-recap-title"
          data-studio-element="title"
          dir="auto"
        >
          {title}
        </h2>
        {subtitle && (
          <p
            className="story-subtitle"
            data-testid="tadazz-recap-subtitle"
            data-studio-element="subtitle"
            dir="auto"
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
  )
}

export function InterludeV4({ data }: { data: TadazzV4Data }) {
  const theme = useOptionalShowTheme()
  const slot = useThemeVisualSlot() ?? "interlude"
  const layout = useNativeStageLayout()
  const big12 =
    theme?.definition.id === "the-big-12" &&
    slot === "interlude" &&
    supportsNativeStagePortrait(theme, slot, {
      data,
      assetBaseUrl:
        typeof document === "undefined" ? undefined : document.baseURI,
    })
  useNativeStageCapability("big12-interlude", big12)
  const titleLength = data.title?.length ?? 0
  let titleFontSize: number | undefined = undefined

  if (!(big12 && layout.portrait)) {
    if (titleLength > 80) {
      titleFontSize = 100
    } else if (titleLength > 50) {
      titleFontSize = 128
    }
  }

  return (
    <div
      className="interlude-panel"
      data-testid="tadazz-screen-interlude"
      data-native-capability={big12 ? "big12-interlude" : undefined}
      tabIndex={big12 && layout.portrait ? 0 : undefined}
    >
      {theme?.definition.id === "number-quest" ? (
        <QuestBlocks title={data.title} />
      ) : (
        <div className="interlude-ray" />
      )}
      <div
        className="interlude-title"
        data-studio-element="title"
        style={{ fontSize: titleFontSize }}
      >
        {data.title ?? ""}
      </div>
      <div className="interlude-rule" />
      {data.subtitle && (
        <div className="interlude-sub" data-studio-element="subtitle">
          {data.subtitle}
        </div>
      )}
    </div>
  )
}

export function ZWipeV4() {
  return (
    <>
      <div className="wipe" />
      <div className="wipe second" />
    </>
  )
}

export function StageSceneV4({
  scene,
  data,
  motionOwnsCountdownText = false,
}: {
  scene: TadazzV4Scene
  data: TadazzV4Data
  motionOwnsCountdownText?: boolean
}) {
  if (isFullShowScene(scene)) {
    return (
      <div
        className="full-show-root"
        data-full-show-scene={scene}
        data-studio-element="animation"
      >
        <FullShowSceneView scene={scene} data={data} />
      </div>
    )
  }

  const tx = labelsFor(data)
  const hasCards = [
    "picture-answers",
    "voting-open",
    "countdown",
    "vote-locked",
    "chosen",
    "survey-results",
  ].includes(scene)
  const showFrame = [
    "question",
    ...[
      "picture-answers",
      "voting-open",
      "countdown",
      "vote-locked",
      "chosen",
      "survey-results",
    ],
  ].includes(scene)

  const usePhotoLayout =
    scene === "question-image" || Boolean(data.photoLayout && showFrame)
  const showEntranceClock =
    (scene === "question" ||
      scene === "picture-answers" ||
      scene === "question-image") &&
    (data.entranceSeconds ?? 0) > 0

  return (
    <>
      <StageIdentityV4
        scene={scene}
        data={
          scene === "round-recap"
            ? {
                ...data,
                showQuestionNumber: false,
              }
            : data
        }
      />
      {showFrame && !usePhotoLayout && (
        <QuestionFrameV4
          data={data}
          results={
            scene === "survey-results" ||
            scene === "chosen" ||
            Boolean(data.percentages?.length || data.counts?.length)
          }
        />
      )}
      {hasCards && !usePhotoLayout && (
        <FivePictureAnswersV4
          data={data}
          results={
            scene === "survey-results" ||
            scene === "chosen" ||
            Boolean(data.percentages?.length || data.counts?.length)
          }
        />
      )}
      {scene === "question" && (
        <>
          <div className="rail top" />
          <div
            className="hud-focus tzv4-sr-status"
            data-testid="tadazz-status"
            role="status"
          >
            {tx.focus}
          </div>
        </>
      )}
      {scene === "voting-open" && <VoteStatusV4 data={data} />}
      {scene === "vote-locked" && <VoteStatusV4 data={data} locked />}
      {(scene === "picture-answers" || scene === "countdown") && (
        <div className="tzv4-sr-status" data-testid="tadazz-status">
          {tx.votingOpen}
        </div>
      )}
      {scene === "survey-results" && (
        <div className="tzv4-sr-status" data-testid="tadazz-status">
          {resultLabelFor(data)}
        </div>
      )}
      {scene === "question-image" && (
        <div className="tzv4-sr-status" data-testid="tadazz-status">
          {tx.votingOpen}
        </div>
      )}
      {scene === "chosen" && <VoteStatusV4 data={data} chosen />}
      {(scene === "countdown" || showEntranceClock) && (
        <CountdownFloaterV4
          data={
            showEntranceClock
              ? {
                  ...data,
                  seconds: data.entranceSeconds,
                  remainingSeconds: data.entranceSeconds,
                }
              : data
          }
          motionOwnsCountdownText={
            !showEntranceClock && motionOwnsCountdownText
          }
        />
      )}
      {scene === "top-pick" && <TopPickV4 data={data} />}
      {usePhotoLayout && (
        <QuestionImageV4
          data={data}
          results={
            scene === "survey-results" ||
            (scene === "chosen" &&
              Boolean(data.counts?.length || data.percentages?.length))
          }
        />
      )}
      {scene === "leaderboard" && <LeaderboardV4 data={data} />}
      {scene === "round-recap" && <RoundRecapV4 data={data} />}
      {scene === "interlude" && <InterludeV4 data={data} />}
      {scene === "z-wipe" && <ZWipeV4 />}
    </>
  )
}

export function StageBackdropV4({
  scene,
  data,
  assetBase,
  reducedMotion,
}: {
  scene: TadazzV4Scene
  data: TadazzV4Data
  assetBase: string
  reducedMotion?: boolean
}) {
  const theme = useOptionalShowTheme()
  const slot = useThemeVisualSlot() ?? themeSlotForStageScene(scene)
  const isShow = TADAZZ_V4_SHOW_SCENES.has(scene)
  const big12Question = theme?.definition.id === BIG12_DESIGN_ID &&
    ["question", "question-image", "picture-answers", "voting-open", "countdown", "vote-locked", "chosen", "survey-results"].includes(scene)
  const independent = theme?.slots[slot].inheritance === "independent"
  const themeBackground = theme
    ? themeSlotAsset(theme, slot, "backgroundAssetId")
    : undefined
  const useBig12Background =
    big12Question && !independent && !theme?.slots[slot].mediaUrl &&
    (!data.backgroundUrl || data.backgroundUrl === themeBackground)
  const defaultUrl = useBig12Background ? big12Art.gameplayBackground : themeBackground
  const fallback = independent
    ? defaultUrl
    : (defaultUrl ??
      themeAdapterAsset(theme, isShow ? "showBackdrop" : "questionBackdrop") ??
      asset(assetBase, isShow ? "show-stage.webp" : "question-bg.webp"))
  const url = useBig12Background ? defaultUrl : data.backgroundUrl || fallback

  return (
    <div
      className="stage-bg"
      data-testid="tadazz-backdrop"
      data-studio-element="background"
      style={{
        backgroundImage:
          data.backgroundTreatment || data.backgroundFill
            ? "none"
            : [
                data.backgroundOverlayOpacity &&
                data.backgroundOverlayOpacity > 0
                  ? `linear-gradient(rgba(0, 0, 0, ${data.backgroundOverlayOpacity}), rgba(0, 0, 0, ${data.backgroundOverlayOpacity}))`
                  : undefined,
                ...[...new Set([url, fallback])]
                  .filter((value): value is string => Boolean(value))
                  .map((value) => `url("${value.replaceAll('"', "%22")}")`),
              ]
                .filter(Boolean)
                .join(", "),
        ...(theme?.definition.id === "the-big-12" && url !== undefined
          ? ({
              "--big12-native-backdrop": `url("${url.replaceAll('"', "%22")}")`,
            } as CSSProperties)
          : {}),
        backgroundSize: data.backgroundFit ?? "cover",
        backgroundPosition: data.backgroundPosition ?? "center",
        ...(data.backgroundTreatment || data.backgroundFill
          ? { overflow: "hidden" }
          : {}),
      }}
    >
      {(data.backgroundTreatment ?? data.backgroundFill) && (
        <BackgroundTreatmentLayers
          url={url ?? undefined}
          fallbackUrl={fallback}
          fit={data.backgroundFit}
          position={data.backgroundPosition}
          overlayOpacity={data.backgroundOverlayOpacity}
          treatment={data.backgroundTreatment}
          fill={data.backgroundFill}
          foreground={theme?.definition.tokens.foreground}
          reducedMotion={reducedMotion}
        />
      )}
    </div>
  )
}

export function StageAmbientV4() {
  return (
    <div className="ambient" aria-hidden="true">
      {Array.from(
        {
          length: 4,
        },
        (_, j) => (
          <div className="ambient-beam" key={j} />
        ),
      )}
      <div className="ambient-bulbs">
        {Array.from(
          {
            length: 15,
          },
          (_, j) => (
            <i
              key={j}
              style={{
                animationDelay: `${(-j * 0.16).toFixed(2)}s`,
              }}
            />
          ),
        )}
      </div>
      <div className="ambient-floor" />
    </div>
  )
}
