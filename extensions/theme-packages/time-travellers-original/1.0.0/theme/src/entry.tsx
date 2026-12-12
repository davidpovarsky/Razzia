import React, { useState, type ReactNode } from "react"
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
import {
  OriginalArtwork,
  OriginalConfetti,
  OriginalTrophy,
} from "./original-artwork"
import { connectedPlayerCountLabel, themeCopy } from "./messages"
import {
  audienceFavorites,
  authoredRound,
  confirmedWinners,
  displayRoster,
  formatNumber,
  formatPercent,
  originalScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "./scene-model"
import { OriginalTimeCover } from "./original-cover"
import "./style.css"

interface SceneProps {
  sdk: ThemeSDK
}

function Brand({ sdk, large = false }: SceneProps & { large?: boolean }) {
  return (
    <ThemeElement
      elementId="theme:brand"
      className={large ? "tt-brand tt-brand-large" : "tt-brand"}
    >
      <img src={sdk.asset("shared/art/tadazz-logo.webp")} alt="Tadazz" />
    </ThemeElement>
  )
}

function Header({ sdk, badge }: SceneProps & { badge?: ReactNode }) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)

  return (
    <header className="tt-header">
      <Brand sdk={sdk} />
      <div className="tt-showmark" dir="auto">
        {s.phase === "lobby" ? s.title || copy.themeName : copy.themeName}
      </div>
      <div className="tt-progress">{badge}</div>
    </header>
  )
}

function SceneSubtitle({ snapshot }: { snapshot: Snapshot }) {
  return snapshot.scene?.subtitle ? (
    <p className="tt-subtitle" data-studio-element="subtitle" dir="auto">
      {snapshot.scene.subtitle}
    </p>
  ) : null
}

function MediaContent({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const extra = (s.mediaSlots ?? []).filter(
    (media) =>
      media.key !== s.media?.key &&
      media.key !== s.presentation?.questionDecoration?.lottieKey,
  )

  return (
    <>
      {(() => {
        if (s.questionImage) {
          return (
            <img
              className="tt-question-image"
              data-studio-element="media"
              src={s.questionImage}
              alt={s.questionImageAlt ?? s.question}
            />
          )
        }

        if (s.media) {
          return <ThemeMedia className="tt-media" />
        }

        return null
      })()}
      {extra.length ? (
        <div className="tt-media-slots">
          {extra.map((media) => (
            <ThemeMedia
              className="tt-media"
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
  return <OriginalTimeCover sdk={sdk} />
}

function Lobby({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const roster = displayRoster(s)
  const publicCount = s.roster?.filter((player) => player.connected).length
  const extraNumbers = secondaryJoinNumbers(s)

  return (
    <section className="tt-scene" data-time-travellers-scene="lobby">
      <Header sdk={sdk} badge={copy.lobby} />
      <div className="tt-lobby-grid">
        <div className="tt-join-block">
          <p className="tt-eyebrow">{copy.invited}</p>
          <QuestionTitle className="tt-section-title">
            {s.title || copy.themeName}
          </QuestionTitle>
          {s.joinCode ? <p className="tt-join-label">{labels.pin}</p> : null}
          <RoomJoin
            className="tt-room-join"
            showQR={s.lobby?.showQr !== false}
            qrSize={148}
          />
          {extraNumbers.length ? (
            <div className="tt-extra-phones" aria-label={labels.phone}>
              {extraNumbers.map((number) => (
                <bdi dir="ltr" key={number}>
                  {number}
                </bdi>
              ))}
            </div>
          ) : null}
          <SceneSubtitle snapshot={s} />
        </div>
        <aside className="tt-players-panel" aria-label={copy.joining}>
          <p className="tt-eyebrow">{copy.joining}</p>
          {publicCount !== undefined ? (
            <p className="tt-player-count">
              <strong>{formatNumber(s.locale, publicCount)}</strong>{" "}
              {connectedPlayerCountLabel(s.locale, publicCount)}
            </p>
          ) : null}
          {roster ? (
            <ul className="tt-players" tabIndex={0}>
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
                    className="tt-connection"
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
          <p className="tt-waiting">
            <i aria-hidden="true" />
            {s.labels.waiting}
          </p>
        </aside>
      </div>
      <MediaContent sdk={sdk} />
    </section>
  )
}

function Round({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  const round = authoredRound(s)

  return (
    <section className="tt-scene" data-time-travellers-scene="round">
      <Header sdk={sdk} />
      <ThemeMotion
        className="tt-round-copy"
        preset="fade"
        motionKey={`${s.questionId}:round`}
        elapsedMs={s.phaseElapsedMs}
      >
        {round !== undefined ? (
          <div className="tt-round-number" dir="ltr">
            {formatNumber(s.locale, round)}
          </div>
        ) : null}
        <p className="tt-eyebrow">{copy.round}</p>
        <QuestionTitle className="tt-round-title">
          {s.cardTitle || s.title}
        </QuestionTitle>
        <div className="tt-rule" aria-hidden="true" />
        <p className="tt-round-ready" data-studio-element="subtitle" dir="auto">
          {s.scene?.subtitle || copy.ready}
        </p>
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
    <div className="tt-estimation">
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

function AnswerResultRow({ sdk, answerId }: SceneProps & { answerId: string }) {
  const s = sdk.snapshot
  const copy = themeCopy(s.locale)
  const answer = s.answers.find((candidate) => candidate.id === answerId)
  const results = s.phase === "results"
  const correct =
    results &&
    answer?.correct === true &&
    s.revealStage !== "pending" &&
    s.revealStage !== "audience"
  const favorite = audienceFavorites(s).includes(answerId)

  return (
    <div className="tt-answer-results" aria-hidden={results ? undefined : true}>
      {results && answer ? (
        <ResultMeter className="tt-answer-percent" answerId={answerId}>
          {answer.percent === undefined
            ? null
            : formatPercent(s.locale, answer.percent)}
        </ResultMeter>
      ) : null}
      {correct || favorite ? (
        <span
          className="tt-verdict"
          data-verdict={correct ? "correct" : "favorite"}
        >
          {correct ? copy.correct : copy.favorite}
        </span>
      ) : null}
    </div>
  )
}

/** The question family keeps its DOM identity through clock, lock and reveal updates. */
function QuestionScene({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const results = s.phase === "results"
  const choicesVisible = s.phase !== "question"
  const round = authoredRound(s)
  const count = responseCount(s)
  const questionCountSuffix = (questionCount: number | null | undefined) => {
    if (questionCount === null || questionCount === undefined) {
      return ""
    }

    return ` / ${formatNumber(s.locale, questionCount)}`
  }

  const progress =
    s.questionNumber === undefined ? undefined : (
      <>
        {copy.question}{" "}
        <bdi>
          {formatNumber(s.locale, s.questionNumber)}
          {questionCountSuffix(s.questionCount)}
        </bdi>
      </>
    )

  return (
    <section
      className="tt-scene tt-question-scene"
      data-time-travellers-scene={results ? "results" : "question"}
    >
      <Header sdk={sdk} badge={progress} />
      <div className="tt-question-body">
        <div className="tt-question-meta">
          <span>
            {round === undefined
              ? ""
              : `${copy.round} ${formatNumber(s.locale, round)}`}
          </span>
          {(() => {
            if (s.phase === "voting" || s.phase === "voteLocked") {
              return (
                <div className="tt-timer">
                  <Timer
                    format={(seconds) => formatNumber(s.locale, seconds)}
                  />
                  <span>{labels.time}</span>
                </div>
              )
            }

            if (results) {
              return (
                <span className="tt-results-label">{s.labels.results}</span>
              )
            }

            return null
          })()}
        </div>
        <QuestionTitle className="tt-question-title">
          {s.question || s.cardTitle || s.title}
        </QuestionTitle>
        <ThemeQuestionDecoration className="tt-question-decoration" />
        {s.questionNote ? (
          <p className="tt-question-note" dir="auto">
            {s.questionNote}
          </p>
        ) : null}
        <SceneSubtitle snapshot={s} />
        <MediaContent sdk={sdk} />
        {choicesVisible && s.answers.length ? (
          <div
            className="tt-answers"
            data-studio-element="answers"
            data-answer-count={s.answers.length}
          >
            {s.answers.map((answer) => {
              const content = (
                <>
                  <AnswerBadge
                    answerId={answer.id}
                    className="tt-answer-badge"
                  />
                  <AnswerContent
                    answerId={answer.id}
                    className="tt-answer-content"
                  />
                  <AnswerResultRow sdk={sdk} answerId={answer.id} />
                </>
              )

              return s.role === "player" && s.phase === "voting" ? (
                <AnswerButton
                  key={answer.id}
                  className="tt-answer"
                  answerId={answer.id}
                  data-answer-display={answer.display ?? "text"}
                  onClick={
                    s.questionType === "multi"
                      ? undefined
                      : () => sdk.submitAnswer([answer.id])
                  }
                >
                  {content}
                </AnswerButton>
              ) : (
                <AnswerCard
                  key={answer.id}
                  className="tt-answer"
                  answerId={answer.id}
                  data-answer-display={answer.display ?? "text"}
                >
                  {results ? (
                    <ResultFill
                      answerId={answer.id}
                      className="tt-answer-fill"
                    />
                  ) : null}
                  {content}
                </AnswerCard>
              )
            })}
          </div>
        ) : null}
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "multi" ? (
          <SubmitButton className="tt-submit" />
        ) : null}
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "estimation" ? (
          <Estimation sdk={sdk} key={s.questionId} />
        ) : null}
        {results && s.estimationResult ? (
          <div className="tt-estimation-result" data-studio-element="results">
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
        <p className="tt-question-foot">
          {(() => {
            if (results) {
              return (
                <>
                  {count === undefined
                    ? null
                    : `${formatNumber(s.locale, count)} ${copy.responses} · `}
                  {copy.votingClosed}
                </>
              )
            }

            if (s.phase === "voting") {
              return copy.answerPrompt
            }

            return s.labels.waiting
          })()}
        </p>
      </div>
    </section>
  )
}

function Standings({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  const labels = themeControlLabels(s.locale)

  return (
    <section className="tt-scene" data-time-travellers-scene="leaderboard">
      <Header sdk={sdk} />
      <div className="tt-leader-wrap">
        <p className="tt-eyebrow">{copy.scoresIn}</p>
        <QuestionTitle className="tt-section-title">
          {s.cardTitle || labels.leaderboard}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.leaders.length ? (
          <Leaderboard className="tt-leaderboard" tabIndex={0}>
            {(leader) => (
              <>
                <span className="tt-rank">
                  {formatNumber(s.locale, leader.rank)}
                </span>
                <bdi className="tt-leader-name">{leader.label}</bdi>
                <span className="tt-score">{labels.points(leader.score)}</span>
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
  const copy = themeCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const winners = confirmedWinners(s)

  return (
    <section className="tt-scene" data-time-travellers-scene="winner">
      <ThemeMotion
        className="tt-confetti-layer"
        preset="fade"
        durationMs={1200}
        motionKey={`${s.questionId}:confetti`}
        elapsedMs={s.phaseElapsedMs}
      >
        <OriginalConfetti />
      </ThemeMotion>
      <Header sdk={sdk} />
      <ThemeMotion
        className="tt-winner-copy"
        preset="fade"
        motionKey={`${s.questionId}:winner`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="tt-eyebrow">
          {winners.length > 1 ? copy.winners : copy.winner}
        </p>
        <ThemeElement elementId="theme:trophy" className="tt-trophy">
          <OriginalTrophy />
        </ThemeElement>
        <div className="tt-winners" data-studio-element="leaderboard">
          {winners.map((winner, index) => (
            <div className="tt-winner" key={`${winner.rank}:${index}`}>
              <h1 className="tt-winner-name" dir="auto">
                {winner.label}
              </h1>
              <p className="tt-winning-score">{labels.points(winner.score)}</p>
            </div>
          ))}
        </div>
        <p className="tt-winner-ribbon">{copy.congratulations}</p>
      </ThemeMotion>
    </section>
  )
}

function Closing({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)

  return (
    <section
      className="tt-scene tt-closing"
      data-time-travellers-scene="closing"
    >
      <Brand sdk={sdk} />
      <ThemeMotion
        className="tt-closing-copy"
        preset="fade"
        motionKey={`${s.questionId}:closing`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="tt-eyebrow">{copy.wrap}</p>
        <QuestionTitle className="tt-closing-title">
          {s.cardTitle || copy.closing}
        </QuestionTitle>
        <div className="tt-rule" aria-hidden="true" />
        <p
          className="tt-closing-thanks"
          data-studio-element="subtitle"
          dir="auto"
        >
          {s.scene?.subtitle || copy.thanks}
        </p>
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        {s.personalSummary ? (
          <p dir="auto">{s.personalSummary.message}</p>
        ) : null}
        <Brand sdk={sdk} large />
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
    <section className="tt-scene" data-time-travellers-scene="content">
      <Header sdk={sdk} />
      <div className="tt-content">
        <QuestionTitle className="tt-section-title">
          {s.cardTitle || s.title || s.labels.results}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        {s.cardKind === "countdown" ? (
          <div className="tt-countdown">
            <Timer format={(seconds) => formatNumber(s.locale, seconds)} />
          </div>
        ) : null}
        <MediaContent sdk={sdk} />
        {s.personalResult ? (
          <div className="tt-personal-result" data-studio-element="results">
            <strong>{labels.points(s.personalResult.points)}</strong>
            <span>{labels.rank(s.personalResult.rank)}</span>
          </div>
        ) : null}
        {s.personalSummary ? <p>{s.personalSummary.message}</p> : null}
        {s.answerRecap ? (
          <div className="tt-recap">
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
          <div className="tt-recap">
            {s.scene.recapItems.map((item, index) => (
              <article key={index}>
                {item.image ? <img src={item.image} alt="" /> : null}
                <p>{item.label}</p>
              </article>
            ))}
          </div>
        ) : null}
        {s.fullShow ? (
          <div className="tt-recap">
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
          <StoryTieChoices className="tt-story-choices" />
        ) : null}
        {s.teams ? (
          <div className="tt-recap">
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

export default function TimeTravellers(sdk: ThemeSDK) {
  const s = sdk.snapshot
  const scene = originalScene(s)
  const customBackground = Boolean(
    s.backgroundImage &&
    s.backgroundImage !== sdk.asset("shared/art/backdrop.png"),
  )

  return (
    <ThemeStage
      className="tt-stage"
      background={false}
      data-time-travellers-version="1.0.0"
      data-tt-scene={scene}
      data-tt-role={s.role}
    >
      <div className="tt-frame">
        <div className="tt-art-layer" aria-hidden="true">
          <OriginalArtwork scene={scene} />
        </div>
        {customBackground ? (
          <ThemeBackground className="tt-custom-background" />
        ) : null}
        <div className="tt-shade" aria-hidden="true" />
        {(() => {
          if (scene === "opening") {
            return <Opening sdk={sdk} />
          }

          if (scene === "lobby") {
            return <Lobby sdk={sdk} />
          }

          if (scene === "round") {
            return <Round sdk={sdk} />
          }

          if (scene === "question" || scene === "results") {
            return <QuestionScene sdk={sdk} key={s.questionId} />
          }

          if (scene === "leaderboard") {
            return <Standings sdk={sdk} />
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
