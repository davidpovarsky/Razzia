import React, { useState, type CSSProperties, type ReactNode } from "react"
import {
  AnswerBadge,
  AnswerButton,
  AnswerCard,
  AnswerContent,
  EstimationInput,
  Leaderboard,
  QuestionTitle,
  ResultFill,
  ResultMeter,
  RoomJoin,
  StoryTieChoices,
  SubmitButton,
  ThemeBackground,
  ThemeDecorations,
  ThemeElement,
  ThemeMedia,
  ThemeMotion,
  ThemeQuestionDecoration,
  ThemeStage,
  Timer,
  themeControlLabels,
  type ThemeSDK,
} from "@tadazz/theme-sdk"
import { StaffRegister } from "./staff-register"
import { OriginalConfetti, OriginalTrophy } from "./original-artwork"
import { staffPartyCopy } from "./messages"
import {
  authoredRound,
  audienceFavoriteIds,
  confirmedWinners,
  displayRoster,
  fitText,
  formatNumber,
  formatPercent,
  staffPartyScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "./scene-model"
import "./style.css"

interface SceneProps {
  sdk: ThemeSDK
}

/** The host offers this slot only to the creator, and only without a picture. */
const addPhotoSlot = "staff-photo:add"

function invitesPhoto(snapshot: Snapshot) {
  return Boolean(
    snapshot.mediaSlots?.some((slot) => slot.key === addPhotoSlot) &&
    !snapshot.questionImage &&
    !snapshot.media,
  )
}

function staffMotion(snapshot: Snapshot) {
  const clip = snapshot.mediaSlots
    ?.find((slot) =>
      /^staff-motion:(opening|round|leaderboard|outro)$/u.test(slot.key),
    )
    ?.key.slice("staff-motion:".length)

  // The film shows three places. One or two players get their own podium in the
  // same room, so that no place stands empty.
  // A long list needs the room beside the podium.
  const places = snapshot.leaders.length

  return clip === "leaderboard" && (places < 3 || places > 13)
    ? undefined
    : clip
}

/**
 * A preview opened at a chapter waits at its start, with the film already on
 * its last picture. Words that wait for the clock would leave empty paper.
 */
function stillPreview(s: Snapshot) {
  return (
    s.roomId === "read-only-package-preview" &&
    s.paused &&
    (s.phaseElapsedMs ?? 0) < 100
  )
}

/** Long titles use smaller type, so that all of the title stays on the screen. */
function titleFit(title: string): CSSProperties {
  const fit = Math.max(
    0.42,
    Math.min(1, Math.sqrt(36 / Math.max(1, title.length))),
  )

  return { "--sp-title-fit": fit.toFixed(3) } as CSSProperties
}

function MotionTitle({
  title,
  snapshot,
  delayMs,
  children,
}: {
  title: string
  snapshot: Snapshot
  delayMs: number
  children: ReactNode
}) {
  const [initialElapsedMs] = useState(snapshot.phaseElapsedMs ?? 0)

  return (
    <div
      className="sp-motion-title"
      style={
        {
          ...titleFit(title),
          "--sp-motion-delay": `${Math.max(0, delayMs - initialElapsedMs)}ms`,
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}

// The Tadazz logo opens the game only; every later scene leaves it out.
function Brand({ sdk }: SceneProps) {
  return (
    <ThemeElement elementId="theme:brand" className="sp-brand">
      <img src={sdk.asset("shared/art/tadazz-logo.webp")} alt="Tadazz" />
    </ThemeElement>
  )
}

function SceneSubtitle({ snapshot }: { snapshot: Snapshot }) {
  return snapshot.scene?.subtitle ? (
    <p className="sp-subtitle" data-studio-element="subtitle" dir="auto">
      {snapshot.scene.subtitle}
    </p>
  ) : null
}

function MediaContent({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const extra = (s.mediaSlots ?? []).filter(
    (media) =>
      !media.key.startsWith("staff-motion:") &&
      media.key !== addPhotoSlot &&
      media.key !== s.media?.key &&
      media.key !== s.presentation?.questionDecoration?.lottieKey,
  )

  return (
    <>
      {(() => {
        if (s.questionImage) {
          return (
            <img
              className="sp-question-image"
              data-studio-element="media"
              src={s.questionImage}
              alt={s.questionImageAlt ?? s.question}
            />
          )
        }

        if (s.media) {
          return <ThemeMedia className="sp-media" />
        }

        return null
      })()}
      {extra.length ? (
        <div className="sp-media-slots">
          {extra.map((media) => (
            <ThemeMedia
              className="sp-media"
              key={media.key}
              mediaKey={media.key}
            />
          ))}
        </div>
      ) : null}
    </>
  )
}

function AddPhoto({ snapshot }: { snapshot: Snapshot }) {
  const copy = staffPartyCopy(snapshot.locale)

  return (
    <div className="sp-photo sp-add-photo" data-studio-element="media">
      <svg viewBox="0 0 120 92" aria-hidden="true">
        <path
          d="M14 22h22l8-13h32l8 13h22a10 10 0 0 1 10 10v46a10 10 0 0 1-10 10H14A10 10 0 0 1 4 78V32a10 10 0 0 1 10-10Z"
          fill="#cc301f"
        />
        <circle cx="60" cy="54" r="25" fill="#fff5e3" />
        <circle cx="60" cy="54" r="17" fill="#132938" />
        <circle cx="53" cy="47" r="5" fill="#73b9d4" />
        <rect x="93" y="31" width="13" height="8" rx="2" fill="#ffd940" />
      </svg>
      <strong>{copy.addPhoto}</strong>
      <span>{copy.addPhotoHint}</span>
    </div>
  )
}

function Opening({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const title = s.cardTitle || s.title || copy.themeName

  if (staffMotion(s) === "opening") {
    return (
      <section
        className="sp-scene sp-motion-scene"
        data-staff-party-scene="opening"
      >
        <MotionTitle title={title} snapshot={s} delayMs={2100}>
          <QuestionTitle className="sp-opening-motion-title">
            {title}
          </QuestionTitle>
          <SceneSubtitle snapshot={s} />
        </MotionTitle>
        <MediaContent sdk={sdk} />
      </section>
    )
  }

  const brandedTitle =
    /^(staff party|out of office!?|staff party\s*[—–:-]\s*out of office!?|מחוץ למשרד|מסיבת צוות)$/iu.test(
      title.trim(),
    )

  return (
    <section className="sp-opening sp-scene" data-staff-party-scene="opening">
      <Brand sdk={sdk} />
      <ThemeMotion
        className="sp-cover"
        preset="fade"
        motionKey={`${s.questionId}:opening`}
        elapsedMs={s.phaseElapsedMs}
      >
        <ThemeElement elementId="theme:cover" className="sp-cover-artwork">
          <img
            data-staff-original-cover="true"
            src={sdk.asset("shared/art/poster.webp")}
            alt={copy.themeName}
          />
        </ThemeElement>
        <div className="sp-cover-copy" style={titleFit(title)}>
          <QuestionTitle
            className={brandedTitle ? "sp-sr-only" : "sp-cover-title"}
          >
            {title}
          </QuestionTitle>
          <SceneSubtitle snapshot={s} />
          {s.scene?.description ? (
            <p dir="auto">{s.scene.description}</p>
          ) : null}
        </div>
      </ThemeMotion>
      <MediaContent sdk={sdk} />
    </section>
  )
}

function Lobby({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const people = displayRoster(s)
  const extraNumbers = secondaryJoinNumbers(s)
  // "Staff Party — Out of Office!" reads as a folder tab and its title.
  const [, tab, own] = /^(.{3,24}?)\s+[—–]\s+(.+)$/u.exec(s.title.trim()) ?? []
  const title = own ?? (s.title || copy.themeName)
  const joining = Boolean(s.joinPhoneNumber || s.joinCode || s.joinUrl)
  const web = Boolean(s.joinUrl) && s.lobby?.joinMode !== "phone-only"
  const pinStep = s.joinPhoneNumber || web ? "2 · " : ""

  return (
    <section className="sp-scene" data-staff-party-scene="lobby">
      <div className="sp-lobby-grid" data-register={Boolean(people)}>
        <div className="sp-join-folder" data-joining={joining}>
          <ThemeElement
            elementId="theme:brand"
            className="sp-lobby-mark"
            style={
              {
                "--sp-title-fit": (
                  fitText([title], {
                    width: 92,
                    height: 24,
                    max: 7.8,
                    min: 4.4,
                  }) / 7.8
                ).toFixed(3),
              } as CSSProperties
            }
          >
            <p className="sp-eyebrow">{tab ?? copy.staffParty}</p>
            <QuestionTitle className="sp-lobby-title">{title}</QuestionTitle>
            <SceneSubtitle snapshot={s} />
          </ThemeElement>
          {joining ? (
            <div
              className="sp-join-steps"
              style={
                {
                  "--sp-phone-units": Math.max(
                    12,
                    ...[s.joinPhoneNumber ?? "", ...extraNumbers].map(
                      (number) => Array.from(number).length,
                    ),
                  ),
                  "--sp-phone-label": JSON.stringify(`1 · ${copy.callNumber}`),
                  "--sp-pin-label": JSON.stringify(
                    `${pinStep}${copy.enterPin}`,
                  ),
                } as CSSProperties
              }
            >
              <RoomJoin
                className="sp-room-join"
                showQR={web && s.lobby?.showQr !== false}
                qrSize={148}
              />
              {extraNumbers.map((number) => (
                <bdi
                  className="sp-extra-phone"
                  dir="ltr"
                  key={number}
                  aria-label={labels.phone}
                >
                  {number}
                </bdi>
              ))}
              {s.lobbyInstructions?.length ? null : (
                <p className="sp-stay">
                  {s.joinPhoneNumber ? (
                    <strong>{copy.stayOnLine} </strong>
                  ) : null}
                  {copy.hostStarts}
                </p>
              )}
            </div>
          ) : null}
          {people || joining ? null : (
            <p className="sp-waiting">{s.labels.waiting}</p>
          )}
        </div>
        {people ? (
          <StaffRegister people={people} snapshot={s} still={stillPreview(s)} />
        ) : null}
      </div>
      <MediaContent sdk={sdk} />
    </section>
  )
}

function Round({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const round = authoredRound(s)

  if (staffMotion(s) === "round") {
    return (
      <section
        className="sp-scene sp-motion-scene"
        data-staff-party-scene="round"
      >
        <MotionTitle title={s.cardTitle ?? ""} snapshot={s} delayMs={2400}>
          {round === undefined ? null : (
            <span className="sp-motion-round-tag">
              {copy.round} {formatNumber(s.locale, round)}
            </span>
          )}
          <QuestionTitle className="sp-round-motion-title">
            {s.cardTitle}
          </QuestionTitle>
          {s.scene?.subtitle ? (
            <SceneSubtitle snapshot={s} />
          ) : s.scene?.description ? (
            <p
              className="sp-subtitle"
              data-studio-element="subtitle"
              dir="auto"
            >
              {s.scene.description}
            </p>
          ) : null}
        </MotionTitle>
        <MediaContent sdk={sdk} />
      </section>
    )
  }

  return (
    <section className="sp-scene" data-staff-party-scene="round">
      <ThemeMotion
        className="sp-round-copy"
        style={titleFit(s.cardTitle || s.title)}
        preset="fade"
        motionKey={`${s.questionId}:round`}
        elapsedMs={s.phaseElapsedMs}
      >
        {round !== undefined ? (
          <div className="sp-round-number" dir="ltr">
            {formatNumber(s.locale, round)}
          </div>
        ) : null}
        <p className="sp-eyebrow">{copy.round}</p>
        <QuestionTitle className="sp-round-title">
          {s.cardTitle || s.title}
        </QuestionTitle>
        <div className="sp-rule" aria-hidden="true" />
        <SceneSubtitle snapshot={s} />
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        <MediaContent sdk={sdk} />
      </ThemeMotion>
    </section>
  )
}

function Estimation({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const [value, setValue] = useState(s.estimation?.min ?? 0)
  const invalid =
    !Number.isFinite(value) ||
    !s.estimation ||
    value < s.estimation.min ||
    value > s.estimation.max

  return (
    <div className="sp-estimation">
      <EstimationInput
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) => setValue(event.currentTarget.valueAsNumber)}
      />
      <button
        type="button"
        disabled={invalid || !s.canAnswer || s.paused}
        onClick={() => sdk.submitEstimation(value)}
      >
        {s.labels.submit}
      </button>
    </div>
  )
}

type Answer = Snapshot["answers"][number]

function FolderContent({ answer }: { answer: Answer }) {
  const [failedImage, setFailedImage] = useState<string>()
  const imageVisible =
    answer.image && answer.display !== "text" && answer.image !== failedImage
  const display = imageVisible
    ? answer.display === "image"
      ? "image"
      : "both"
    : "text"

  return (
    <AnswerContent
      className="sp-answer-content"
      answerId={answer.id}
      data-display={display}
      onError={() => setFailedImage(answer.image)}
    >
      {failedImage && failedImage === answer.image ? (
        <span>{answer.label || answer.alt}</span>
      ) : undefined}
    </AnswerContent>
  )
}

function Folder({
  sdk,
  answer,
  index,
  favourite,
}: SceneProps & {
  answer: Answer
  index: number
  favourite: boolean
}) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const results = s.phase === "results"
  const correct =
    results && s.revealStage === "correct" && answer.correct === true
  const verdict = correct ? "correct" : favourite ? "favourite" : undefined
  const style = { "--sp-enter-delay": `${index * 95}ms` } as CSSProperties
  const content = (
    <>
      {results ? (
        <ResultFill className="sp-answer-fill" answerId={answer.id} />
      ) : null}
      <AnswerBadge answerId={answer.id} className="sp-answer-badge">
        {formatNumber(s.locale, index + 1)}
      </AnswerBadge>
      <FolderContent answer={answer} />
      <div className="sp-answer-outcome" aria-hidden={!results}>
        {verdict ? (
          <span className="sp-verdict" data-verdict={verdict}>
            {copy[verdict]}
          </span>
        ) : null}
        {results ? (
          <ResultMeter className="sp-answer-percent" answerId={answer.id}>
            {answer.percent === undefined
              ? null
              : formatPercent(s.locale, answer.percent)}
          </ResultMeter>
        ) : null}
      </div>
    </>
  )

  if (s.role === "player" && s.phase === "voting") {
    return (
      <AnswerButton
        className="sp-answer"
        answerId={answer.id}
        style={style}
        onClick={
          s.questionType === "multi"
            ? undefined
            : () => sdk.submitAnswer([answer.id])
        }
      >
        {content}
      </AnswerButton>
    )
  }

  return (
    <AnswerCard className="sp-answer" answerId={answer.id} style={style}>
      {content}
    </AnswerCard>
  )
}

function DeskClock({ snapshot: s }: { snapshot: Snapshot }) {
  const copy = staffPartyCopy(s.locale)

  return (
    <div className="sp-clock-slot">
      {s.phase === "results" ? (
        <span className="sp-results-label">{copy.votesIn}</span>
      ) : null}
      {s.phase === "voting" || s.phase === "voteLocked" ? (
        <div
          className="sp-timer"
          data-urgent={
            s.phase === "voting" && s.remainingMs > 0 && s.remainingMs <= 5000
          }
          data-timer-entrance={s.role !== "player"}
        >
          <Timer format={(seconds) => formatNumber(s.locale, seconds)} />
          {s.phase === "voteLocked" ? (
            <span className="sp-clock-status">{copy.votingClosed}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function StageJoin({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const labels = themeControlLabels(s.locale)
  if (s.role === "player" || !(s.joinPhoneNumber || s.joinCode || s.joinUrl)) {
    return null
  }

  return (
    <RoomJoin className="sp-join-slip" showQR={false}>
      {s.joinPhoneNumber ? (
        <bdi dir="ltr" aria-label={labels.phone}>
          {s.joinPhoneNumber}
        </bdi>
      ) : null}
      {s.joinUrl && !s.joinPhoneNumber ? (
        <a
          href={s.joinUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => {
            event.preventDefault()
            sdk.openJoinLink()
          }}
        >
          {labels.join}
        </a>
      ) : null}
      {s.joinCode ? (
        <span>
          {labels.pin} <bdi dir="ltr">{s.joinCode}</bdi>
        </span>
      ) : null}
    </RoomJoin>
  )
}

/** A picture stands beside its answers. Without one the folders use the full width. */
function QuestionLayout({
  split,
  choices,
  media,
  children,
}: {
  split: boolean
  choices: boolean
  media: ReactNode
  children: ReactNode
}) {
  return split ? (
    <div className="sp-photo-layout" data-choices={choices}>
      {media}
      {children}
    </div>
  ) : (
    <>
      {media}
      {children}
    </>
  )
}

/** The question family keeps its DOM identity through clock, lock and reveal updates. */
function QuestionScene({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const results = s.phase === "results"
  const favourites = new Set(audienceFavoriteIds(s))
  const choicesVisible = s.phase !== "question"
  const round = authoredRound(s)
  const count = responseCount(s)
  const longestLabel = Math.max(
    0,
    ...s.answers.map((answer) => Array.from(answer.label).length),
  )
  const [animateQuestion] = useState(
    s.phase === "question" && s.role !== "player",
  )
  const invitation = invitesPhoto(s)
  const picture =
    invitation ||
    Boolean(s.questionImage) ||
    s.media?.type === "image" ||
    s.media?.type === "video"
  // One size for all answers of a question, from its longest text.
  const texts = s.answers.map((answer) => answer.label)
  const answerSize = {
    "--sp-fit": fitText(
      texts,
      picture
        ? {
            width: 48,
            height: s.answers.length === 4 || s.answers.length === 2 ? 38 : 21,
            max: 11,
            min: 4.6,
          }
        : { width: 80, height: 74, max: 16.5, min: 7.5 },
    ),
    "--sp-caption-fit": fitText(
      texts,
      picture
        ? { width: 48, height: 14, max: 7, min: 4.4 }
        : { width: 82, height: 27, max: 11.5, min: 6.5 },
    ),
  } as CSSProperties

  return (
    <section
      className="sp-scene sp-question-scene"
      data-staff-party-scene={results ? "results" : "question"}
      data-question-entrance={animateQuestion}
    >
      <div className="sp-question-body">
        <div className="sp-question-heading">
          <div className="sp-question-meta">
            <ThemeElement elementId="theme:brand" className="sp-question-mark">
              {copy.themeName}
            </ThemeElement>
            {round === undefined ? null : (
              <span>
                {copy.round} {formatNumber(s.locale, round)}
              </span>
            )}
            {s.questionNumber == null ? null : (
              <span>
                {copy.question}{" "}
                <bdi>
                  {formatNumber(s.locale, s.questionNumber)}
                  {s.questionCount == null
                    ? ""
                    : ` / ${formatNumber(s.locale, s.questionCount)}`}
                </bdi>
              </span>
            )}
          </div>
          <div className="sp-question-copy">
            <QuestionTitle
              className="sp-question-title"
              style={
                {
                  "--sp-question-fit": Math.max(
                    0.62,
                    Math.min(
                      1,
                      Math.sqrt(
                        74 / Math.max(1, Array.from(s.question).length),
                      ),
                    ),
                  ).toFixed(3),
                } as CSSProperties
              }
            >
              {s.question || s.cardTitle || s.title}
            </QuestionTitle>
            <ThemeQuestionDecoration className="sp-question-decoration" />
            {s.questionNote ? (
              <p className="sp-question-note" dir="auto">
                {s.questionNote}
              </p>
            ) : null}
            <SceneSubtitle snapshot={s} />
          </div>
          <DeskClock snapshot={s} />
        </div>
        <QuestionLayout
          split={picture}
          choices={choicesVisible && s.answers.length > 0}
          media={
            picture ? (
              invitation ? (
                <AddPhoto snapshot={s} />
              ) : (
                <div className="sp-photo">
                  <MediaContent sdk={sdk} />
                </div>
              )
            ) : (
              <MediaContent sdk={sdk} />
            )
          }
        >
          {choicesVisible && s.answers.length ? (
            <div
              className="sp-answers"
              style={answerSize}
              data-studio-element="answers"
              data-stage-answer-group="theme-size"
              data-stage-result="plain"
              data-answer-count={s.answers.length}
              data-label-density={
                longestLabel > 64
                  ? "compact"
                  : longestLabel > 40
                    ? "medium"
                    : "normal"
              }
            >
              {s.answers.map((answer, index) => (
                <Folder
                  key={answer.id}
                  sdk={sdk}
                  answer={answer}
                  index={index}
                  favourite={favourites.has(answer.id)}
                />
              ))}
            </div>
          ) : null}
        </QuestionLayout>
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "multi" ? (
          <SubmitButton className="sp-submit" />
        ) : null}
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "estimation" ? (
          <Estimation sdk={sdk} key={s.questionId} />
        ) : null}
        {results && s.estimationResult ? (
          <div className="sp-estimation-result" data-studio-element="results">
            {s.estimationResult.target === undefined ? null : (
              <>
                <span>{copy.correct}</span>
                <strong>
                  {formatNumber(s.locale, s.estimationResult.target)}
                </strong>
              </>
            )}
            <span>
              {formatNumber(s.locale, s.estimationResult.guessesCount)}{" "}
              {copy.responses}
            </span>
          </div>
        ) : null}
        <div className="sp-question-foot">
          {results && count !== undefined ? (
            <span>
              {formatNumber(s.locale, count)} {copy.responses}
            </span>
          ) : null}
          <StageJoin sdk={sdk} />
        </div>
      </div>
    </section>
  )
}

// The drawers of the film hop, so words that come too early stand beside their
// plates. The host reports when they have landed on the screen; a clock cannot
// know that, because a slow computer shows the film late. Without a report the
// words still come after this time.
const podiumWithoutReportMs = 6500

function Standings({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const labels = themeControlLabels(s.locale)

  const count = s.leaders.length
  const standings = count > 43 ? "list" : count > 13 ? "side" : "podium"
  const film = staffMotion(s) === "leaderboard"
  const waiting =
    film && !s.mediaSlots?.some((slot) => slot.key === "staff-motion:landed")
  const [elapsedOnMount] = useState(s.phaseElapsedMs ?? 0)
  const title = s.cardTitle || labels.leaderboard
  const top = s.leaders.slice(0, 3)
  const rest = Math.max(0, s.leaders.length - 3)
  const listed = standings === "list" ? count : rest
  const columns =
    standings === "podium"
      ? rest > 5
        ? Math.ceil(rest / 2)
        : Math.max(3, rest)
      : standings === "side"
        ? rest > 14
          ? 2
          : 1
        : count > 75
          ? 5
          : count > 54
            ? 4
            : 3
  const style = {
    ...titleFit(title),
    "--sp-motion-delay": `${waiting ? podiumWithoutReportMs - elapsedOnMount : 0}ms`,
    "--sp-score-fit": fitText(
      top.map((leader) => labels.points(leader.score)),
      {
        width: 48,
        height: 9,
        max: 8.4,
        min: 4.5,
      },
    ),
    "--sp-rest-columns": columns,
    "--sp-rest-rows": Math.max(1, Math.ceil(listed / columns)),
  } as CSSProperties

  return (
    <section
      className={s.leaders.length ? "sp-podium-scene" : "sp-scene"}
      data-staff-party-scene="leaderboard"
      data-film={film}
      data-waiting={waiting}
      data-podium={Math.min(3, count)}
      data-standings={standings}
      style={style}
    >
      <div className={s.leaders.length ? "sp-podium-head" : "sp-leader-wrap"}>
        <QuestionTitle className="sp-section-title">{title}</QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.leaders.length ? null : <p>{copy.noStandings}</p>}
      </div>
      {s.leaders.length ? (
        <Leaderboard className="sp-leaderboard">
          {(leader) => (
            <>
              <span className="sp-rank">
                {formatNumber(s.locale, leader.rank)}
              </span>
              <bdi
                className="sp-leader-name"
                style={
                  {
                    "--sp-name-fit": fitText([leader.label], {
                      width: 72,
                      height: 27,
                      max: 14,
                      min: 5.5,
                    }),
                    "--sp-row-fit": Math.max(
                      0.68,
                      Math.min(1, 14 / Math.max(1, leader.label.length)),
                    ),
                  } as CSSProperties
                }
              >
                {leader.label}
              </bdi>
              <span className="sp-score">
                {standings === "podium" ||
                (standings === "side" && leader.rank <= 3)
                  ? labels.points(leader.score)
                  : formatNumber(s.locale, leader.score)}
              </span>
            </>
          )}
        </Leaderboard>
      ) : null}
    </section>
  )
}

function Winner({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const winners = confirmedWinners(s)

  return (
    <section className="sp-scene" data-staff-party-scene="winner">
      <ThemeMotion
        className="sp-confetti-layer"
        preset="fade"
        durationMs={1200}
        motionKey={`${s.questionId}:confetti`}
        elapsedMs={s.phaseElapsedMs}
      >
        <OriginalConfetti />
      </ThemeMotion>
      <ThemeMotion
        className="sp-winner-copy"
        preset="fade"
        motionKey={`${s.questionId}:winner`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="sp-eyebrow">
          {winners.length > 1 ? copy.winners : copy.winner}
        </p>
        <ThemeElement elementId="theme:trophy" className="sp-trophy">
          <OriginalTrophy />
        </ThemeElement>
        <div className="sp-winners" data-studio-element="leaderboard">
          {winners.map((winner, index) => (
            <div className="sp-winner" key={`${winner.rank}:${index}`}>
              <h1 className="sp-winner-name" dir="auto">
                {winner.label}
              </h1>
              <p className="sp-winning-score">{labels.points(winner.score)}</p>
            </div>
          ))}
        </div>
      </ThemeMotion>
    </section>
  )
}

function Closing({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)

  if (staffMotion(s) === "outro") {
    return <div className="sp-scene" data-staff-party-scene="closing" />
  }

  return (
    <section className="sp-scene sp-closing" data-staff-party-scene="closing">
      <ThemeMotion
        className="sp-closing-copy"
        preset="fade"
        motionKey={`${s.questionId}:closing`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="sp-eyebrow">{copy.wrap}</p>
        <QuestionTitle className="sp-closing-title">
          {s.cardTitle || s.title || copy.closing}
        </QuestionTitle>
        <div className="sp-rule" aria-hidden="true" />
        <SceneSubtitle snapshot={s} />
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        {s.personalSummary ? (
          <p dir="auto">{s.personalSummary.message}</p>
        ) : null}
        <MediaContent sdk={sdk} />
      </ThemeMotion>
    </section>
  )
}

/** Other supported cards retain their real authored content and native media slots. */
function Content({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const labels = themeControlLabels(s.locale)

  return (
    <section className="sp-scene" data-staff-party-scene="content">
      <div className="sp-content">
        <QuestionTitle className="sp-section-title">
          {s.cardTitle || s.title || s.labels.results}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        {s.cardKind === "countdown" ? (
          <div className="sp-countdown">
            <Timer format={(seconds) => formatNumber(s.locale, seconds)} />
          </div>
        ) : null}
        <MediaContent sdk={sdk} />
        {s.personalResult ? (
          <div className="sp-personal-result" data-studio-element="results">
            <strong>{labels.points(s.personalResult.points)}</strong>
            <span>{labels.rank(s.personalResult.rank)}</span>
          </div>
        ) : null}
        {s.personalSummary ? <p>{s.personalSummary.message}</p> : null}
        {s.answerRecap ? (
          <div className="sp-recap">
            {s.answerRecap.items.map((item) => (
              <article key={item.questionId}>
                <h2>
                  {formatNumber(s.locale, item.questionNumber)}.{" "}
                  {item.questionText}
                </h2>
                {item.winningOptions.map((option, index) => (
                  <p key={index}>
                    {option.label}
                    {s.answerRecap?.showCounts
                      ? ` · ${formatNumber(s.locale, option.count)}`
                      : ""}
                    {s.answerRecap?.showPercentages
                      ? ` · ${formatPercent(s.locale, option.percentage)}`
                      : ""}
                  </p>
                ))}
              </article>
            ))}
          </div>
        ) : null}
        {s.scene?.recapItems ? (
          <div className="sp-recap">
            {s.scene.recapItems.map((item, index) => (
              <article key={index}>
                {item.image ? <img src={item.image} alt="" /> : null}
                <p>{item.label}</p>
              </article>
            ))}
          </div>
        ) : null}
        {s.fullShow ? (
          <div className="sp-recap">
            {(s.fullShow.winners ?? s.fullShow.contestants ?? []).map(
              (item, index) => (
                <article key={index}>
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.alt ?? ""} />
                  ) : null}
                  <h2>{item.title}</h2>
                </article>
              ),
            )}
          </div>
        ) : null}
        {s.fullShow?.tieCandidates?.length ? (
          <StoryTieChoices className="sp-story-choices" />
        ) : null}
        {s.teams ? (
          <div className="sp-recap">
            {s.teams.map((team) => (
              <article key={team.id}>
                <bdi>{team.label}</bdi>
                <strong>{labels.points(team.score)}</strong>
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  )
}

export default function StaffParty(sdk: ThemeSDK) {
  const s = sdk.snapshot
  const scene = staffPartyScene(s)
  const motion = staffMotion(s)
  const customBackground = Boolean(
    s.backgroundImage &&
    s.backgroundImage !== sdk.asset("shared/art/backdrop.webp"),
  )

  return (
    <ThemeStage
      className="sp-stage"
      background={false}
      data-staff-party-version="1.3.0"
      data-sp-scene={scene}
      data-sp-motion={motion}
      data-sp-role={s.role}
      data-sp-still={stillPreview(s) || undefined}
    >
      <div
        className="sp-frame"
        style={
          {
            "--sp-folder-red": `url("${sdk.asset("shared/art/folder-red.webp")}")`,
            "--sp-folder-blue": `url("${sdk.asset("shared/art/folder-blue.webp")}")`,
            "--sp-desk-timer": `url("${sdk.asset("shared/art/desk-timer.webp")}")`,
            "--sp-podium-yellow": `url("${sdk.asset("shared/art/podium-yellow.webp")}")`,
            "--sp-podium-blue": `url("${sdk.asset("shared/art/podium-blue.webp")}")`,
            "--sp-podium-red": `url("${sdk.asset("shared/art/podium-red.webp")}")`,
          } as CSSProperties
        }
      >
        {!motion && (
          <img
            alt=""
            aria-hidden="true"
            className="sp-room-background"
            data-studio-element="background"
            src={sdk.asset("shared/art/backdrop.webp")}
            fetchPriority="high"
          />
        )}
        {customBackground && !motion ? (
          <ThemeBackground className="sp-custom-background" />
        ) : null}
        {(() => {
          if (scene === "opening") {
            return <Opening sdk={sdk} key={s.questionId} />
          }

          if (scene === "lobby") {
            return <Lobby sdk={sdk} />
          }

          if (scene === "round") {
            return <Round sdk={sdk} key={s.questionId} />
          }

          if (scene === "question" || scene === "results") {
            return <QuestionScene sdk={sdk} key={s.questionId} />
          }

          if (scene === "leaderboard") {
            return <Standings sdk={sdk} key={s.questionId} />
          }

          if (scene === "winner") {
            return <Winner sdk={sdk} />
          }

          if (scene === "closing") {
            return <Closing sdk={sdk} />
          }

          return <Content sdk={sdk} />
        })()}
        <ThemeDecorations />
      </div>
    </ThemeStage>
  )
}
