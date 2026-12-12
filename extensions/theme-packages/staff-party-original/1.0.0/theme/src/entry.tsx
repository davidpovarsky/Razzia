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

function Brand({ sdk, large = false }: SceneProps & { large?: boolean }) {
  return (
    <ThemeElement
      elementId="theme:brand"
      className={large ? "sp-brand sp-brand-large" : "sp-brand"}
    >
      <img src={sdk.asset("shared/art/tadazz-logo.webp")} alt="Tadazz" />
    </ThemeElement>
  )
}

function Header({ sdk, badge }: SceneProps & { badge?: ReactNode }) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)

  return (
    <header className="sp-header">
      <Brand sdk={sdk} />
      <div className="sp-showmark" dir="auto">
        {s.phase === "lobby" ? s.title || copy.themeName : copy.themeName}
      </div>
      <div className="sp-progress">{badge}</div>
    </header>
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
        <div className="sp-cover-copy">
          <QuestionTitle
            className={brandedTitle ? "sp-sr-only" : "sp-cover-title"}
          >
            {title}
          </QuestionTitle>
          <p className="sp-cover-sub" data-studio-element="subtitle" dir="auto">
            {s.scene?.subtitle || copy.tagline}
          </p>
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
      <Header sdk={sdk} badge={copy.lobby} />
      <div className="sp-lobby-grid">
        <div className="sp-join-block">
          <p className="sp-eyebrow">{copy.invited}</p>
          <QuestionTitle className="sp-section-title">
            {s.title || copy.themeName}
          </QuestionTitle>
          {s.joinCode ? <p className="sp-join-label">{labels.pin}</p> : null}
          <RoomJoin
            className="sp-room-join"
            showQR={s.lobby?.showQr !== false}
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
          <SceneSubtitle snapshot={s} />
        </div>
        <aside className="sp-players-panel" aria-label={copy.joining}>
          <p className="sp-eyebrow">{copy.joining}</p>
          {publicCount !== undefined ? (
            <p className="sp-player-count">
              <strong>{formatNumber(s.locale, publicCount)}</strong>{" "}
              {connectedPlayerCountLabel(s.locale, publicCount)}
            </p>
          ) : null}
          {roster ? (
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
          <p className="sp-waiting">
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
  const copy = staffPartyCopy(s.locale)
  const round = authoredRound(s)

  return (
    <section className="sp-scene" data-staff-party-scene="round">
      <Header sdk={sdk} />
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
        <p className="sp-round-ready" data-studio-element="subtitle" dir="auto">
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

/** The question family keeps its DOM identity through clock, lock and reveal updates. */
function QuestionScene({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const results = s.phase === "results"
  const favourites = new Set(audienceFavoriteIds(s))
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
      className="sp-scene sp-question-scene"
      data-staff-party-scene={results ? "results" : "question"}
    >
      <Header sdk={sdk} badge={progress} />
      <div className="sp-question-body">
        <div className="sp-question-meta">
          <span>
            {round === undefined
              ? ""
              : `${copy.round} ${formatNumber(s.locale, round)}`}
          </span>
          {(() => {
            if (s.phase === "voting" || s.phase === "voteLocked") {
              return (
                <div className="sp-timer">
                  <Timer
                    format={(seconds) => formatNumber(s.locale, seconds)}
                  />
                  <span>{labels.time}</span>
                </div>
              )
            }

            if (results) {
              return (
                <span className="sp-results-label">{s.labels.results}</span>
              )
            }

            return null
          })()}
        </div>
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
        <MediaContent sdk={sdk} />
        {choicesVisible && s.answers.length ? (
          <div
            className="sp-answers"
            data-studio-element="answers"
            data-answer-count={s.answers.length}
          >
            {s.answers.map((answer) => {
              const content = (
                <>
                  <AnswerBadge
                    answerId={answer.id}
                    className="sp-answer-badge"
                  />
                  <AnswerContent
                    answerId={answer.id}
                    className="sp-answer-content"
                  />
                  <div className="sp-answer-outcome" aria-hidden={!results}>
                    {(() => {
                      if (
                        results &&
                        answer.correct === true &&
                        s.revealStage === "correct"
                      ) {
                        return (
                          <span className="sp-verdict" data-verdict="correct">
                            {copy.correct}
                          </span>
                        )
                      }

                      if (favourites.has(answer.id)) {
                        return (
                          <span className="sp-verdict" data-verdict="favourite">
                            {copy.favourite}
                          </span>
                        )
                      }

                      return null
                    })()}
                    {results ? (
                      <ResultMeter
                        className="sp-answer-percent"
                        answerId={answer.id}
                      >
                        {answer.percent === undefined
                          ? null
                          : formatPercent(s.locale, answer.percent)}
                      </ResultMeter>
                    ) : null}
                  </div>
                </>
              )

              return s.role === "player" && s.phase === "voting" ? (
                <AnswerButton
                  key={answer.id}
                  className="sp-answer"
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
                  className="sp-answer"
                  answerId={answer.id}
                >
                  {results ? (
                    <ResultFill
                      answerId={answer.id}
                      className="sp-answer-fill"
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
        <p className="sp-question-foot">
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
  const copy = staffPartyCopy(s.locale)
  const labels = themeControlLabels(s.locale)

  return (
    <section className="sp-scene" data-staff-party-scene="leaderboard">
      <Header sdk={sdk} />
      <div className="sp-leader-wrap">
        <p className="sp-eyebrow">{copy.scoresIn}</p>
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
      <Header sdk={sdk} />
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
        <p className="sp-winner-ribbon">{copy.congratulations}</p>
      </ThemeMotion>
    </section>
  )
}

function Closing({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = staffPartyCopy(s.locale)

  return (
    <section className="sp-scene sp-closing" data-staff-party-scene="closing">
      <Brand sdk={sdk} />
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
        <p
          className="sp-closing-thanks"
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
    <section className="sp-scene" data-staff-party-scene="content">
      <Header sdk={sdk} />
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
  const customBackground = Boolean(
    s.backgroundImage &&
    s.backgroundImage !== sdk.asset("shared/art/backdrop.webp"),
  )

  return (
    <ThemeStage
      className="sp-stage"
      background={false}
      data-staff-party-version="1.0.0"
      data-sp-scene={scene}
      data-sp-role={s.role}
    >
      <div className="sp-frame">
        {scene === "opening" ? null : (
          <div className="sp-art-layer" aria-hidden="true">
            <OriginalArtwork scene={scene} />
          </div>
        )}
        {customBackground ? (
          <ThemeBackground className="sp-custom-background" />
        ) : null}
        <div className="sp-shade" aria-hidden="true" />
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
