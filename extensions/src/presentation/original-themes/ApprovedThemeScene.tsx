import type { CSSProperties, ReactNode } from "react"
import { labelsFor } from "../tadazz-v4/components"
import { StageFitText } from "../stage-fit-text"
import type { TadazzV4Data, TadazzV4Scene } from "../tadazz-v4/types"
import {
  APPROVED_THEME_NAMES,
  type ApprovedThemeId,
} from "./approved-theme-contract"

interface ApprovedThemeParts {
  family: ApprovedThemeId
  scene: TadazzV4Scene
  data: TadazzV4Data
  question?: ReactNode
  answers?: ReactNode
  clock?: ReactNode
  status?: ReactNode
  event?: ReactNode
}

/** Original decorative SVG, deliberately independent of game state and time. */
export function ApprovedThemeEmblem({ family }: { family: ApprovedThemeId }) {
  const paths: Record<ApprovedThemeId, string[]> = {
    "royal-quiz": [
      "M22 62 13 27 36 44 50 15 64 44 87 27 78 62Z",
      "M23 72H77M31 79H69",
    ],
    "neon-arcade": [
      "M29 31H71L89 71H66L56 59H44L34 71H11Z",
      "M27 44V60M19 52H35M67 46H68M75 55H76",
    ],
    "mystery-noir": ["M35 47a20 20 0 1 1 30 0L69 83H31Z", "M50 59V70"],
    "sports-arena": [
      "M28 16H72V40C72 59 60 67 50 67S28 59 28 40Z",
      "M28 25H13V37C13 48 20 52 31 52M72 25H87V37C87 48 80 52 69 52M50 68V83M30 88H70",
    ],
    "magic-storybook": [
      "M50 80C37 69 20 70 11 74V23C27 17 39 20 50 28C61 20 73 17 89 23V74C80 70 63 69 50 80ZM50 28V80",
      "M22 35C31 33 37 35 41 39M22 48C31 46 37 48 41 52M60 39C66 35 73 33 79 35",
    ],
    "retro-tv": [
      "M15 27H85Q93 27 93 36V75Q93 83 85 83H15Q7 83 7 75V36Q7 27 15 27ZM32 10 50 27 70 8",
      "M18 38H69V72H18ZM80 42V45M80 59V63",
    ],
  }

  return (
    <svg viewBox="0 0 100 100" className="ap-emblem" aria-hidden="true">
      {paths[family].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  )
}

function RoundBadge({ data }: { data: TadazzV4Data }) {
  const labels = labelsFor(data)

  if (data.showQuestionNumber === false || !data.number) {
    return null
  }

  return (
    <aside className="ap-round-badge" data-testid="approved-question-counter">
      {data.round ? (
        <span className="ap-round-label">
          {labels.storyRound} <b>{data.round}</b>
        </span>
      ) : null}
      <span className="ap-question-label ap-accessible-title">
        {labels.questionLabel}
      </span>
      <strong className="ap-question-number" dir="ltr">
        {data.number}
        {data.totalQuestions ? <small> / {data.totalQuestions}</small> : null}
      </strong>
    </aside>
  )
}

/** The approved release owns bounded ranking slots; legacy families keep theirs. */
function ApprovedLeaderboard({ data }: { data: TadazzV4Data }) {
  const labels = labelsFor(data)
  const entries = data.teams ?? []
  const offset = entries.length > 4 ? Math.max(0, data.page ?? 0) * 4 : 0
  const rows = entries.slice(offset, offset + 4)

  return (
    <section
      className="og-leaderboard"
      data-testid="tadazz-leaderboard-screen"
      data-studio-element="leaderboard"
      data-total-entries={entries.length}
      data-wide-score={
        rows.some((entry) => String(entry.score).length > 6)
          ? "true"
          : undefined
      }
    >
      <header className="leader-head">
        <h2 data-studio-element="title">
          {data.title ||
            (data.teamMode === false
              ? labels.leaderboard
              : labels.teamLeaderboard)}
        </h2>
      </header>
      <div className="og-board leader-board">
        {rows.map((entry, index) => (
          <div
            key={entry.id ?? offset + index}
            className="og-leader team-row tz-leader-row"
            data-id={entry.id ?? String(offset + index + 1)}
          >
            <span className="og-rank team-rank tz-rank">
              {String(offset + index + 1).padStart(2, "0")}
            </span>
            <strong
              className="team-name tz-team-name ap-leader-name"
              dir="auto"
            >
              <StageFitText
                as="span"
                className="ap-leader-name-text"
                text={entry.name}
                minFontSize={28}
              />
            </strong>
            <span className="team-score tz-team-score ap-leader-score">
              <StageFitText
                as="span"
                className="ap-leader-score-value"
                text={String(entry.score)}
                minFontSize={28}
              />
              <small>{labels.points}</small>
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

/** A scoreboard is rendered only when the authoritative view supplies entries. */
function ScoreStrip({
  family,
  data,
}: {
  family: ApprovedThemeId
  data: TadazzV4Data
}) {
  const rows = (data.teams ?? []).slice(0, family === "sports-arena" ? 2 : 4)

  // Reserve two rows before long labels can compete with the score or emblem.
  const stacked = rows.some(
    (entry) => entry.name.length > 12 || String(entry.score).length > 6,
  )

  if (rows.length === 0) {
    return null
  }

  return (
    <div
      className="ap-score-strip"
      data-score-count={rows.length}
      data-score-layout={stacked ? "stacked" : "inline"}
      data-testid="approved-live-scores"
      aria-label={labelsFor(data).liveStandings}
    >
      {rows.map((entry, index) => (
        <div
          className="ap-score-capsule"
          key={entry.id ?? `${entry.name}:${index}`}
          data-score-rank={index + 1}
        >
          <ApprovedThemeEmblem family={family} />
          <StageFitText
            as="span"
            className="ap-score-name"
            text={entry.name}
            minFontSize={family === "sports-arena" ? 20 : 18}
          />
          <strong className="ap-score-value">
            {stacked ? (
              <StageFitText
                as="span"
                className="ap-score-value-text"
                text={String(entry.score)}
                minFontSize={family === "sports-arena" ? 32 : 24}
              />
            ) : (
              entry.score
            )}
          </strong>
        </div>
      ))}
    </div>
  )
}

function Surface({
  family,
  question,
  answers,
}: Pick<ApprovedThemeParts, "family" | "question" | "answers">) {
  if (family === "royal-quiz") {
    return (
      <>
        <section className="ap-royal-plaque ap-question-zone">
          <span className="ap-plaque-crest">
            <ApprovedThemeEmblem family={family} />
          </span>
          {question}
        </section>
        <section className="ap-royal-rails ap-answer-zone">{answers}</section>
      </>
    )
  }

  if (family === "sports-arena") {
    return (
      <>
        <div className="ap-sports-board ap-question-zone">{question}</div>
        <section className="ap-sports-lanes ap-answer-zone">{answers}</section>
      </>
    )
  }

  if (family === "neon-arcade") {
    return (
      <section className="ap-neon-console ap-shared-board">
        <span
          className="ap-console-corner ap-console-corner-left"
          aria-hidden="true"
        />
        <span
          className="ap-console-corner ap-console-corner-right"
          aria-hidden="true"
        />
        <div className="ap-question-zone">{question}</div>
        <section className="ap-answer-zone">{answers}</section>
      </section>
    )
  }

  if (family === "mystery-noir") {
    return (
      <section className="ap-noir-dossier ap-shared-board">
        <div className="ap-question-zone">{question}</div>
        <span className="ap-noir-seal" aria-hidden="true">
          <ApprovedThemeEmblem family={family} />
        </span>
        <section className="ap-answer-zone">{answers}</section>
      </section>
    )
  }

  if (family === "magic-storybook") {
    return (
      <article className="ap-story-scroll ap-shared-board">
        <div
          className="ap-scroll-corner ap-scroll-corner-left"
          aria-hidden="true"
        >
          ✧
        </div>
        <div
          className="ap-scroll-corner ap-scroll-corner-right"
          aria-hidden="true"
        >
          ✧
        </div>
        <div className="ap-question-zone">{question}</div>
        <div className="ap-scroll-divider" aria-hidden="true">
          <span />✦<span />
        </div>
        <section className="ap-answer-zone">{answers}</section>
      </article>
    )
  }

  return (
    <section className="ap-retro-television ap-shared-board">
      <div className="ap-retro-glass">
        <div className="ap-question-zone">{question}</div>
        <section className="ap-answer-zone">{answers}</section>
      </div>
    </section>
  )
}

/**
 * Presentation only. Question/answer nodes come from the established renderer;
 * this wrapper never advances phases, evaluates answers or schedules clocks.
 */
export function ApprovedThemeScene(parts: ApprovedThemeParts) {
  const { family, scene, data, event } = parts
  const hasPictures = Boolean(data.answers?.some((answer) => answer.imageUrl))
  const questionMode = parts.question !== undefined

  return (
    <div
      className={`og-world ap-world ap-${family} ${questionMode ? "ap-gameplay" : "ap-event"}`}
      data-original-layout={`${family}-approved-stage`}
      data-approved-scene={scene}
      data-ap-picture-answers={hasPictures ? "true" : "false"}
      data-ap-answer-count={data.answerCount ?? data.answers?.length ?? 0}
      data-ap-question-image={data.questionImage ? "true" : "false"}
      style={
        {
          "--ap-answer-count": data.answerCount ?? data.answers?.length ?? 0,
        } as CSSProperties
      }
    >
      <h1 className="ap-accessible-title">{APPROVED_THEME_NAMES[family]}</h1>
      {questionMode ? (
        <>
          <RoundBadge data={data} />
          <Surface
            family={family}
            question={parts.question}
            answers={parts.answers}
          />
          <aside className="ap-clock-dock">{parts.clock}</aside>
          <footer className="ap-status-dock">{parts.status}</footer>
          <ScoreStrip family={family} data={data} />
        </>
      ) : (
        <>
          <div className="ap-event-emblem" aria-hidden="true">
            <ApprovedThemeEmblem family={family} />
          </div>
          <div className="ap-event-content">
            {scene === "leaderboard" ? (
              <ApprovedLeaderboard data={data} />
            ) : (
              event
            )}
          </div>
        </>
      )}
    </div>
  )
}
