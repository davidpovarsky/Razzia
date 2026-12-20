import { requireLibraryValue } from "../../../core/show-library/required"
// oxlint-disable typescript/no-unnecessary-condition -- Chapter navigation indexes may be absent at runtime.
import { canSeekChapter } from "./contracts"
import {
  chapterKeyTarget,
  isSeekableMediaTime,
  previewNavigation,
} from "./timeline-input"
import type { GamePreviewController } from "./use-game-preview"
import { useEffect, useRef, useState } from "react"

export function PreviewTimeline({
  controller,
}: {
  controller: GamePreviewController
}) {
  const { session, state, text, run } = controller
  const navigation = session ? previewNavigation(session) : null
  const index =
    navigation && state.status === "ready"
      ? navigation.indexOf(state.snapshot.chapterId)
      : 0
  const requested = useRef(index)
  const intent = useRef(0),
    seeking = useRef(false)
  const [pendingIndex, setPendingIndex] = useState<number | null>(null)
  useEffect(() => {
    intent.current += 1
    seeking.current = false
    setPendingIndex(null)

    return () => {
      intent.current += 1
      seeking.current = false
    }
  }, [session])

  if (!session || !navigation || state.status !== "ready" || !text) {
    return null
  }

  if (state.snapshot.screenPhase === "lobby") {
    return (
      <div className="game-preview-timeline" role="status">
        {text("lobby")}
      </div>
    )
  }

  const { stops } = navigation
  const chapter = stops[index]

  if (!chapter) {
    return null
  }

  const seek = (target: number, keepPlaying = false) => {
    const next = stops[target]

    if (next && canSeekChapter(session, next)) {
      intent.current += 1

      const ticket = intent.current
      seeking.current = true
      requested.current = target
      setPendingIndex(target)
      const continuePlaying =
        next.phase !== "platformClosing" &&
        (keepPlaying || session.source.kind === "published-demo") &&
        !session.snapshot().clock.paused
      void run(async (s, signal) => {
        await s.seekChapter(next.id, signal)
        signal.throwIfAborted()

        if (continuePlaying) {
          await s.play(signal)
        }
      }).finally(() => {
        if (ticket !== intent.current) {
          return
        }

        seeking.current = false
        setPendingIndex(null)
      })
    }
  }
  const inputIndex = pendingIndex ?? index
  const inputChapter = stops[inputIndex] ?? chapter
  const slides = stops.flatMap((chapter, index) =>
    canSeekChapter(session, chapter) ? [{ chapter, index }] : [],
  )
  const phaseLabel: Record<string, string> = {
    opening: text("phaseOpening"),
    question: text("phaseQuestion"),
    answerCards: text("phaseAnswerCards"),
    voting: text("phaseVoting"),
    voteLocked: text("phaseVoteLocked"),
    results: text("phaseResults"),
    leaderboard: text("phaseLeaderboard"),
    interimResults: text("phaseInterimResults"),
    transition: text("phaseTransition"),
    closing: text("phaseClosing"),
    platformClosing: text("phasePlatformClosing"),
    animation: text("phaseAnimation"),
    media: text("phaseMedia"),
    countdown: text("phaseCountdown"),
    answerRecap: text("phaseAnswerRecap"),
  }

  return (
    <div className="game-preview-timeline">
      {slides.length > 1 && (
        <select
          className="game-preview-slide-picker"
          aria-label={text("chapters")}
          data-testid="game-preview-slide-picker"
          disabled={controller.pending}
          value={inputIndex}
          onChange={(event) => seek(Number(event.currentTarget.value), true)}
        >
          {slides.map((entry, position) => (
            <option
              key={entry.chapter.id}
              value={entry.index}
              data-phase={entry.chapter.phase}
            >
              {position + 1}. {entry.chapter.title}
              {phaseLabel[entry.chapter.phase]
                ? ` · ${phaseLabel[entry.chapter.phase]}`
                : ""}
            </option>
          ))}
        </select>
      )}
      <div className="game-preview-segments" aria-hidden="true">
        {stops.map((item, n) => (
          <span key={item.id} data-passed={n <= index || undefined} />
        ))}
      </div>
      <input
        type="range"
        min={0}
        max={stops.length - 1}
        step={1}
        value={inputIndex}
        aria-busy={controller.pending}
        aria-label={text("chapters")}
        aria-valuetext={`${controller.pending ? `${text("loading")} ` : ""}${text("chapter", { number: inputIndex + 1, count: stops.length, title: `\u2068${inputChapter.title}\u2069` })}`}
        disabled={!canSeekChapter(session, chapter)}
        onPointerDown={(event) => {
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => seek(Number(event.target.value))}
        onKeyDown={(event) => {
          // React can commit an older pending=false frame between key events.
          // Keep the user's latest in-flight intent until that exact seek settles.
          const current = seeking.current
            ? requested.current
            : navigation.indexOf(session.snapshot().chapterId)
          const target = chapterKeyTarget(event.key, current, stops.length)

          if (target !== null) {
            event.preventDefault()
            event.stopPropagation()
            seek(target)
          }
        }}
      />
      <output>
        {text("chapter", {
          number: index + 1,
          count: stops.length,
          title: `\u2068${chapter.title}\u2069`,
        })}
      </output>
      {session.seekMedia &&
        state.snapshot.media &&
        state.snapshot.media.seekable.length > 0 && (
          <label className="game-preview-media-position">
            <span>{text("mediaSeek")}</span>
            <input
              type="range"
              aria-label={text("mediaSeek")}
              min={0}
              max={state.snapshot.media.durationSeconds}
              step={0.1}
              value={state.snapshot.media.timeSeconds}
              onChange={(event) => {
                const seconds = Number(event.target.value)

                if (isSeekableMediaTime(state.snapshot.media, seconds)) {
                  void run((s, signal) =>
                    requireLibraryValue(s.seekMedia?.bind(s))(seconds, signal),
                  )
                }
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
            />
          </label>
        )}
    </div>
  )
}
