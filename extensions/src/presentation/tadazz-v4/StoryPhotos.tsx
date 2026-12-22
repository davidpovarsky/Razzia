import screens from "../../core/show-themes/story-screens.json" with { type: "json" }
import { useEffect, useState } from "react"
import { StageFitText } from "../stage-fit-text"
import { answerImageTreatmentStyle } from "../../media/answer-image-treatment"
import { storyElapsedSeconds } from "./reference-story/story-clock"
import type { FullShowInput } from "./FullShowScenes"
import { labelsFor } from "./components"
import { ResultCardFill } from "./ResultCardFill"
import { percentagesFor, topIndicesFor, type TadazzV4Scene } from "./types"
import { PlatformButton } from "../platform-controls"
import "./story-photos.css"

function Timer({ data, limit }: { data: FullShowInput; limit: number }) {
  const {
    sceneStartedAt,
    sceneElapsedMs,
    scenePaused,
    deadlineMs,
    remainingSeconds,
    seconds,
    entranceSeconds,
  } = data
  const read = () =>
    limit
      ? Math.max(
          0,
          limit -
            Math.max(
              0,
              storyElapsedSeconds({
                sceneStartedAt,
                sceneElapsedMs,
                scenePaused,
              }) - (limit === 30 ? 1 : 0),
            ),
        )
      : deadlineMs && !scenePaused
        ? Math.max(0, (deadlineMs - Date.now()) / 1000)
        : (remainingSeconds ?? seconds ?? entranceSeconds)
  const [remaining, set] = useState(read)
  useEffect(() => {
    set(read())
    if (scenePaused || (!sceneStartedAt && !deadlineMs)) return
    const id = setInterval(() => set(read()), 100)
    return () => clearInterval(id)
  }, [
    limit,
    sceneStartedAt,
    sceneElapsedMs,
    scenePaused,
    deadlineMs,
    remainingSeconds,
    seconds,
    entranceSeconds,
  ])
  if (remaining == null) return null
  const s = Math.ceil(remaining)
  return (
    <>
      <div
        className="sb-digits"
        data-question-entrance-clock={limit === 0 ? "" : undefined}
        dir="ltr"
      >
        {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
      </div>
      {limit > 0 && (
        <div className="sb-sweep">
          <div
            style={{
              width: (100 * remaining) / limit + "%",
              backgroundColor: remaining <= 10 ? "#ff8054" : "#ffd36b",
            }}
          />
        </div>
      )}
    </>
  )
}

export function StoryPhotos({
  data: d,
  scene,
  motionOwned = false,
}: {
  data: FullShowInput
  scene: TadazzV4Scene
  motionOwned?: boolean
}) {
  const labels = labelsFor(d)
  const limit =
    scene === "story-assembly" ? 30 : scene === "story-live" ? 60 : 0
  const tie = scene === "tie-break",
    winner = scene === "top-pick"
  const result =
    scene === "survey-results" ||
    (scene === "chosen" && Boolean(d.counts?.length))
  const answers = d.answers ?? []
  const best =
    typeof d.topIndex === "number"
      ? [d.topIndex]
      : topIndicesFor(d, answers.length)
  const options = limit
    ? Array.from({ length: 5 }, (_, i) => d.winners?.[i])
    : tie
      ? (d.contestants ?? [])
      : winner
        ? best.map((i) => answers[i])
        : answers
  const percent = percentagesFor(d, answers.length)
  const scored = result && d.mode === "quiz" && Boolean(d.solutions?.length)
  const round = d.storyWinnerRound ?? d.round ?? Math.ceil((d.number || 1) / 5)
  const title = limit
    ? d.title || (limit === 30 ? labels.storyBuild : labels.storyTime)
    : tie
      ? options.length
        ? labels.jointAudienceFavourite
        : labels.noVotes
      : winner
        ? options.length
          ? d.title || labels.mostChosenAnswer
          : labels.noVotes
        : d.question || d.questionImageText || d.title
  return (
    <>
      <img className="sb-art" alt="" src={screens[2].url} />
      <div className="sb-classic-board" aria-hidden="true" />
      <div className="sb-progress" dir="auto">
        {limit || winner || tie
          ? labels.storyRound + " " + round
          : d.number
            ? d.number + " / " + (d.totalQuestions ?? 10)
            : ""}
      </div>
      <div
        className="sb-plaque"
        dir="auto"
        data-testid="tadazz-question-panel"
        data-native-question-heading
        data-studio-element="title"
      >
        <StageFitText
          className="sb-copy"
          text={title ?? ""}
          style={{ fontSize: 78, fontFamily: "Georgia,serif" }}
        />
      </div>
      {limit || (!result && !tie && !winner && scene !== "vote-locked") ? (
        <Timer data={d} limit={limit} />
      ) : (
        <div className="sb-digits">
          {winner && best.length === 1 ? best[0] + 1 : "✦"}
        </div>
      )}
      <div
        className="sb-photos"
        data-stage-answer-group=""
        dir="ltr"
        data-winner={winner && options.length === 1}
        data-enter={
          (!motionOwned || limit > 0 || winner || tie) &&
          !d.cardsAlreadyOnStage &&
          !result &&
          scene !== "story-live" &&
          scene !== "countdown"
        }
      >
        {options.map((a, i) => {
          const role = limit ? d.storyRoles?.[i] : undefined
          const selected = tie
            ? d.resolvedIndex === i
            : d.selectedIndex === i || d.selectedIndices?.includes(i)
          return (
            <PlatformButton
              key={i}
              className={[
                "sb-photo",
                scored && (d.solutions?.includes(i) ? "is-correct" : "is-incorrect"),
              ]
                .filter(Boolean)
                .join(" ")}
              size="sm"
              classNameContent="contents"
              type="button"
              style={{
                animationDelay: i * 95 + "ms",
                borderColor: [
                  "#ef9860",
                  "#c593fb",
                  "#ffda6a",
                  "#fa8daf",
                  "#85edbd",
                ][i % 5],
              }}
              disabled={
                tie
                  ? !d.onResolveTie ||
                    d.scenePaused ||
                    typeof d.resolvedIndex === "number"
                  : !!limit || winner || result || !d.interactive
              }
              data-v4-choice={limit || winner || tie ? undefined : i}
              data-testid={tie ? "host-tie-picture-" + i : "tadazz-card-" + i}
              data-studio-element={"answer:" + i}
              aria-label={i + 1 + " " + (a?.title || labels.noVotes)}
              aria-pressed={selected}
              onClick={() =>
                tie ? d.onResolveTie?.(i) : d.onSelectOption?.(i)
              }
            >
              {result && <ResultCardFill result percentage={percent[i]} />}
              {a?.imageUrl && a.display !== "text" && (
                <img
                  alt={a.alt || a.title}
                  src={a.imageUrl}
                  style={{
                    objectFit: "cover",
                    ...answerImageTreatmentStyle(a.imageTreatment),
                  }}
                />
              )}
              {!winner && !limit && !tie && (
                <span
                  className="sb-token"
                  data-studio-element={"answer-badge:" + i}
                >
                  {i + 1}
                </span>
              )}
              {role && (
                <StageFitText
                  className="sb-copy sb-role"
                  style={{ fontSize: 34 }}
                  text={role}
                />
              )}
              {a?.display !== "image" && (
                <div className="sb-caption" dir="auto">
                  <StageFitText
                    className="sb-copy"
                    minFontSize={14}
                    style={{ fontSize: limit ? 37 : 40 }}
                    sharedAnswer
                    text={a?.title || labels.noVotes}
                  />
                </div>
              )}
              {!winner && !limit && !tie && (
                <div
                  className="sb-result"
                  aria-hidden={!result}
                  style={{
                    visibility:
                      result && d.showPercentages !== false
                        ? "visible"
                        : "hidden",
                  }}
                >
                  <span>{Math.round(percent[i])}%</span>
                </div>
              )}
            </PlatformButton>
          )
        })}
      </div>
      {limit > 0 && d.subtitle && (
        <div className="sb-prompt" dir="auto">
          <StageFitText
            className="sb-copy"
            text={d.subtitle}
            style={{ fontSize: 31 }}
          />
        </div>
      )}
    </>
  )
}
