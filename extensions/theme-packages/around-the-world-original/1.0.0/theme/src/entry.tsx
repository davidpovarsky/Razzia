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
import { themeCopy } from "./messages"
import {
  audienceFavorites,
  authoredRound,
  openingTitleLines,
  confirmedWinners,
  displayRoster,
  formatNumber,
  formatPercent,
  originalScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "./scene-model"
import "./style.css"

type SceneProps = { sdk: ThemeSDK }

function Brand({ sdk, large = false }: SceneProps & { large?: boolean }) {
  return (
    <ThemeElement
      elementId="theme:brand"
      className={large ? "aw-brand aw-brand-large" : "aw-brand"}
    >
      <img src={sdk.asset("shared/art/tadazz-logo.webp")} alt="Tadazz" />
    </ThemeElement>
  )
}

function Header({ sdk, badge }: SceneProps & { badge?: ReactNode }) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  return (
    <header className="aw-header">
      <Brand sdk={sdk} />
      <div className="aw-showmark" dir="auto">
        {s.phase === "lobby" ? s.title || copy.themeName : copy.themeName}
      </div>
      <div className="aw-progress">{badge}</div>
    </header>
  )
}

function SceneSubtitle({ snapshot }: { snapshot: Snapshot }) {
  return snapshot.scene?.subtitle ? (
    <p className="aw-subtitle" data-studio-element="subtitle" dir="auto">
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
      {s.questionImage ? (
        <img
          className="aw-question-image"
          data-studio-element="media"
          src={s.questionImage}
          alt={s.questionImageAlt ?? s.question}
        />
      ) : s.media ? (
        <ThemeMedia className="aw-media" />
      ) : null}
      {extra.length ? (
        <div className="aw-media-slots">
          {extra.map((media) => (
            <ThemeMedia
              className="aw-media"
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
  const copy = themeCopy(s.locale)
  const title = s.cardTitle || s.title || copy.themeName
  const parts = openingTitleLines(title)
  return (
    <section className="aw-opening aw-scene" data-around-the-world-scene="opening">
      <Brand sdk={sdk} />
      <ThemeMotion
        className="aw-cover-copy"
        preset="fade"
        motionKey={`${s.questionId}:opening`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="aw-eyebrow">{copy.adventure}</p>
        <QuestionTitle
          className="aw-cover-title"
          data-long-title={parts.length === 1 && title.length > 24 ? "true" : "false"}
        >
          {parts.map((part, index) => (
            <span key={index} dir="auto">
              {part}
            </span>
          ))}
        </QuestionTitle>
        <p className="aw-cover-sub" data-studio-element="subtitle" dir="auto">
          {s.scene?.subtitle || copy.tagline}
        </p>
        <div className="aw-rule" aria-hidden="true" />
        <p className="aw-cover-kicker">{copy.kicker}</p>
      </ThemeMotion>
      <p className="aw-cover-index">{copy.originalShow}</p>
      <MediaContent sdk={sdk} />
    </section>
  )
}

function Lobby({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  const labels = themeControlLabels(s.locale)
  const roster = displayRoster(s)
  const publicCount = s.roster?.filter((player) => player.connected).length
  const extraNumbers = secondaryJoinNumbers(s)
  return (
    <section className="aw-scene" data-around-the-world-scene="lobby">
      <Header sdk={sdk} badge={copy.lobby} />
      <div className="aw-lobby-grid">
        <div className="aw-join-block">
          <p className="aw-eyebrow">{copy.invited}</p>
          <QuestionTitle className="aw-section-title">
            {s.title || copy.themeName}
          </QuestionTitle>
          {s.joinCode ? <p className="aw-join-label">{labels.pin}</p> : null}
          <RoomJoin
            className="aw-room-join"
            showQR={s.lobby?.showQr !== false}
            qrSize={148}
          />
          {extraNumbers.length ? (
            <div className="aw-extra-phones" aria-label={labels.phone}>
              {extraNumbers.map((number) => (
                <bdi dir="ltr" key={number}>
                  {number}
                </bdi>
              ))}
            </div>
          ) : null}
          <SceneSubtitle snapshot={s} />
        </div>
        <aside className="aw-players-panel" aria-label={copy.joining}>
          <p className="aw-eyebrow">{copy.joining}</p>
          {publicCount !== undefined ? (
            <p className="aw-player-count">
              <strong>{formatNumber(s.locale, publicCount)}</strong>{" "}
              {copy.connected}
            </p>
          ) : null}
          {roster ? (
            <ul className="aw-players" tabIndex={0}>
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
                    className="aw-connection"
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
          <p className="aw-waiting">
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
    <section className="aw-scene" data-around-the-world-scene="round">
      <Header sdk={sdk} />
      <ThemeMotion
        className="aw-round-copy"
        preset="fade"
        motionKey={`${s.questionId}:round`}
        elapsedMs={s.phaseElapsedMs}
      >
        {round !== undefined ? (
          <div className="aw-round-number" dir="ltr">
            {formatNumber(s.locale, round)}
          </div>
        ) : null}
        <p className="aw-eyebrow">{copy.round}</p>
        <QuestionTitle className="aw-round-title">
          {s.cardTitle || s.title}
        </QuestionTitle>
        <div className="aw-rule" aria-hidden="true" />
        <p className="aw-round-ready" data-studio-element="subtitle" dir="auto">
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
    <div className="aw-estimation">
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
  const correct = results && answer?.correct === true &&
    s.revealStage !== "pending" && s.revealStage !== "audience"
  const favorite = audienceFavorites(s).includes(answerId)
  return (
    <div className="aw-answer-results" aria-hidden={results ? undefined : true}>
      {results && answer ? (
        <ResultMeter className="aw-answer-percent" answerId={answerId}>
          {answer.percent === undefined ? null : formatPercent(s.locale, answer.percent)}
        </ResultMeter>
      ) : null}
      {correct || favorite ? (
        <span className="aw-verdict" data-verdict={correct ? "correct" : "favorite"}>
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
  const progress =
    s.questionNumber === undefined ? undefined : (
      <>
        {copy.question}{" "}
        <bdi>
          {formatNumber(s.locale, s.questionNumber)}
          {s.questionCount == null
            ? ""
            : ` / ${formatNumber(s.locale, s.questionCount)}`}
        </bdi>
      </>
    )
  return (
    <section
      className="aw-scene aw-question-scene"
      data-around-the-world-scene={results ? "results" : "question"}
    >
      <Header sdk={sdk} badge={progress} />
      <div className="aw-question-body">
        <div className="aw-question-meta">
          <span>
            {round === undefined
              ? ""
              : `${copy.round} ${formatNumber(s.locale, round)}`}
          </span>
          {s.phase === "voting" || s.phase === "voteLocked" ? (
            <div className="aw-timer">
              <Timer format={(seconds) => formatNumber(s.locale, seconds)} />
              <span>{labels.time}</span>
            </div>
          ) : results ? (
            <span className="aw-results-label">{s.labels.results}</span>
          ) : null}
        </div>
        <QuestionTitle className="aw-question-title">
          {s.question || s.cardTitle || s.title}
        </QuestionTitle>
        <ThemeQuestionDecoration className="aw-question-decoration" />
        {s.questionNote ? (
          <p className="aw-question-note" dir="auto">
            {s.questionNote}
          </p>
        ) : null}
        <SceneSubtitle snapshot={s} />
        <MediaContent sdk={sdk} />
        {choicesVisible && s.answers.length ? (
          <div
            className="aw-answers"
            data-studio-element="answers"
            data-answer-count={s.answers.length}
          >
            {s.answers.map((answer) => {
              const content = (
                <>
                  <AnswerBadge
                    answerId={answer.id}
                    className="aw-answer-badge"
                  />
                  <AnswerContent
                    answerId={answer.id}
                    className="aw-answer-content"
                  />
                  <AnswerResultRow sdk={sdk} answerId={answer.id} />
                </>
              )
              return s.role === "player" && s.phase === "voting" ? (
                <AnswerButton
                  key={answer.id}
                  className="aw-answer"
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
                  className="aw-answer"
                  answerId={answer.id}
                  data-answer-display={answer.display ?? "text"}
                >
                  {results ? (
                    <ResultFill
                      answerId={answer.id}
                      className="aw-answer-fill"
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
          <SubmitButton className="aw-submit" />
        ) : null}
        {s.role === "player" &&
        s.phase === "voting" &&
        s.questionType === "estimation" ? (
          <Estimation sdk={sdk} key={s.questionId} />
        ) : null}
        {results && s.estimationResult ? (
          <div className="aw-estimation-result" data-studio-element="results">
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
        <p className="aw-question-foot">
          {results ? (
            <>
              {count === undefined
                ? null
                : `${formatNumber(s.locale, count)} ${copy.responses} · `}
              {copy.votingClosed}
            </>
          ) : s.phase === "voting" ? (
            copy.answerPrompt
          ) : (
            s.labels.waiting
          )}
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
    <section className="aw-scene" data-around-the-world-scene="leaderboard">
      <Header sdk={sdk} />
      <div className="aw-leader-wrap">
        <p className="aw-eyebrow">{copy.scoresIn}</p>
        <QuestionTitle className="aw-section-title">
          {s.cardTitle || labels.leaderboard}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.leaders.length ? (
          <Leaderboard className="aw-leaderboard" tabIndex={0}>
            {(leader) => (
              <>
                <span className="aw-rank">
                  {formatNumber(s.locale, leader.rank)}
                </span>
                <bdi className="aw-leader-name">{leader.label}</bdi>
                <span className="aw-score">{labels.points(leader.score)}</span>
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
    <section className="aw-scene" data-around-the-world-scene="winner">
      <ThemeMotion
        className="aw-confetti-layer"
        preset="fade"
        durationMs={1200}
        motionKey={`${s.questionId}:confetti`}
        elapsedMs={s.phaseElapsedMs}
      >
        <OriginalConfetti />
      </ThemeMotion>
      <Header sdk={sdk} />
      <ThemeMotion
        className="aw-winner-copy"
        preset="fade"
        motionKey={`${s.questionId}:winner`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="aw-eyebrow">
          {winners.length > 1 ? copy.winners : copy.winner}
        </p>
        <ThemeElement elementId="theme:trophy" className="aw-trophy">
          <OriginalTrophy />
        </ThemeElement>
        <div className="aw-winners" data-studio-element="leaderboard">
          {winners.map((winner, index) => (
            <div className="aw-winner" key={`${winner.rank}:${index}`}>
              <h1 className="aw-winner-name" dir="auto">
                {winner.label}
              </h1>
              <p className="aw-winning-score">{labels.points(winner.score)}</p>
            </div>
          ))}
        </div>
        <p className="aw-winner-ribbon">{copy.congratulations}</p>
      </ThemeMotion>
    </section>
  )
}

function Closing({ sdk }: SceneProps) {
  const { snapshot: s } = sdk
  const copy = themeCopy(s.locale)
  return (
    <section className="aw-scene aw-closing" data-around-the-world-scene="closing">
      <Brand sdk={sdk} />
      <ThemeMotion
        className="aw-closing-copy"
        preset="fade"
        motionKey={`${s.questionId}:closing`}
        elapsedMs={s.phaseElapsedMs}
      >
        <p className="aw-eyebrow">{copy.wrap}</p>
        <QuestionTitle className="aw-closing-title">
          {s.cardTitle || copy.closing}
        </QuestionTitle>
        <div className="aw-rule" aria-hidden="true" />
        <p
          className="aw-closing-thanks"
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
    <section className="aw-scene" data-around-the-world-scene="content">
      <Header sdk={sdk} />
      <div className="aw-content">
        <QuestionTitle className="aw-section-title">
          {s.cardTitle || s.title || s.labels.results}
        </QuestionTitle>
        <SceneSubtitle snapshot={s} />
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
        {s.cardKind === "countdown" ? (
          <div className="aw-countdown">
            <Timer format={(seconds) => formatNumber(s.locale, seconds)} />
          </div>
        ) : null}
        <MediaContent sdk={sdk} />
        {s.personalResult ? (
          <div className="aw-personal-result" data-studio-element="results">
            <strong>{labels.points(s.personalResult.points)}</strong>
            <span>{labels.rank(s.personalResult.rank)}</span>
          </div>
        ) : null}
        {s.personalSummary ? <p>{s.personalSummary.message}</p> : null}
        {s.answerRecap ? (
          <div className="aw-recap">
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
          <div className="aw-recap">
            {s.scene.recapItems.map((item, index) => (
              <article key={index}>
                {item.image ? <img src={item.image} alt="" /> : null}
                <p>{item.label}</p>
              </article>
            ))}
          </div>
        ) : null}
        {s.fullShow ? (
          <div className="aw-recap">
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
          <StoryTieChoices className="aw-story-choices" />
        ) : null}
        {s.teams ? (
          <div className="aw-recap">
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

export default function AroundTheWorld(sdk: ThemeSDK) {
  const s = sdk.snapshot
  const scene = originalScene(s)
  const customBackground = Boolean(
    s.backgroundImage &&
    s.backgroundImage !== sdk.asset("shared/art/backdrop.png"),
  )
  return (
    <ThemeStage
      className="aw-stage"
      background={false}
      data-around-the-world-version="1.0.0"
      data-aw-scene={scene}
      data-aw-role={s.role}
    >
      <div className="aw-frame">
        <div className="aw-art-layer" aria-hidden="true">
          <OriginalArtwork scene={scene} />
        </div>
        {customBackground ? (
          <ThemeBackground className="aw-custom-background" />
        ) : null}
        <div className="aw-shade" aria-hidden="true" />
        {scene === "opening" ? (
          <Opening sdk={sdk} />
        ) : scene === "lobby" ? (
          <Lobby sdk={sdk} />
        ) : scene === "round" ? (
          <Round sdk={sdk} />
        ) : scene === "question" || scene === "results" ? (
          <QuestionScene sdk={sdk} key={s.questionId} />
        ) : scene === "leaderboard" ? (
          <Standings sdk={sdk} />
        ) : scene === "winner" ? (
          <Winner sdk={sdk} />
        ) : scene === "closing" ? (
          <Closing sdk={sdk} />
        ) : (
          <Content sdk={sdk} />
        )}
        <ThemeDecorations />
      </div>
    </ThemeStage>
  )
}
