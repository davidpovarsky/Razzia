import { familyMixupTheme } from "../../core/show-themes/family-mixup-theme"
import { TADAZZ_PRODUCT_LOGO_URL } from "../../core/product-branding"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import {
  useOptionalShowTheme,
  useThemeEditableElement,
  useThemeVisualSlot,
} from "../show-themes/context"
import {
  themeSlotForSceneKind,
  themeSlotForStageScene,
} from "../show-themes/scene"
import { useAnswerImageLayout } from "../answer-image-layout"
import { StageFitText } from "../stage-fit-text"
import { answerImageTreatmentStyle } from "../../media/answer-image-treatment"
import {
  createContext,
  useContext,
  type CSSProperties,
  type ReactNode,
} from "react"
import { PlatformButton } from "../platform-controls"
import { labelsFor } from "../tadazz-v4/components"
import { CountdownValue } from "../tadazz-v4/countdown-value"
import { AnswerResultBadge } from "../tadazz-v4/AnswerResultBadge"
import { ResultCardFill } from "../tadazz-v4/ResultCardFill"
import { presentationNote } from "../tadazz-v4/presentation-note"
import { FullShowSceneView, isFullShowScene } from "../tadazz-v4/FullShowScenes"
import {
  percentagesFor,
  topIndicesFor,
  type TadazzV4Data,
  type TadazzV4Scene,
} from "../tadazz-v4/types"
import type { SceneDescriptor } from "../tadazz-show/presentation-scene"
import { GoldTrophy } from "../tadazz-show/GoldTrophy"
import interimArtwork from "./family-interim-assets.json" with { type: "json" }
import { familyLeaderboardPages } from "./leaderboard-reveal"
import { FamilyRoundStars } from "./FamilyRoundStars"
import "./family-winner-celebration.css"

const pad = (value: number) => String(Math.max(0, value)).padStart(2, "0")
const questions = new Set<TadazzV4Scene>([
  "question",
  "question-image",
  "picture-answers",
  "voting-open",
  "countdown",
  "vote-locked",
  "chosen",
  "survey-results",
])

const demoTitle = "The Great Family Mix-Up!"
const FamilyShowTitle = createContext<string | undefined>(undefined)

export const FamilyShowTitleProvider = FamilyShowTitle.Provider

export function FamilyBrand() {
  const title = useContext(FamilyShowTitle)

  return (
    <div className="fm-brand">
      <img src={TADAZZ_PRODUCT_LOGO_URL} alt="TADAZZ!" />
      <span dir="auto">
        {title && title !== demoTitle ? title : "Family Mix-Up!"}
      </span>
    </div>
  )
}

export function FamilyEmblem({ hero = false }: { hero?: boolean }) {
  const theme = useOptionalShowTheme()
  const definition =
    theme?.definition.id === "family-mixup"
      ? theme.definition
      : familyMixupTheme
  const editable = useThemeEditableElement("theme:family-emblem")
  const emblem =
    editable.style?.imageUrl ??
    definition.assets.find((asset) => asset.id === "family-mixup.family-emblem")
      ?.url

  return (
    <div
      className={`fm-emblem ${hero ? "fm-emblem-hero" : ""}`}
      {...editable.attributes}
      aria-hidden="true"
    >
      {emblem && <img src={emblem} alt="" />}
      <i className="fm-plinth" />
    </div>
  )
}

export function FamilyFrame({
  children,
  slot = "question",
  className = "",
}: {
  children: ReactNode
  slot?: ShowThemeSlotId
  className?: string
}) {
  const theme = useOptionalShowTheme()
  const activeSlot = useThemeVisualSlot() ?? slot
  const visual = theme?.slots[activeSlot]
  const independent = visual?.inheritance === "independent"
  const dark = !independent && visual?.surfaceTone === "dark"

  return (
    <div
      className={`fm-world ${dark ? "fm-dark" : ""} ${className}`}
      data-original-layout="family-studio"
      data-family-inheritance={visual?.inheritance ?? "inherited"}
    >
      {!independent && <FamilyBrand />}
      {children}
    </div>
  )
}

function FamilyClock({
  data,
  scene,
  motionOwned,
}: {
  data: TadazzV4Data
  scene: TadazzV4Scene
  motionOwned: boolean
}) {
  if (scene !== "countdown") {
    return null
  }

  const seconds = Math.ceil(
    Math.max(0, data.remainingSeconds ?? data.seconds ?? 0),
  )

  return (
    <div
      className="fm-clock countdown-floater"
      data-v4="countdown-floater"
      data-studio-element="timer"
      aria-label={labelsFor(data).timeLeft}
    >
      <span className="fm-clock-time">
        <CountdownValue
          as="span"
          value={[pad(Math.floor(seconds / 60)), pad(seconds % 60)].join(":")}
          motionOwned={motionOwned}
        />
      </span>
      <span className="countdown-ring">
        <svg viewBox="0 0 170 170" aria-hidden="true">
          <circle className="timer-track" cx="85" cy="85" r="73" />
          <circle className="timer-progress" cx="85" cy="85" r="73" />
        </svg>
      </span>
    </div>
  )
}

function FamilyAnswers({
  data,
  scene,
  recap = false,
}: {
  data: TadazzV4Data
  scene: TadazzV4Scene
  recap?: boolean
}) {
  const source = (recap ? data.winners : data.answers) ?? []
  const pageSize = recap ? (data.recapPageSize ?? 5) : 5
  const offset = recap ? Math.max(0, data.page ?? 0) * pageSize : 0
  const answers = source.slice(offset, offset + pageSize)
  const { hasImages, hasImage, fail } = useAnswerImageLayout(answers)
  const labels = labelsFor(data)
  const result =
    scene === "survey-results" ||
    (scene === "chosen" &&
      Boolean(data.counts?.length || data.percentages?.length))
  const quiz = result && data.mode === "quiz" && Boolean(data.solutions?.length)
  const percentages = percentagesFor(data, answers.length)
  const favourites = result ? topIndicesFor(data, answers.length) : []
  const selected = new Set(
    data.selectedIndices ??
      (data.selectedIndex === null || data.selectedIndex === undefined
        ? []
        : [data.selectedIndex]),
  )
  const interactive = Boolean(
    !recap &&
    data.interactive &&
    !result &&
    !["chosen", "vote-locked"].includes(scene),
  )
  let tag = labels.audienceFavourite

  if (quiz) {
    tag = labels.correctAnswer
  } else if (favourites.length > 1) {
    tag = labels.jointAudienceFavourite
  }

  return (
    <div
      className={`fm-answers answers ${data.questionImage ? "photo-options" : ""}`}
      data-v4="answer-cards"
      data-studio-element={recap ? "results" : "answers"}
      data-count={answers.length}
      data-images={hasImages ? "true" : "false"}
      data-results={result ? "true" : "false"}
      role={interactive ? "group" : undefined}
    >
      {answers.map((answer, index) => {
        const winner = favourites.includes(index)
        const label =
          answer.title || answer.alt || `${labels.choiceLabel} ${index + 1}`
        const percent = Math.round(percentages[index])

        return (
          <PlatformButton
            key={index}
            type="button"
            size="sm"
            classNameContent="contents"
            disabled={!interactive}
            className={`fm-choice choice-slot tz-card ${interactive ? "is-selectable" : ""} ${data.questionImage ? "photo-option" : ""} ${winner ? "is-favourite" : ""} ${quiz && winner ? "is-correct" : ""} ${quiz && !winner ? "is-incorrect" : ""} ${!recap && selected.has(index) ? "is-selected" : ""}`}
            data-v4-choice={index}
            data-studio-element={recap ? "results" : `answer:${index}`}
            data-index={index}
            data-testid={`tadazz-card-${index}`}
            data-multi={data.multiSelect ? "true" : undefined}
            aria-label={[
              label,
              !recap && selected.has(index) ? labels.choiceSelected : "",
              winner ? tag : "",
              result && data.showPercentages !== false ? `${percent}%` : "",
            ]
              .filter(Boolean)
              .join(", ")}
            aria-pressed={interactive ? selected.has(index) : undefined}
            onClick={
              interactive ? () => data.onSelectOption?.(index) : undefined
            }
          >
            <span
              className="fm-choice-number answer-index"
              data-studio-element={recap ? "results" : `answer-badge:${index}`}
              aria-hidden="true"
            >
              {offset + index + 1}
            </span>
            <span className="fm-choice-body answer-card">
              {hasImage(answer) && answer.imageUrl && (
                <img
                  className="fm-answer-image answer-image"
                  src={answer.imageUrl}
                  style={answerImageTreatmentStyle(answer.imageTreatment)}
                  alt={answer.alt ?? label}
                  onError={() => fail(answer.imageUrl)}
                  decoding="async"
                />
              )}
              {!(
                hasImage(answer) &&
                answer.display === "image" &&
                answer.imageUrl
              ) && (
                <StageFitText
                  as="span"
                  className="fm-answer-title answer-title"
                  text={label}
                  minFontSize={data.questionImage && !hasImages ? 24 : 12}
                />
              )}
            </span>
            <span className="fm-choice-results">
              <span className="fm-result-line">
                <span
                  className="result-percentage tz-result-number"
                  data-studio-element="results"
                  data-target-percentage={percent}
                  style={{
                    visibility:
                      result && data.showPercentages !== false
                        ? "visible"
                        : "hidden",
                  }}
                >
                  {result && data.showPercentages !== false
                    ? `${percent}%`
                    : ""}
                </span>
              </span>
            </span>
            <ResultCardFill result={result} percentage={percentages[index]} />
            <AnswerResultBadge label={tag} visible={winner} />
          </PlatformButton>
        )
      })}
    </div>
  )
}

function FamilyQuestion({
  data,
  scene,
  motionOwned,
}: {
  data: TadazzV4Data
  scene: TadazzV4Scene
  motionOwned: boolean
}) {
  const question = data.questionImageText ?? data.question ?? ""
  const images = Boolean(
    data.answers?.length && data.answers.every((a) => a.imageUrl),
  )
  const hasPicture = Boolean(data.questionImage)
  const results = scene === "survey-results"
  const labels = labelsFor(data)
  // Explicit answer explanations remain available; generic demo filler does not.
  const note = results ? presentationNote(data.note) : ""
  let size = 74

  if (question.length > 180) {
    size = 41
  } else if (question.length > 110) {
    size = 49
  } else if (question.length > 65) {
    size = 60
  }

  let status = labels.votingOpen

  if (scene === "question") {
    status = labels.focus
  }

  if (scene === "chosen") {
    status = labels.choiceSelected
  }

  if (scene === "vote-locked") {
    status = labels.votesLocked
  }

  if (results) {
    status =
      data.mode === "quiz" ? labels.correctAnswer : labels.audienceResults
  }

  return (
    <FamilyFrame
      slot={themeSlotForStageScene(scene)}
      className={`fm-question-world ${hasPicture ? "fm-with-picture" : ""} ${images ? "fm-with-answer-images" : ""}`}
    >
      {data.showQuestionNumber !== false && data.number ? (
        <div className="fm-round-pill">
          {data.round && (
            <span>
              {labels.storyRound} {pad(data.round)} ·
            </span>
          )}
          {labels.questionLabel}{" "}
          <bdi className="fm-question-count" dir="ltr">
            <b>{pad(data.number)}</b>
            {data.totalQuestions ? (
              <span>/ {pad(data.totalQuestions)}</span>
            ) : null}
          </bdi>
        </div>
      ) : null}
      <FamilyClock data={data} scene={scene} motionOwned={motionOwned} />
      <section
        className={`fm-question q-frame ${hasPicture ? "photo-question-panel" : ""}`}
        data-v4="question-frame"
        data-testid="tadazz-question-panel"
        data-studio-element="title"
        data-has-picture={hasPicture ? "true" : "false"}
        data-answer-count={data.answerCount ?? data.answers?.length}
      >
        <StageFitText
          as="h2"
          className="fm-question-text q-text"
          text={question}
          style={{ "--fm-question-size": `${size}px` } as CSSProperties}
        />
      </section>
      {data.questionImage && (
        <img
          className="fm-question-image photo-question-img"
          data-studio-element="media"
          src={data.questionImage}
          alt={data.photoAlt ?? "Question illustration"}
        />
      )}
      {scene !== "question" && <FamilyAnswers data={data} scene={scene} />}
      <FamilyEmblem />
      <div
        className="fm-buzzer"
        data-buzzer-state={scene === "vote-locked" ? "expired" : "idle"}
        aria-hidden="true"
      >
        <i />
      </div>
      <div className="fm-status" role="status" data-testid="tadazz-status">
        {status}
      </div>
      {note && (
        <p
          className="fm-result-note"
          data-testid="tadazz-question-note"
          dir="auto"
        >
          {note}
        </p>
      )}
    </FamilyFrame>
  )
}

/** Only decorative foreground art; no baked titles or player data. */
type FamilyInterimArt = keyof typeof interimArtwork | "stars"

export function familyRoundHeading(title?: string) {
  const match = title
    ?.trim()
    .match(/^((?:סיבוב|round)\s+\d+)\s*[|:–—-]\s*(.+)$/iu)

  return match ? { label: match[1], title: match[2] } : undefined
}

export function familyInterimArt(title?: string): FamilyInterimArt | undefined {
  const topic = (familyRoundHeading(title)?.title ?? title)
    ?.trim()
    .toLowerCase()
    .replace(/\s+/g, " ")

  switch (topic) {
    case "inside 13 castlewood":
      return "castlewood"

    case "our family up close":

    case "the freunds up close":
      return "freunds"

    case "family legends":
      return "legends"

    case "the family archives":
      return "archives"

    case "secrets & surprises":
      return "secrets"

    case "the family verdict":
      return "verdict"

    default:
      if (topic && /כוכב|\bstars?\b/u.test(topic)) {
        return "stars"
      }

      if (topic && /שורשים|עץ משפחה|\broots\b|family tree/u.test(topic)) {
        return "freunds"
      }

      return undefined
  }
}

function FamilyFeatureArt({
  art,
  paused = false,
  celebrate = false,
}: {
  art: FamilyInterimArt | "leaderboard" | "winner"
  paused?: boolean
  celebrate?: boolean
}) {
  const trophy = art === "winner" || art === "leaderboard"
  const editable = useThemeEditableElement(
    trophy ? "theme:trophy" : "theme:interim-art",
  )

  if (art === "winner" || art === "leaderboard") {
    return (
      <div
        className="fm-feature-art fm-trophy-art"
        {...editable.attributes}
        data-family-art={art}
        data-winner-paused={paused}
        aria-hidden="true"
      >
        {editable.style?.imageUrl ? (
          <img src={editable.style.imageUrl} alt="" />
        ) : (
          <GoldTrophy paused={paused} polished className="fm-gold-trophy" />
        )}
        {celebrate && (
          <div className="fm-trophy-burst" aria-hidden="true">
            {Array.from({ length: 28 }, (_, index) => (
              <i
                className="fm-trophy-spark"
                key={index}
                style={
                  {
                    "--fm-spark-start": `${36 + ((index * 17) % 29)}%`,
                    "--fm-spark-x": `${Math.round(Math.sin(index * 2.4) * 210)}px`,
                    "--fm-spark-rise": `${160 + (index % 7) * 25}px`,
                    "--fm-spark-delay": `${(index % 9) * 130}ms`,
                    "--fm-spark-duration": `${1700 + (index % 5) * 180}ms`,
                    "--fm-spark-size": `${5 + (index % 4) * 2}px`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className="fm-feature-art"
      {...editable.attributes}
      data-family-art={art}
      aria-hidden="true"
    >
      {art === "stars" && !editable.style?.imageUrl ? (
        <FamilyRoundStars />
      ) : (
        <img
          src={
            editable.style?.imageUrl ??
            (art === "stars" ? undefined : interimArtwork[art].url)
          }
          alt=""
        />
      )}
    </div>
  )
}

export function FamilyMixupEvent({ scene }: { scene: SceneDescriptor }) {
  const showTitle = useContext(FamilyShowTitle)
  const usesDemoCopy = !showTitle || showTitle === demoTitle
  const opening = scene.kind === "opening"
  const familyOpening =
    usesDemoCopy && opening && (!scene.title || scene.title === demoTitle)
  const closing = scene.kind === "closing"
  const decorated = scene.kind === "transition"
  const art = decorated ? familyInterimArt(scene.title) : undefined
  const roundHeading = decorated ? familyRoundHeading(scene.title) : undefined
  let heading: ReactNode = scene.title

  if (familyOpening) {
    heading = (
      <>
        Family
        <br />
        <em>Mix-Up!</em>
      </>
    )
  } else if (decorated) {
    heading = (
      <StageFitText
        as="span"
        text={roundHeading?.title ?? scene.title ?? ""}
        className="fm-feature-fit"
        minFontSize={54}
      />
    )
  }

  return (
    <FamilyFrame
      slot={themeSlotForSceneKind(scene.kind)}
      className={`fm-event ${decorated ? "fm-feature-event fm-calm" : ""} ${art ? "fm-refined-interim" : ""} ${roundHeading ? "fm-round-interim" : ""} ${opening ? "fm-opening" : ""} ${closing ? "fm-closing" : ""}`}
    >
      <section
        className="fm-event-copy interlude-panel"
        key={scene.id ?? scene.title}
      >
        {roundHeading && (
          <p className="fm-round-heading" dir="auto">
            {roundHeading.label}
          </p>
        )}
        <h1
          className="fm-event-title interlude-title"
          data-studio-element="title"
          dir="auto"
        >
          {heading}
        </h1>
        {(!usesDemoCopy || Boolean(roundHeading)) &&
          (scene.subtitle || scene.description) &&
          (scene.subtitle || scene.description) !== scene.title && (
            <p
              className="fm-event-sub interlude-sub"
              data-studio-element="subtitle"
              dir="auto"
            >
              {scene.subtitle || scene.description}
            </p>
          )}
      </section>
      {art ? <FamilyFeatureArt key={art} art={art} /> : <FamilyEmblem hero />}
      <div className="fm-buzzer" aria-hidden="true">
        <i />
      </div>
    </FamilyFrame>
  )
}

function FamilyLeaderboard({ data }: { data: TadazzV4Data }) {
  const labels = labelsFor(data)
  const entries = [...(data.teams ?? [])].sort((a, b) => b.score - a.score)
  const pages = familyLeaderboardPages(entries, data.page)

  return (
    <FamilyFrame
      slot="leaderboard"
      className="fm-leaderboard fm-feature-board fm-calm"
    >
      <header className="fm-board-heading leader-head">
        <h2 data-studio-element="title">
          <StageFitText
            as="span"
            className="fm-board-title-fit"
            text={data.title || labels.leaderboard}
            minFontSize={50}
          />
        </h2>
      </header>
      <section
        className={`fm-board leader-board ${entries.length ? "" : "fm-board-empty"}`}
        data-testid="tadazz-leaderboard-screen"
        data-studio-element="leaderboard"
        data-total-entries={entries.length}
      >
        {pages.map(({ index: pageIndex, entries: pageEntries }, position) => (
          <div
            className="fm-board-page"
            key={pageIndex}
            data-fm-board-page={pageIndex}
            data-fm-board-default={position === 0}
          >
            {pageEntries.map((entry, index) => {
              const rank = pageIndex * 4 + index + 1

              return (
                <div
                  className={`fm-team team-row tz-leader-row ${
                    rank === 1 ? "fm-first" : ""
                  }`}
                  key={entry.id ?? rank}
                  data-id={entry.id ?? String(rank)}
                  data-fm-rank={rank}
                >
                  <span className="fm-rank team-rank tz-rank">{pad(rank)}</span>
                  <strong className="team-name tz-team-name" dir="auto">
                    {entry.name}
                  </strong>
                  <span
                    className="team-score tz-team-score"
                    aria-label={`${entry.score.toLocaleString()} ${labels.points}`}
                  >
                    <span
                      className="fm-score-value"
                      data-fm-score={entry.score}
                      aria-hidden="true"
                    >
                      {entry.score.toLocaleString()}
                    </span>
                    <small aria-hidden="true">{labels.points}</small>
                  </span>
                </div>
              )
            })}
          </div>
        ))}
        {!entries.length && (
          <p className="fm-empty">{data.emptyMessage || labels.noVotes}</p>
        )}
      </section>
      <FamilyFeatureArt art="leaderboard" paused={data.scenePaused} />
    </FamilyFrame>
  )
}

export function FamilyMixupScene({
  scene,
  data,
  motionOwnsCountdownText = false,
}: {
  scene: TadazzV4Scene
  data: TadazzV4Data
  motionOwnsCountdownText?: boolean
}) {
  if (questions.has(scene)) {
    return (
      <FamilyQuestion
        data={data}
        scene={scene}
        motionOwned={motionOwnsCountdownText}
      />
    )
  }

  if (scene === "round-recap") {
    return (
      <FamilyFrame slot="resultsReveal" className="fm-recap-world">
        <section className="fm-recap" data-testid="tadazz-screen-recap">
          <header className="fm-question q-frame" data-studio-element="title">
            <StageFitText
              as="h2"
              className="fm-question-text q-text"
              text={data.title || labelsFor(data).roundRecap}
            />
            {data.subtitle && (
              <p
                className="fm-recap-subtitle"
                data-studio-element="subtitle"
                dir="auto"
              >
                {data.subtitle}
              </p>
            )}
          </header>
          <FamilyAnswers data={data} scene={scene} recap />
        </section>
      </FamilyFrame>
    )
  }

  if (scene === "leaderboard") {
    return <FamilyLeaderboard data={data} />
  }

  if (scene === "interlude") {
    return (
      <FamilyMixupEvent
        scene={{
          kind: "transition",
          title: data.title,
          subtitle: data.subtitle,
          round: data.round,
        }}
      />
    )
  }

  // Reuse the actual Creating Worlds logo-and-curtain sequence, on its
  // original stage background, rather than a second Family winner card.
  if (scene === "grand-finale") {
    return (
      <div
        className="full-show-root fm-branded-finale"
        data-testid="family-branded-finale"
      >
        <FullShowSceneView scene={scene} data={data} />
      </div>
    )
  }

  if (isFullShowScene(scene)) {
    return (
      <FamilyFrame
        slot={themeSlotForStageScene(scene)}
        className="fm-native-event"
      >
        <FullShowSceneView scene={scene} data={data} />
      </FamilyFrame>
    )
  }

  if (scene === "top-pick") {
    const indices =
      data.topIndex !== undefined && data.topIndex !== null
        ? [data.topIndex]
        : topIndicesFor(data, data.answers?.length ?? 0)
    const answer = indices.length === 1 ? data.answers?.[indices[0]] : undefined

    return (
      <FamilyMixupEvent
        scene={{
          kind: "transition",
          title: answer?.title || data.emptyMessage || labelsFor(data).noVotes,
          subtitle: labelsFor(data).audienceFavourite,
        }}
      />
    )
  }

  return (
    <FamilyMixupEvent
      scene={{ kind: "transition", title: data.title, subtitle: data.subtitle }}
    />
  )
}

/** Deterministic foreground-only celebration, replayable and pause-aware. */
function FamilyWinnerCelebration({ paused }: { paused: boolean }) {
  const colors = [
    "#ffc44d",
    "#ffedac",
    "#8548c6",
    "#286ce4",
    "#f59338",
    "#e9b5f3",
  ]
  const stars = [
    { left: 4, top: 12, size: 280, delay: 150, duration: 6200, tilt: -8 },
    { left: 18, top: 66, size: 210, delay: 450, duration: 7100, tilt: 7 },
    { left: 68, top: 7, size: 230, delay: 800, duration: 6800, tilt: -6 },
    { left: 81, top: 66, size: 250, delay: 1100, duration: 7600, tilt: 9 },
  ]

  return (
    <>
      <div
        className="fm-winner-spotlights"
        data-winner-paused={paused}
        aria-hidden="true"
      >
        <i className="fm-winner-spotlight fm-winner-spotlight-left" />
        <i className="fm-winner-spotlight fm-winner-spotlight-right" />
      </div>
      <div
        className="fm-winner-celebration"
        data-winner-paused={paused}
        aria-hidden="true"
      >
        <i className="fm-winner-sparkle fm-winner-sparkle-left" />
        {Array.from({ length: 9 }, (_, index) => (
          <i
            className="fm-winner-sparkle fm-winner-trophy-glint"
            key={index}
            style={
              {
                "--fm-glint-x": `${69 + ((index * 37) % 21)}%`,
                "--fm-glint-y": `${25 + ((index * 17) % 37)}%`,
                "--fm-glint-delay": `${250 + index * 335}ms`,
                "--fm-glint-size": `${18 + (index % 4) * 9}px`,
              } as CSSProperties
            }
          />
        ))}
        {stars.map(({ left, top, size, delay, duration, tilt }) => (
          <div
            key={`${left}:${top}`}
            className="fm-winner-stars"
            data-winner-star-art="faceted-svg"
            style={
              {
                left: `${left}%`,
                top: `${top}%`,
                width: size,
                height: size,
                "--fm-winner-star-delay": `${delay}ms`,
                "--fm-winner-star-duration": `${duration}ms`,
                "--fm-winner-star-tilt": `${tilt}deg`,
              } as CSSProperties
            }
          >
            <FamilyRoundStars />
          </div>
        ))}
        {Array.from({ length: 72 }, (_, index) => (
          <i
            key={index}
            className="fm-winner-confetti"
            style={
              {
                left: `${(index * 137.507764) % 100}%`,
                background: colors[index % colors.length],
                width: 9 + (index % 4) * 3,
                height: 14 + (index % 5) * 3,
                "--fm-fall-delay": `${400 + (index % 19) * 115}ms`,
                "--fm-fall-duration": `${2700 + (index % 8) * 190}ms`,
                "--fm-fall-drift": `${Math.round(Math.sin(index * 2.4) * 120)}px`,
                "--fm-fall-spin": `${(index % 2 ? -1 : 1) * (180 + (index % 7) * 100)}deg`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </>
  )
}

export function FamilyMixupWinner({
  name,
  score,
  title,
  subtitle,
  points,
  scoreText,
  winnerLabel = "WINNER!",
  thanksLabel,
  paused = false,
}: {
  name?: string
  score?: number
  title: string
  subtitle?: string
  points?: string
  scoreText?: string
  winnerLabel?: string
  thanksLabel: string
  paused?: boolean
}) {
  const showTitle = useContext(FamilyShowTitle)
  const brandTitle =
    showTitle && showTitle !== demoTitle ? showTitle : "Family Mix-Up!"
  const normalizeTitle = (value: string) =>
    value.trim().replace(/\s+/g, " ").toLowerCase()
  const headline = name || thanksLabel
  const repeatsHeading = [
    showTitle || demoTitle,
    brandTitle,
    headline,
    winnerLabel,
  ].some((candidate) => normalizeTitle(candidate) === normalizeTitle(title))

  return (
    <FamilyFrame
      slot="closing"
      className={[
        "fm-champion fm-feature-winner fm-calm",
        name ? "fm-winner-active" : "",
      ].join(" ")}
    >
      <section className="fm-event-copy" data-winner-paused={paused}>
        {name && title && !repeatsHeading && (
          <h2
            className="fm-event-title fm-winner-heading"
            data-studio-element="title"
            dir="auto"
          >
            {title}
          </h2>
        )}
        <div className="fm-champion-plaque">
          {name && <span className="fm-winner-ribbon">{winnerLabel}</span>}
          <h1
            className="fm-winner-name"
            data-testid="tadazz-winner-name"
            data-studio-element="leaderboard"
            dir="auto"
          >
            <StageFitText
              as="span"
              className="fm-name-fit"
              text={headline}
              minFontSize={36}
            />
          </h1>
          {score !== undefined && (
            <div className="fm-champion-score">
              {scoreText ?? (
                <>
                  {score.toLocaleString()}
                  <small>{points || "POINTS"}</small>
                </>
              )}
            </div>
          )}
        </div>
        {subtitle && subtitle !== headline && subtitle !== title && (
          <p className="fm-event-sub" data-studio-element="subtitle" dir="auto">
            {subtitle}
          </p>
        )}
      </section>
      <FamilyFeatureArt
        art="winner"
        paused={paused}
        celebrate={Boolean(name)}
      />
      {name && <FamilyWinnerCelebration paused={paused} />}
    </FamilyFrame>
  )
}
