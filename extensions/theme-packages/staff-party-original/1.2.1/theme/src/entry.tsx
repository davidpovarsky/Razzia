import React, { useState, type CSSProperties } from "react"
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
import { OriginalConfetti, OriginalTrophy } from "./original-artwork"
import { connectedPlayerCountLabel, staffPartyCopy } from "./messages"
import {
  authoredRound,
  audienceFavoriteIds,
  confirmedWinners,
  displayRoster,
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

function staffMotion(snapshot: Snapshot) {
  return snapshot.mediaSlots
    ?.find((slot) => /^staff-motion:(opening|round|leaderboard|outro)$/u.test(slot.key))
    ?.key.slice("staff-motion:".length)
}

/** Long titles use smaller type, so that all of the title stays on the screen. */
function titleFit(title: string): CSSProperties {
  const fit = Math.max(0.42, Math.min(1, Math.sqrt(36 / Math.max(1, title.length))))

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
      style={{
        ...titleFit(title),
        "--sp-motion-delay": `${Math.max(0, delayMs - initialElapsedMs)}ms`,
      } as CSSProperties}
    >
      {children}
    </div>
  )
}

// The Tadazz logo opens the game only; every later scene leaves it out.
function Brand({ sdk }: SceneProps) {
  return (
    <ThemeElement
      elementId="theme:brand"
      className="sp-brand"
    >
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

function Opening({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const title = s.cardTitle || s.title || copy.themeName

  if (staffMotion(s) === "opening") {
    return (
      <section className="sp-scene sp-motion-scene" data-staff-party-scene="opening">
        <MotionTitle title={title} snapshot={s} delayMs={2100}>
          <QuestionTitle className="sp-opening-motion-title">{title}</QuestionTitle>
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
  const roster = displayRoster(s)
  const publicCount = s.roster?.filter((player) => player.connected).length
  const extraNumbers = secondaryJoinNumbers(s)

  return (
    <section className="sp-scene" data-staff-party-scene="lobby">
      <div className="sp-lobby-grid">
        <ThemeElement elementId="theme:brand" className="sp-lobby-mark">
          {s.title && /staff party|מסיבת צוות/iu.test(s.title) ? null : (
            <p className="sp-eyebrow">{copy.staffParty}</p>
          )}
          <QuestionTitle className="sp-lobby-title">
            {s.title || copy.themeName}
          </QuestionTitle>
          <SceneSubtitle snapshot={s} />
        </ThemeElement>
        <div className="sp-join-block">
          <h2 className="sp-section-title">{copy.howToJoin}</h2>
          <RoomJoin
            className="sp-room-join"
            showQR={s.lobby?.showQr !== false && s.lobby?.joinMode !== "phone-only"}
            qrSize={148}
          />
          {extraNumbers.length ? (
            <div className="sp-extra-phones" aria-label={labels.phone}>
              {extraNumbers.map((number) => (
                <bdi dir="ltr" key={number}>
                  {number}
                </bdi>
              ))}
            </div>
          ) : null}
          <aside className="sp-players-panel" aria-label={copy.joining}>
            {publicCount !== undefined ? (
              <p className="sp-player-count">
                <strong>{formatNumber(s.locale, publicCount)}</strong>{" "}
                {connectedPlayerCountLabel(s.locale, publicCount)}
              </p>
            ) : null}
            {roster?.length ? (
              <ul className="sp-players" tabIndex={0}>
                {roster.map((player) => (
                  <li
                    key={player.id}
                    data-connected={player.connected ? "true" : "false"}
                  >
                    <i aria-hidden="true">
                      {Array.from(player.label.trim())[0] || "•"}
                    </i>
                    <bdi>{player.label}</bdi>
                    <span
                      className="sp-connection"
                      role="img"
                      aria-label={
                        player.connected ? copy.connected : copy.disconnected
                      }
                    >
                      {player.connected ? "✓" : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {publicCount === undefined || publicCount === 0 ? (
              <p className="sp-waiting">
                <i aria-hidden="true" />
                {s.labels.waiting}
              </p>
            ) : null}
          </aside>
        </div>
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
      <section className="sp-scene sp-motion-scene" data-staff-party-scene="round">
        <MotionTitle title={s.cardTitle ?? ""} snapshot={s} delayMs={2400}>
          {round === undefined ? null : (
            <span className="sp-motion-round-tag">{copy.round} {formatNumber(s.locale, round)}</span>
          )}
          <QuestionTitle className="sp-round-motion-title">{s.cardTitle}</QuestionTitle>
          {s.scene?.subtitle ? <SceneSubtitle snapshot={s} /> : s.scene?.description ? (
            <p className="sp-subtitle" data-studio-element="subtitle" dir="auto">{s.scene.description}</p>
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
  const imageVisible = answer.image && answer.display !== "text" && answer.image !== failedImage
  const display = imageVisible ? (answer.display === "image" ? "image" : "both") : "text"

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

function Folder({ sdk, answer, index, favourite }: SceneProps & {
  answer: Answer
  index: number
  favourite: boolean
}) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const results = s.phase === "results"
  const correct = results && s.revealStage === "correct" && answer.correct === true
  const verdict = correct ? "correct" : favourite ? "favourite" : undefined
  const style = { "--sp-enter-delay": `${index * 95}ms` } as CSSProperties
  const content = (
    <>
      {results ? <ResultFill className="sp-answer-fill" answerId={answer.id} /> : null}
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
            {answer.percent === undefined ? null : formatPercent(s.locale, answer.percent)}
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
        onClick={s.questionType === "multi" ? undefined : () => sdk.submitAnswer([answer.id])}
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
          data-urgent={s.phase === "voting" && s.remainingMs > 0 && s.remainingMs <= 5000}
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
        <bdi dir="ltr" aria-label={labels.phone}>{s.joinPhoneNumber}</bdi>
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
        <span>{labels.pin} <bdi dir="ltr">{s.joinCode}</bdi></span>
      ) : null}
    </RoomJoin>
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
  const longestLabel = Math.max(0, ...s.answers.map((answer) => Array.from(answer.label).length))
  const [animateQuestion] = useState(s.phase === "question" && s.role !== "player")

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
            {round === undefined ? null :
              <span>{copy.round} {formatNumber(s.locale, round)}</span>
            }
            {s.questionNumber == null ? null : (
              <span>
                {copy.question}{" "}
                <bdi>{formatNumber(s.locale, s.questionNumber)}{
                  s.questionCount == null ? "" : ` / ${formatNumber(s.locale, s.questionCount)}`
                }</bdi>
              </span>
            )}
          </div>
          <div className="sp-question-copy">
            <QuestionTitle className="sp-question-title">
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
        <MediaContent sdk={sdk} />
        {choicesVisible && s.answers.length ? (
          <div
            className="sp-answers"
            data-studio-element="answers"
            data-answer-count={s.answers.length}
            data-label-density={longestLabel > 64 ? "compact" : longestLabel > 40 ? "medium" : "normal"}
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
            <span>{formatNumber(s.locale, count)} {copy.responses}</span>
          ) : null}
          <StageJoin sdk={sdk} />
        </div>
      </div>
    </section>
  )
}

function Standings({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const labels = themeControlLabels(s.locale)

  const podium = staffMotion(s) === "leaderboard" && s.leaders.length === 3
  const [elapsedOnMount] = useState(s.phaseElapsedMs ?? 0)

  return (
    <section
      className="sp-scene"
      data-staff-party-scene="leaderboard"
      data-staff-podium={podium}
      style={{ "--sp-motion-delay": `${Math.max(0, 2450 - elapsedOnMount)}ms` } as CSSProperties}
    >
      <div className="sp-leader-wrap">
        <QuestionTitle className="sp-section-title">
          {s.cardTitle || labels.leaderboard}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.leaders.length ? (
          <Leaderboard className="sp-leaderboard" tabIndex={0}>
            {(leader) => (
              <>
                <span className="sp-rank">
                  {formatNumber(s.locale, leader.rank)}
                </span>
                <bdi className="sp-leader-name">{leader.label}</bdi>
                <span className="sp-score">{labels.points(leader.score)}</span>
              </>
            )}
          </Leaderboard>
        ) : (
          <p>{copy.noStandings}</p>
        )}
      </div>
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
      data-staff-party-version="1.2.1"
      data-sp-scene={scene}
      data-sp-motion={motion}
      data-sp-role={s.role}
    >
      <div
        className="sp-frame"
        style={{
          "--sp-folder-red": `url("${sdk.asset("shared/art/folder-red.webp")}")`,
          "--sp-folder-blue": `url("${sdk.asset("shared/art/folder-blue.webp")}")`,
          "--sp-desk-timer": `url("${sdk.asset("shared/art/desk-timer.webp")}")`,
        } as CSSProperties}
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
