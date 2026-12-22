import { StoryOpening, StoryPreviewClock } from "./StoryOpening"
import { StoryPhotos } from "./StoryPhotos"
import { useContext, useEffect, useState, type CSSProperties } from "react"
import screens from "../../core/show-themes/story-screens.json" with { type: "json" }
import { StageFitText } from "../stage-fit-text"
import { PlatformButton } from "../platform-controls"
import { answerImageTreatmentStyle } from "../../media/answer-image-treatment"
import { CountdownFloaterV4, labelsFor } from "./components"
import type { FullShowInput } from "./FullShowScenes"
import { storyElapsedSeconds } from "./reference-story/story-clock"
import {
  percentagesFor,
  topIndicesFor,
  type TadazzV4Scene,
  type TadazzV4Answer,
} from "./types"
import "./story-book.css"

export function storyScreen(scene: TadazzV4Scene, d: FullShowInput) {
  switch (scene) {
    case "grand-opening":

    case "company-opening":
      return 1

    case "question":

    case "picture-answers":

    case "voting-open":

    case "countdown":

    case "vote-locked":

    case "chosen":

    case "question-image":
      if (scene === "chosen" && (d.counts?.length || d.percentages?.length)) {
        return 5
      }

      return d.answers?.some((a) => a.imageUrl && a.display !== "text") ? 3 : 2

    case "survey-results":
      return 5

    case "leaderboard":
      if (
        d.mode === "quiz" &&
        d.revealFromRank === 3 &&
        d.teams?.length === 1
      ) {
        return 8
      }

      return d.teams?.length && d.revealFromRank === 3 && d.teams.length <= 3
        ? 9
        : 4

    case "round-one":

    case "round-two":
      return 7

    case "grand-finale":
      return 10

    case "top-pick":
      return d.mode === "quiz" &&
        (typeof d.topIndex === "number" ||
          topIndicesFor(d, d.answers?.length ?? 0).length === 1)
        ? 8
        : 6

    case "z-wipe":

    case "interlude":

    case "story-live":

    case "story-assembly":

    case "tie-break":

    case "round-recap":

    case "story-progress":
      return 6

    default:
      return null
  }
}

function box(
  ...[x, y, w, h]: [x: number, y: number, width: number, height: number]
): CSSProperties {
  return {
    position: "absolute",
    left: `${x}%`,
    top: `${y}%`,
    width: `${w}%`,
    height: `${h}%`,
  }
}
/** Reserves the space an answer has on the question's other screen. */
function hiddenAnswer(
  value: string,
  [x, y, w, h]: Parameters<typeof box>,
  fontSize: number,
) {
  return (
    <div style={box(x, y, w, h)}>
      <StageFitText
        className="sb-copy"
        style={{ fontSize }}
        text={value}
        sharedAnswer
      />
    </div>
  )
}
function text(
  ...[value, x, y, w, h, fontSize, light = false, element = "title"]: [
    value: string | undefined,
    x: number,
    y: number,
    width: number,
    height: number,
    fontSize: number,
    light?: boolean,
    element?: string,
  ]
) {
  return value ? (
    <div data-studio-element={element} style={box(x, y, w, h)}>
      <StageFitText
        className="sb-copy"
        style={{ fontSize, color: light ? "#fff6dc" : "#291708" }}
        text={value}
        sharedAnswer={element.startsWith("answer:") || undefined}
      />
    </div>
  ) : null
}
function picture(a: TadazzV4Answer, style: CSSProperties) {
  return a.imageUrl && a.display !== "text" ? (
    <img
      src={a.imageUrl}
      alt={a.alt || a.title}
      style={{
        ...style,
        objectFit: "contain",
        ...answerImageTreatmentStyle(a.imageTreatment),
      }}
    />
  ) : null
}
function Clock({ data }: { data: FullShowInput }) {
  const read = () =>
    Math.ceil(Math.max(0, 120 - Math.max(0, storyElapsedSeconds(data) - 5.6)))
  const [seconds, set] = useState(read)
  useEffect(() => {
    const tick = () =>
      set(
        Math.ceil(
          Math.max(0, 120 - Math.max(0, storyElapsedSeconds(data) - 5.6)),
        ),
      )
    tick()

    if (data.scenePaused || data.sceneStartedAt === undefined) {
      return
    }

    const handle = setInterval(tick, 200)

    return () => clearInterval(handle)
  }, [data.sceneStartedAt, data.sceneElapsedMs, data.scenePaused])

  return (
    <div className="sb-clock" dir="ltr">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </div>
  )
}
function Score({ value }: { value: number }) {
  const [n, set] = useState(value)
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return
    }

    const start = performance.now()
    let id = 0
    const frame = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 900))
      set(
        progress === 1 ? value : Math.round(value * (1 - (1 - progress) ** 3)),
      )

      if (progress < 1) {
        id = requestAnimationFrame(frame)
      }
    }
    id = requestAnimationFrame(frame)

    return () => cancelAnimationFrame(id)
  }, [value])

  return <>{n}</>
}

export function StoryBook({
  scene,
  screen,
  data: original,
  photoEdition = false,
  motionOwned = false,
}: {
  scene: TadazzV4Scene
  screen: number
  data: FullShowInput
  photoEdition?: boolean
  motionOwned?: boolean
}) {
  const preview = useContext(StoryPreviewClock)
  const d =
    photoEdition && preview
      ? {
          ...original,
          sceneStartedAt: undefined,
          scenePaused: preview.paused,
          sceneElapsedMs: preview.elapsedMs,
        }
      : original
  if (photoEdition && screen === 1) {
    return (
      <div
        className="sb-book"
        data-photo-edition={photoEdition}
        data-phase={scene}
        data-story-screen={screen}
        data-studio-element="animation"
      >
        <StoryOpening data={d} />
      </div>
    )
  }
  if (
    photoEdition &&
    !d.questionImage &&
    ([2, 3, 5].includes(screen) ||
      ["tie-break", "top-pick", "story-assembly", "story-live"].includes(scene))
  ) {
    return (
      <div
        className="sb-book"
        data-photo-edition={photoEdition}
        data-phase={scene}
        data-story-screen={screen}
        data-studio-element="animation"
      >
        <StoryPhotos scene={scene} data={d} motionOwned={motionOwned} />
      </div>
    )
  }
  const t = labelsFor(d),
    answers = d.answers ?? [],
    count = d.answerCount ?? answers.length
  const pct = percentagesFor(d, answers.length)
  const answerFontSize = answers.some((item) => item.imageUrl && item.display !== "text")
    ? 45
    : 57
  const bestLabel = d.mode === "quiz" ? t.correctAnswer : t.audienceFavourite
  const top =
    typeof d.topIndex === "number"
      ? [d.topIndex]
      : topIndicesFor(d, answers.length)
  const results = screen === 5,
    photo = screen === 3,
    question = screen === 2 || photo
  const custom =
    count !== 4 ||
    Boolean(d.questionImage) ||
    (photo && answers.some((a) => !a.imageUrl || a.display === "text"))
  // Beside a question photo, the voting cards and the result rows differ in
  // shape. Each screen measures both, so the lettering never changes size.
  const pictured = answers.some((a) => a.imageUrl && a.display !== "text")
  const votingCard = (i: number, pictures: boolean) => {
    const step = (pictures ? 61 : 37) / Math.max(1, Math.ceil(count / 2))

    return box(
      (d.questionImage ? 32 : 7) + (i % 2) * (d.questionImage ? 31 : 43),
      (pictures ? 34 : 60) + Math.floor(i / 2) * step,
      d.questionImage ? 30 : 42,
      step - 1,
    )
  }
  const votingCopy = (
    a: TadazzV4Answer,
    pictures: boolean,
  ): Parameters<typeof box> =>
    pictures && a.imageUrl && a.display !== "text"
      ? [15, 79, 70, 21]
      : [pictures ? 16 : 20, 6, pictures ? 79 : 76, 88]
  const resultCopy = (a: TadazzV4Answer): Parameters<typeof box> => [
    a.imageUrl ? 19 : 8,
    0,
    a.imageUrl ? 59 : 70,
    100,
  ]
  const resultRows = {
    ...box(17, 38, 66, 53),
    gridTemplateRows: `repeat(${Math.max(1, answers.length)},1fr)`,
  }
  const teams = d.teams ?? [],
    offset = d.revealFromRank ? 0 : (d.page ?? 0) * 4
  const rows = d.revealFromRank ? teams : teams.slice(offset, offset + 4)
  const tie = scene === "tie-break"
  const recap = [
    "story-assembly",
    "story-live",
    "story-progress",
    "round-recap",
  ].includes(scene)

  let picks: Array<TadazzV4Answer | undefined> | undefined = undefined

  if (tie) {
    picks = d.contestants
  } else if (recap) {
    picks = d.winners
  } else if (scene === "top-pick") {
    picks = top.map((i) => answers[i]).filter(Boolean)
  }

  const titles: Partial<Record<TadazzV4Scene, string>> = {
    "story-live": t.storyTime,
    "story-assembly": t.storyBuild,
    "tie-break": picks?.length ? t.jointAudienceFavourite : t.noVotes,
    "top-pick": t.mostChosenAnswer,
    "round-recap": t.roundRecap,
    "story-progress": t.roundRecap,
  }
  const heading = d.title || titles[scene] || t.upNext
  const noPick = scene === "top-pick" && !picks?.length
  let footer = d.round ? `${t.storyRound} ${String(d.round)}` : undefined

  if (tie) {
    footer =
      typeof d.resolvedIndex === "number" ? t.choiceSelected : t.chooseOne

    if (!picks?.length) {
      footer = undefined
    }
  }

  const annotation = d.subtitle || d.note || d.eyebrow

  return (
    <div
      className="sb-book"
      data-stage-answer-group={d.questionImage ? "theme-size" : ""}
      data-photo-edition={photoEdition}
      data-phase={scene}
      data-dynamic={custom}
      data-story-screen={screen}
      key={`${String(screen)}-${d.questionKey ?? scene}`}
      data-studio-element="animation"
    >
      <img className="sb-art" alt="" src={screens[screen - 1].url} />
      {screen === 1 && (
        <>
          {text(d.title || t.storyBuild, 27, 35, 46, 18, 112, true)}
          {text(
            annotation || (d.title ? t.storyBuild : undefined),
            30,
            57,
            40,
            9,
            54,
            false,
            "subtitle",
          )}
        </>
      )}
      {question && (
        <>
          <div
            data-native-question-heading
            data-testid="tadazz-question-panel"
            style={box(0, 0, 100, 100)}
          >
            {text(
              d.question || d.questionImageText || d.title,
              photo ? 29 : 13,
              photo ? 6 : 19,
              photo ? 42 : 74,
              photo ? 10 : 25,
              photo ? 65 : 90,
              photo,
            )}
          </div>
          {photo && text(d.note, 32, 17, 36, 5, 34, false, "subtitle")}
          {custom && (
            <div
              className="sb-panel"
              style={box(5, photo ? 32 : 58, 90, 41 + (photo ? 25 : 0))}
            />
          )}
          {d.questionImage && (
            <img
              alt={d.photoAlt || ""}
              src={d.questionImage}
              style={{
                ...box(6, photo ? 34 : 59, 25, 38),
                objectFit: "contain",
              }}
            />
          )}
          {answers.map((a, i) => {
            const col = i % 2,
              row = Math.floor(i / 2)
            const standard = photo
              ? box(15.5 + 37.5 * col, 32 + 31 * row, 32.2, 28)
              : box(5.2 + 45.6 * col, 60 + 18 * row, 44, 15)
            const pos = custom ? votingCard(i, photo) : standard
            const selected =
              d.selectedIndices?.includes(i) || d.selectedIndex === i
            const has = Boolean(a.imageUrl) && a.display !== "text"

            return (
              <PlatformButton
                key={i}
                type="button"
                size="sm"
                classNameContent="contents"
                className={[
                  "sb-answer",
                  custom && "sb-panel",
                  !has && "sb-text",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={pos}
                data-picture={photo}
                data-v4-choice={i}
                data-index={i}
                data-testid={`tadazz-card-${i}`}
                data-studio-element={`answer:${i}`}
                disabled={!d.interactive}
                aria-pressed={selected}
                aria-label={`${i + 1} ${a.title}`}
                onClick={() => d.onSelectOption?.(i)}
              >
                {picture(a, box(14, 3, 84, 74))}
                {a.display !== "image" &&
                  text(
                    a.title,
                    ...votingCopy(a, photo),
                    answerFontSize,
                    !(photo && has) && (!photo || custom),
                    `answer:${i}`,
                  )}
                <span
                  className="sb-number"
                  data-studio-element={`answer-badge:${i}`}
                  dir="ltr"
                  style={photo ? box(-3.5, -2, 17, 34) : box(3.2, 20, 14, 57)}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
              </PlatformButton>
            )
          })}
          {d.questionImage && (
            <div aria-hidden="true" style={{ visibility: "hidden" }}>
              <div
                className="sb-tracks"
                data-four={answers.length === 4}
                style={resultRows}
              >
                {answers.map((a, i) => (
                  <div key={i} className="sb-track">
                    {hiddenAnswer(a.title, resultCopy(a), answerFontSize)}
                  </div>
                ))}
              </div>
            </div>
          )}
          {scene === "countdown" && (
            <CountdownFloaterV4
              data={d}
              motionOwnsCountdownText={motionOwned}
            />
          )}
          {d.showQuestionNumber !== false && typeof d.number === "number" && (
            <div className="sb-index">
              {d.number}
              {d.totalQuestions ? ` / ${d.totalQuestions}` : ""}
            </div>
          )}
        </>
      )}
      {results && (
        <>
          {text(
            d.title ||
              (d.mode === "quiz" ? t.correctAnswer : t.audienceResults),
            31,
            5,
            38,
            11,
            64,
          )}
          <div
            className="sb-tracks"
            data-four={answers.length === 4}
            style={resultRows}
            data-studio-element="results"
          >
            {answers.map((a, i) => (
              <div
                key={i}
                className="sb-track"
                data-best={top.includes(i)}
                aria-label={top.includes(i) ? bestLabel : undefined}
                data-testid={`tadazz-card-${i}`}
              >
                <div
                  className="sb-fill"
                  style={{
                    width: `${d.showPercentages === false ? 0 : pct[i]}%`,
                    backgroundColor: [
                      "#38cbc6",
                      "#ffbe39",
                      "#fc94b0",
                      "#cba2ff",
                    ][i % 4],
                  }}
                />
                {picture(a, box(8, 5, 10, 90))}
                {text(
                  a.title,
                  ...resultCopy(a),
                  answerFontSize,
                  false,
                  `answer:${i}`,
                )}
                {d.showPercentages !== false &&
                  text(
                    `${Math.round(pct[i])}%`,
                    79,
                    10,
                    18,
                    80,
                    58,
                    false,
                    "results",
                  )}
              </div>
            ))}
          </div>
          {d.questionImage && (
            <div aria-hidden="true" style={{ visibility: "hidden" }}>
              {answers.map((a, i) =>
                a.display === "image" ? null : (
                  <div
                    key={i}
                    className={`sb-answer sb-panel${
                      a.imageUrl && a.display !== "text" ? "" : " sb-text"
                    }`}
                    style={{ ...votingCard(i, pictured), boxSizing: "border-box" }}
                  >
                    {hiddenAnswer(
                      a.title,
                      votingCopy(a, pictured),
                      answerFontSize,
                    )}
                  </div>
                ),
              )}
            </div>
          )}
          {d.mode !== "quiz" && !pct.some(Boolean) && (
            <div className="sb-empty" style={box(39, 18, 22, 19)}>
              {text(t.noVotes, 4, 4, 92, 92, 44, true, "results")}
            </div>
          )}
        </>
      )}
      {(screen === 4 || screen === 9) && (
        <div
          data-testid="tadazz-leaderboard-screen"
          data-studio-element="leaderboard"
          data-total-entries={teams.length}
        >
          {text(
            d.title || t.leaderboard,
            31,
            screen === 9 ? 10 : 7,
            38,
            12,
            64,
            screen === 9,
          )}
          {rows.length !== 4 && screen === 4 && (
            <div className="sb-panel" style={box(19, 27, 62, 48)} />
          )}
          {rows.map((team, i) => {
            const podium = screen === 9,
              wide = rows.length !== 4 && screen === 4
            const y = wide ? 28 + (46 * i) / rows.length : 30.1 + i * 11.2

            return (
              <div
                key={team.id ?? i}
                className="sb-rank"
                data-place={i + 1 + offset}
                style={{
                  ...(podium
                    ? box([40, 18, 62][i], 66 + (i ? 0.6 : 0), 20, 10)
                    : box(29, y, 49, wide ? 44 / rows.length : 9)),
                  animationDelay: `${((rows.length - i - 1) * 180) / Math.max(1, rows.length - 1)}ms`,
                }}
              >
                {text(
                  (!podium ? `${String(offset + i + 1)}. ` : "") + team.name,
                  podium ? 0 : 4,
                  0,
                  podium ? 100 : 68,
                  100,
                  56,
                  wide,
                  "leaderboard",
                )}
                <span
                  className="sb-score"
                  style={podium ? box(0, 0, 100, 100) : box(74, 0, 26, 100)}
                >
                  <Score value={team.score} />
                </span>
              </div>
            )
          })}
        </div>
      )}
      {photoEdition && scene === "interlude" ? (
        <>
          {text(d.title, 25, 24, 50, 11, 66)}
          {text(d.subtitle, 21, 36, 58, 20, 41)}
        </>
      ) : (
        screen === 6 && (
          <>
            {text(
              noPick ? d.emptyMessage || t.noVotes : heading,
              21,
              23,
              58,
              picks?.length ? 10 : 31,
              picks?.length ? 54 : 83,
            )}
            {picks?.length ? (
              <div className="sb-picks" style={box(21, 34, 58, 21)}>
                {picks.map((a, i) => (
                  <PlatformButton
                    key={i}
                    className="sb-answer"
                    classNameContent="contents"
                    size="sm"
                    type="button"
                    disabled={
                      !tie ||
                      !d.onResolveTie ||
                      d.scenePaused ||
                      typeof d.resolvedIndex === "number"
                    }
                    onClick={() => d.onResolveTie?.(i)}
                    data-testid={tie ? `host-tie-picture-${i}` : undefined}
                    aria-pressed={tie && d.resolvedIndex === i}
                  >
                    {a && picture(a, box(2, 0, 96, 61))}
                    {text(
                      a?.title || t.noVotes,
                      2,
                      a?.imageUrl ? 62 : 0,
                      96,
                      a?.imageUrl ? 38 : 100,
                      48,
                      false,
                      "results",
                    )}
                  </PlatformButton>
                ))}
              </div>
            ) : null}
            {text(annotation || footer, 31, 61, 38, 10, 55, true, "subtitle")}
            {scene === "story-live" && <Clock data={d} />}
          </>
        )
      )}
      {screen === 7 && (
        <>
          {text(
            photoEdition
              ? `${t.storyRound} ${d.round ?? 1} · ${d.title ?? ""}`
              : d.title ||
                  `${t.storyRound} ${d.round ?? (scene === "round-one" ? 1 : 2)}`,
            22,
            27,
            56,
            29,
            120,
          )}
          {text(
            annotation || t.storyBegin,
            34,
            63,
            32,
            11,
            53,
            true,
            "subtitle",
          )}
        </>
      )}
      {screen === 8 && <span className="sb-confetti" aria-hidden="true" />}
      {screen === 8 && (
        <>
          {text(
            d.title ||
              (scene === "leaderboard" ? t.leaderboard : t.correctAnswer),
            32,
            12,
            36,
            13,
            72,
            true,
          )}
          {text(
            scene === "leaderboard" ? teams[0].name : answers[top[0]]?.title,
            29,
            67,
            42,
            11,
            69,
            false,
            "results",
          )}
        </>
      )}
      {screen === 10 && (
        <>
          {text(d.title || t.storyTitle, 25, 31, 50, 22, 104, true)}
          {text(
            annotation || t.storyReady,
            37,
            68,
            26,
            8,
            52,
            true,
            "subtitle",
          )}
        </>
      )}
    </div>
  )
}
