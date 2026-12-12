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
import { connectedPlayerCountLabel, numberQuestCopy } from "./messages"
import {
  authoredRound,
  audienceFavoriteIds,
  confirmedWinners,
  displayRoster,
  formatNumber,
  formatPercent,
  numberQuestScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "./scene-model"
import "./style.css"

interface SceneProps {
  sdk: ThemeSDK
}

function Brand({ sdk, large = false }: SceneProps & { large?: boolean }) {
  return (
    <ThemeElement
      elementId="theme:brand"
      className={large ? "nq-brand nq-brand-large" : "nq-brand"}
    >
      <img src={sdk.asset("shared/art/tadazz-logo.webp")} alt="Tadazz" />
    </ThemeElement>
  )
}

function Header({ sdk, badge }: SceneProps & { badge?: ReactNode }) {
  const { snapshot: s } = sdk
  const copy = numberQuestCopy(s.locale)

  return (
    <header className="nq-header">
      <Brand sdk={sdk} />
      <div className="nq-showmark" dir="auto">
        {s.phase === "lobby" ? s.title || copy.themeName : copy.themeName}
      </div>
      <div className="nq-progress">{badge}</div>
    </header>
  )
}

function SceneSubtitle({ snapshot }: { snapshot: Snapshot }) {
  return snapshot.scene?.subtitle ? (
    <p className="nq-subtitle" data-studio-element="subtitle" dir="auto">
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
              className="nq-question-image"
              data-studio-element="media"
              src={s.questionImage}
              alt={s.questionImageAlt ?? s.question}
            />
          )
        }

        if (s.media) {
          return <ThemeMedia className="nq-media" />
        }

        return null
      })()}
      {extra.length ? (
        <div className="nq-media-slots">
          {extra.map((media) => (
            <ThemeMedia
              className="nq-media"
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
  const copy = numberQuestCopy(s.locale)
  const title = s.cardTitle || s.title || copy.themeName
  const defaultTitle = /^(number\s+quest|מסע\s+המספרים)$/iu.test(title.trim())
  const subtitle = s.scene?.subtitle
  const authoredCopy = !defaultTitle || Boolean(subtitle)

  return (
    <section
      className="nq-opening nq-scene"
      data-number-quest-scene="opening"
      data-authored-copy={authoredCopy ? "true" : "false"}
    >
      <ThemeMotion
        className="nq-opening-artwork"
        preset="fade"
        motionKey={`${s.questionId}:opening`}
        elapsedMs={s.phaseElapsedMs}
      >
        <img
          className="nq-original-poster"
          data-number-quest-original-poster="true"
          src={sdk.asset("shared/art/poster.png")}
          width={1280}
          height={720}
          alt=""
        />
      </ThemeMotion>
      <div className={authoredCopy ? "nq-opening-authored-copy" : undefined}>
        <QuestionTitle
          className={
            defaultTitle
              ? "nq-opening-accessible-title"
              : "nq-opening-authored-title"
          }
        >
          {title}
        </QuestionTitle>
        {subtitle ? (
          <p
            className="nq-opening-authored-subtitle"
            data-studio-element="subtitle"
            dir="auto"
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      <MediaContent sdk={sdk} />
    </section>
  )
}

function Lobby({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = numberQuestCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const roster = displayRoster(s)
  const publicCount = s.roster?.filter((player) => player.connected).length
  const extraNumbers = secondaryJoinNumbers(s)

  return (
    <section className="nq-scene" data-number-quest-scene="lobby">
      <Header sdk={sdk} badge={copy.lobby} />
      <div className="nq-lobby-grid">
        <div className="nq-join-block">
          <p className="nq-eyebrow">{copy.invited}</p>
          <QuestionTitle className="nq-section-title">
            {s.title || copy.themeName}
          </QuestionTitle>
          {s.joinCode ? <p className="nq-join-label">{labels.pin}</p> : null}
          <RoomJoin
            className="nq-room-join"
            showQR={s.lobby?.showQr !== false}
            qrSize={148}
          />
          {extraNumbers.length ? (
            <div className="nq-extra-phones" aria-label={labels.phone}>
              {extraNumbers.map((number) => (
                <bdi dir="ltr" key={number}>
                  {number}
                </bdi>
              ))}
            </div>
          ) : null}
          <SceneSubtitle snapshot={s} />
        </div>
        <aside className="nq-players-panel" aria-label={copy.joining}>
          <p className="nq-eyebrow">{copy.joining}</p>
          {publicCount !== undefined ? (
            <p className="nq-player-count">
              <strong>{formatNumber(s.locale, publicCount)}</strong>{" "}
              {connectedPlayerCountLabel(s.locale, publicCount)}
            </p>
          ) : null}
          {roster ? (
            <ul className="nq-players" tabIndex={0}>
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
                    className="nq-connection"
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
          <p className="nq-waiting">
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
  const copy = numberQuestCopy(s.locale)
  const round = authoredRound(s)

  return (
    <section className="nq-scene" data-number-quest-scene="round">
      <Header sdk={sdk} />
      <ThemeMotion
        className="nq-round-copy"
        preset="fade"
        motionKey={`${s.questionId}:round`}
        elapsedMs={s.phaseElapsedMs}
      >
        {round !== undefined ? (
          <div className="nq-round-number" dir="ltr">
            {formatNumber(s.locale, round)}
          </div>
        ) : null}
        <p className="nq-eyebrow">{copy.round}</p>
        <QuestionTitle className="nq-round-title">
          {s.cardTitle || s.title}
        </QuestionTitle>
        <div className="nq-rule" aria-hidden="true" />
        <p className="nq-round-ready" data-studio-element="subtitle" dir="auto">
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
    <div className="nq-estimation">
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

/** The question family keeps its DOM identity through clock, lock and reveal updates. */
function QuestionScene({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = numberQuestCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const results = s.phase === "results"
  const favoriteIds = audienceFavoriteIds(s)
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
      className="nq-scene nq-question-scene"
      data-number-quest-scene={results ? "results" : "question"}
    >
      <Header sdk={sdk} badge={progress} />
      <div className="nq-question-body">
        <div className="nq-question-meta">
          <span>
            {round === undefined
              ? ""
              : `${copy.round} ${formatNumber(s.locale, round)}`}
          </span>
          {(() => {
            if (s.phase === "voting" || s.phase === "voteLocked") {
              return (
                <div className="nq-timer">
                  <Timer
                    format={(seconds) => formatNumber(s.locale, seconds)}
                  />
                  <span>{labels.time}</span>
                </div>
              )
            }

            if (results) {
              return (
                <span className="nq-results-label">{s.labels.results}</span>
              )
            }

            return null
          })()}
        </div>
        <QuestionTitle className="nq-question-title">
          {s.question || s.cardTitle || s.title}
        </QuestionTitle>
        <ThemeQuestionDecoration className="nq-question-decoration" />
        {s.questionNote ? (
          <p className="nq-question-note" dir="auto">
            {s.questionNote}
          </p>
        ) : null}
        <SceneSubtitle snapshot={s} />
        <MediaContent sdk={sdk} />
        {choicesVisible && s.answers.length ? (
          <div
            className="nq-answers"
            data-studio-element="answers"
            data-answer-count={s.answers.length}
          >
            {s.answers.map((answer) => {
              const content = (
                <>
                  <AnswerBadge
                    answerId={answer.id}
                    className="nq-answer-badge"
                  />
                  <AnswerContent
                    answerId={answer.id}
                    className="nq-answer-content"
                  />
                </>
              )

              return s.role === "player" && s.phase === "voting" ? (
                <AnswerButton
                  key={answer.id}
                  className="nq-answer"
                  answerId={answer.id}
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
                  className="nq-answer"
                  answerId={answer.id}
                >
                  {results ? (
                    <ResultFill
                      answerId={answer.id}
                      className="nq-answer-fill"
                    />
                  ) : null}
                  {content}
                  {results ? (
                    <ResultMeter
                      className="nq-answer-percent"
                      answerId={answer.id}
                    >
                      {answer.percent === undefined
                        ? null
                        : formatPercent(s.locale, answer.percent)}
                    </ResultMeter>
                  ) : null}
                  {(() => {
                    if (
                      results &&
                      answer.correct === true &&
                      s.revealStage !== "pending" &&
                      s.revealStage !== "audience"
                    ) {
                      return (
                        <span
                          className="nq-verdict"
                          data-nq-verdict="correct-answer"
                        >
                          {copy.correct}
                        </span>
                      )
                    }

                    if (results && favoriteIds.includes(answer.id)) {
                      return (
                        <span
                          className="nq-verdict nq-audience-verdict"
                          data-nq-verdict="audience-favorite"
                        >
                          {favoriteIds.length > 1
                            ? copy.tiedFavorites
                            : copy.favorite}
                        </span>
                      )
                    }

                    return null
                  })()}
                </AnswerCard>
              )
            })}
          </div>
        ) : null}
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "multi" ? (
          <SubmitButton className="nq-submit" />
        ) : null}
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "estimation" ? (
          <Estimation sdk={sdk} key={s.questionId} />
        ) : null}
        {results && s.estimationResult ? (
          <div className="nq-estimation-result" data-studio-element="results">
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
        <p className="nq-question-foot">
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
  const copy = numberQuestCopy(s.locale)
  const labels = themeControlLabels(s.locale)

  return (
    <section className="nq-scene" data-number-quest-scene="leaderboard">
      <Header sdk={sdk} />
      <div className="nq-leader-wrap">
        <p className="nq-eyebrow">{copy.scoresIn}</p>
        <QuestionTitle className="nq-section-title">
          {s.cardTitle || labels.leaderboard}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.leaders.length ? (
          <Leaderboard className="nq-leaderboard" tabIndex={0}>
            {(leader) => (
              <>
                <span className="nq-rank">
                  {formatNumber(s.locale, leader.rank)}
                </span>
                <bdi className="nq-leader-name">{leader.label}</bdi>
                <span className="nq-score">{labels.points(leader.score)}</span>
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
  const copy = numberQuestCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const winners = confirmedWinners(s)

  return (
    <section className="nq-scene" data-number-quest-scene="winner">
      <ThemeMotion
        className="nq-confetti-layer"
        preset="fade"
        durationMs={1200}
        motionKey={`${s.questionId}:confetti`}
        elapsedMs={s.phaseElapsedMs}
      >
        <OriginalConfetti />
      </ThemeMotion>
      <Header sdk={sdk} />
      <ThemeMotion
        className="nq-winner-copy"
        preset="fade"
        motionKey={`${s.questionId}:winner`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="nq-eyebrow">
          {winners.length > 1 ? copy.winners : copy.winner}
        </p>
        <ThemeElement elementId="theme:trophy" className="nq-trophy">
          <OriginalTrophy />
        </ThemeElement>
        <div className="nq-winners" data-studio-element="leaderboard">
          {winners.map((winner, index) => (
            <div className="nq-winner" key={`${winner.rank}:${index}`}>
              <h1 className="nq-winner-name" dir="auto">
                {winner.label}
              </h1>
              <p className="nq-winning-score">{labels.points(winner.score)}</p>
            </div>
          ))}
        </div>
        <p className="nq-winner-ribbon">{copy.congratulations}</p>
      </ThemeMotion>
    </section>
  )
}

function Closing({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = numberQuestCopy(s.locale)

  return (
    <section className="nq-scene nq-closing" data-number-quest-scene="closing">
      <Brand sdk={sdk} />
      <ThemeMotion
        className="nq-closing-copy"
        preset="fade"
        motionKey={`${s.questionId}:closing`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="nq-eyebrow">{copy.wrap}</p>
        <QuestionTitle className="nq-closing-title">
          {s.cardTitle || s.title || copy.closing}
        </QuestionTitle>
        <div className="nq-rule" aria-hidden="true" />
        <p
          className="nq-closing-thanks"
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
    <section className="nq-scene" data-number-quest-scene="content">
      <Header sdk={sdk} />
      <div className="nq-content">
        <QuestionTitle className="nq-section-title">
          {s.cardTitle || s.title || s.labels.results}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        {s.cardKind === "countdown" ? (
          <div className="nq-countdown">
            <Timer format={(seconds) => formatNumber(s.locale, seconds)} />
          </div>
        ) : null}
        <MediaContent sdk={sdk} />
        {s.personalResult ? (
          <div className="nq-personal-result" data-studio-element="results">
            <strong>{labels.points(s.personalResult.points)}</strong>
            <span>{labels.rank(s.personalResult.rank)}</span>
          </div>
        ) : null}
        {s.personalSummary ? <p>{s.personalSummary.message}</p> : null}
        {s.answerRecap ? (
          <div className="nq-recap">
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
          <div className="nq-recap">
            {s.scene.recapItems.map((item, index) => (
              <article key={index}>
                {item.image ? <img src={item.image} alt="" /> : null}
                <p>{item.label}</p>
              </article>
            ))}
          </div>
        ) : null}
        {s.fullShow ? (
          <div className="nq-recap">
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
          <StoryTieChoices className="nq-story-choices" />
        ) : null}
        {s.teams ? (
          <div className="nq-recap">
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

export default function NumberQuest(sdk: ThemeSDK) {
  const s = sdk.snapshot
  const scene = numberQuestScene(s)
  const customBackground = Boolean(
    s.backgroundImage &&
    s.backgroundImage !== sdk.asset("shared/art/backdrop.png"),
  )

  return (
    <ThemeStage
      className="nq-stage"
      background={false}
      data-number-quest-version="1.2.0"
      data-nq-scene={scene}
      data-nq-role={s.role}
    >
      <div className="nq-frame">
        {scene !== "opening" ? (
          <div className="nq-art-layer" aria-hidden="true">
            <OriginalArtwork scene={scene} />
          </div>
        ) : null}
        {customBackground ? (
          <ThemeBackground className="nq-custom-background" />
        ) : null}
        <div className="nq-shade" aria-hidden="true" />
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
