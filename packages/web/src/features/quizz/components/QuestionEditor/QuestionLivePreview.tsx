import {
  StudioCanvasEditor,
  StudioPreviewAdmission,
} from "../studio/studio-canvas-editor"
import { useStudioPreviewSource } from "../studio/studio-preview-source"
import {
  resolveCardStageAnimations,
  resolveQuestionDecoration,
  resolveShowTheme,
  resolveTadazzStageBackground,
} from "@razzia/extensions/core"
import {
  calculateRevealState,
  RESULT_PERCENTAGE_MS,
  RESULT_CORRECT_EMPHASIS_MS,
  NativeRazziaQuestion,
  NativeQuestionHeading,
  LiveEditorStagePreview,
  createDemoClock,
  observeQuestionPresentation,
  ShowThemeScope,
  showThemeStyle,
  showViewportStyle,
} from "@razzia/extensions/presentation"
import { BackgroundTreatmentLayers } from "@razzia/extensions/presentation/background/BackgroundTreatmentLayers"
import { STATUS } from "@razzia/common/types/game/status"
import {
  QUESTION_LEAD_IN_MS,
  QUESTION_LEAD_IN_SECONDS,
} from "@razzia/common/constants"
import AnswerCountdown from "@razzia/web/features/game/components/AnswerCountdown"
import defaultBackground from "@razzia/web/assets/background.png"
import { getBranding } from "@razzia/web/branding"
import Button from "@razzia/web/components/Button"
import Tooltip from "@razzia/web/components/Tooltip"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import ToggleGroup from "@razzia/web/components/ToggleGroup"
import { NativeGameSurface } from "@razzia/web/features/game/components/tadazz-show/NativeGameLayout"
import { ChoiceResultsView } from "@razzia/web/features/game/components/tadazz-show/choice-results-view"
import { QUESTION_PRESENTATIONS } from "@razzia/web/features/questions/presentation"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useInstalledThemeCatalog } from "../studio/installed-theme-catalog"
import {
  useActiveStudioTheme,
  useStudioEditor,
} from "../studio/studio-editor-context"
import { Eye, EyeOff, RotateCcw } from "lucide-react"
import { useReducedMotion } from "motion/react"
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { useTranslation } from "react-i18next"
import { EditorPreviewViewport } from "./EditorPreviewViewport"
import { EditorCanvasFrame } from "../studio/EditorCanvasFrame"

type PreviewPhase = "question" | "answers" | "results"

/** Native presentational components only: no save, room, score or socket owner. */
export function QuestionLivePreview({
  workspace = false,
}: {
  workspace?: boolean
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const {
    currentQuestion: question,
    currentQuestionId,
    extras,
    gameMode,
  } = useQuizzEditor()
  const {
    defaults,
    timeline,
    selectedTimelineIndex,
    selectedElement,
    canvasEditing,
    setCanvasEditing,
  } = useStudioEditor()
  const activeTheme = useActiveStudioTheme()
  const registry = useInstalledThemeCatalog()
  const reducedMotion = useReducedMotion()
  const [phase, setPhase] = useState<PreviewPhase>("answers")
  const aspect = "16:9" as const
  const [visible, setVisible] = useState(true)
  const [revealed, setRevealed] = useState(false)
  const [replay, setReplay] = useState(0)
  const [animatedQuestion, setAnimatedQuestion] = useState<
    typeof question | null
  >(null)
  const previewRoot = useRef<HTMLDivElement>(null)
  const currentQuestionRef = useRef(question)
  useLayoutEffect(() => {
    currentQuestionRef.current = question
  }, [question])
  const cancelPresentation = useRef<() => void>(() => undefined)
  const [presentedReplay, setPresentedReplay] = useState<number | null>(null)
  const [previewClock] = useState(() => createDemoClock())
  const [playback, setPlayback] = useState(() => previewClock.snapshot())
  const [previousQuestionId, setPreviousQuestionId] =
    useState(currentQuestionId)
  const survey = (question.playMode ?? gameMode) === "survey"
  const resultDurationMs =
    RESULT_PERCENTAGE_MS + (survey ? 0 : RESULT_CORRECT_EMPHASIS_MS)

  if (currentQuestionId !== previousQuestionId) {
    setPreviousQuestionId(currentQuestionId)
    setAnimatedQuestion(null)
    setPhase("answers")
    setRevealed(false)
  }

  useEffect(() => {
    cancelPresentation.current()
    previewClock.pause()
  }, [currentQuestionId, previewClock])
  useEffect(() => {
    if (animatedQuestion !== question) {
      cancelPresentation.current()
      previewClock.pause()

      return
    }

    let timer: ReturnType<typeof setTimeout> | undefined = undefined
    const tick = () => {
      const current = previewClock.snapshot()
      const finishAt =
        current.deadlineMs === null
          ? null
          : current.deadlineMs + resultDurationMs
      setPlayback(current)

      if (current.elapsedMs >= QUESTION_LEAD_IN_MS) {
        setPhase(
          current.deadlineMs !== null && current.elapsedMs >= current.deadlineMs
            ? "results"
            : "answers",
        )
      }

      if (finishAt !== null && current.elapsedMs >= finishAt) {
        setCanvasEditing(true)
      }

      if (finishAt === null || current.elapsedMs < finishAt) {
        let boundary = finishAt

        if (current.elapsedMs < QUESTION_LEAD_IN_MS) {
          boundary = QUESTION_LEAD_IN_MS
        } else if (
          current.deadlineMs !== null &&
          current.elapsedMs < current.deadlineMs
        ) {
          boundary = current.deadlineMs
        }

        timer = setTimeout(
          tick,
          boundary === null
            ? 50
            : Math.min(50, Math.max(0, boundary - current.elapsedMs)),
        )
      }
    }
    tick()

    return () => clearTimeout(timer)
  }, [
    animatedQuestion,
    question,
    previewClock,
    replay,
    resultDurationMs,
    setCanvasEditing,
  ])
  useEffect(() => () => cancelPresentation.current(), [])
  useEffect(() => {
    if (!visible) {
      cancelPresentation.current()
    }
  }, [visible])
  const onQuestionCommitted = useCallback(
    (committedReplay: number) => {
      const root = previewRoot.current

      if (
        !root ||
        !visible ||
        animatedQuestion !== question ||
        phase !== "question" ||
        committedReplay !== replay ||
        !previewClock.snapshot().paused
      ) {
        return
      }

      cancelPresentation.current()
      cancelPresentation.current = observeQuestionPresentation(
        root,
        () => {
          if (
            currentQuestionRef.current !== question ||
            previewClock.snapshot().epoch !== committedReplay
          ) {
            return
          }

          // Commit the visible reading phase before starting its one clock.
          // Renderer loading and opacity-zero entrance frames consume no reading time.
          flushSync(() => setPresentedReplay(committedReplay))
          previewClock.play()
          setPlayback(previewClock.snapshot())
        },
        { packageReady: true },
      )
    },
    [animatedQuestion, phase, previewClock, question, replay, visible],
  )
  const replayQuestion = () => {
    setCanvasEditing(false)
    cancelPresentation.current()
    setPresentedReplay(null)
    previewClock.replay()

    if (question.time > 0) {
      previewClock.startVoting(question.time, QUESTION_LEAD_IN_MS)
    }

    setPlayback(previewClock.snapshot())
    setPhase("question")
    setAnimatedQuestion(question)
    setReplay((value) => value + 1)
  }
  const selectPhase = (next: PreviewPhase) => {
    setCanvasEditing(true)
    cancelPresentation.current()
    previewClock.pause()
    setAnimatedQuestion(null)
    setPhase(next)
  }
  const perQuestion = extras?.perQuestion[currentQuestionId]
  const visuals = perQuestion?.answerVisuals
  const animations = resolveCardStageAnimations({
    questionEntrance: perQuestion?.questionEntrance,
    stageAnimations: perQuestion?.stageAnimations,
    globalStageAnimations: defaults.stageAnimations,
  })
  const decoration = resolveQuestionDecoration({
    cardDecoration: perQuestion?.questionDecoration,
    globalDecoration: defaults.questionDecoration,
  })
  const theme = resolveShowTheme({
    selection: activeTheme,
    scope: perQuestion?.themeOverrides,
    role: "manager",
    registry,
  })
  const background = resolveTadazzStageBackground({
    settings: defaults.tadazzBackground,
    cardBackground: perQuestion?.background,
    originalUrl: getBranding()?.background ?? defaultBackground,
    reducedMotion: true,
  })
  const fallbackBackground =
    background.source === "original"
      ? showViewportStyle(theme, null, STATUS.SHOW_QUESTION)
      : undefined
  const hasBackgroundLayers =
    !fallbackBackground && Boolean(background.fill ?? background.treatment)
  const imageBackground = background.url
    ? `url(${JSON.stringify(background.url)})`
    : undefined
  const title =
    question.question ||
    t(
      "extensions:editorPreview.emptyQuestion",
      "Your question will appear here",
    )
  const answers = question.answers.map(
    (answer, number) =>
      answer ||
      t("extensions:editorPreview.emptyAnswer", {
        number: number + 1,
        defaultValue: "Answer {{number}}",
      }),
  )
  const Answer = QUESTION_PRESENTATIONS[question.type].AnswerComponent
  const key = `${currentQuestionId}:${replay}`
  const resultData = {
    question: title,
    answers,
    responses: {},
    type: question.type,
    solutions: survey ? [] : question.solutions,
    options: question.options,
  }
  const percentages = Object.fromEntries(answers.map((_, index) => [index, 0]))
  const reveal =
    question.media?.type === "image" ? perQuestion?.reveal : undefined
  const revealTime = revealed ? (reveal?.durationMs ?? 0) : 0

  const {
    source: authoredSource,
    themeRegistry,
    appearance,
    appearances,
    packageContext,
    admission,
  } = useStudioPreviewSource()
  const [previousElement, setPreviousElement] = useState(selectedElement)

  if (selectedElement !== previousElement) {
    setPreviousElement(selectedElement)

    if (selectedElement === "results") {
      setPhase("results")
    } else if (
      selectedElement === "timer" ||
      selectedElement === "answers" ||
      selectedElement?.startsWith("answer")
    ) {
      setPhase("answers")
    }
  }

  const [previousCanvasEditing, setPreviousCanvasEditing] =
    useState(canvasEditing)

  if (canvasEditing !== previousCanvasEditing) {
    setPreviousCanvasEditing(canvasEditing)

    if (canvasEditing) {
      setAnimatedQuestion(null)
    }
  }

  useEffect(() => {
    if (canvasEditing) {
      cancelPresentation.current()
      previewClock.pause()
    }
  }, [canvasEditing, previewClock])
  const authoredKey = `Q${String(timeline.slice(0, selectedTimelineIndex + 1).filter((item) => item.kind === "question").length).padStart(2, "0")}`

  let votingDeadlineMs = question.time > 0 ? question.time * 1000 : null

  if (animatedQuestion === question) {
    votingDeadlineMs = playback.deadlineMs
  }

  if (phase !== "answers") {
    votingDeadlineMs = null
  }

  let votingSeconds = question.time > 0 ? question.time : null

  if (
    votingSeconds !== null &&
    animatedQuestion === question &&
    playback.deadlineMs !== null
  ) {
    votingSeconds = Math.max(
      0,
      Math.ceil((playback.deadlineMs - playback.elapsedMs) / 1000),
    )
  }

  // A result frame starts at zero after voting; manual tabs retain their final snapshot.
  let previewElapsedMs = 0

  if (animatedQuestion === question) {
    if (phase === "results") {
      previewElapsedMs = Math.max(
        0,
        playback.elapsedMs - (playback.deadlineMs ?? 0),
      )
    } else {
      previewElapsedMs = playback.elapsedMs
    }
  } else if (phase === "results") {
    previewElapsedMs = resultDurationMs
  }

  const stageContent = (
    <StudioCanvasEditor
      editableElements={appearance?.document.editableElements}
    >
      <ShowThemeScope theme={theme}>
        <div
          ref={previewRoot}
          data-testid="question-preview-native-stage"
          data-show-theme={theme.definition.id}
          style={showThemeStyle(theme)}
          className="overflow-hidden rounded-xl"
        >
          <EditorPreviewViewport
            aspect={aspect}
            animate={!reducedMotion && animatedQuestion === question}
          >
            <div
              className="bg-secondary absolute inset-0"
              style={
                fallbackBackground ?? {
                  backgroundImage: hasBackgroundLayers
                    ? "none"
                    : imageBackground,
                  backgroundSize: background.fit,
                  backgroundPosition:
                    perQuestion?.background?.position ?? "center",
                }
              }
            >
              {hasBackgroundLayers && (
                <BackgroundTreatmentLayers
                  url={background.url}
                  fill={background.fill}
                  fit={background.fit}
                  position={background.position}
                  overlayOpacity={background.overlayOpacity}
                  treatment={background.treatment}
                  foreground={theme.definition.tokens.foreground}
                  reducedMotion={
                    Boolean(reducedMotion) || animatedQuestion !== question
                  }
                />
              )}
            </div>
            {!hasBackgroundLayers && background.overlayOpacity > 0 && (
              <div
                className="pointer-events-none absolute inset-0 bg-black"
                style={{
                  opacity: background.overlayOpacity,
                }}
              />
            )}
            <StudioPreviewAdmission admission={admission}>
              <LiveEditorStagePreview
                source={authoredSource}
                themeRegistry={themeRegistry}
                appearance={appearance}
                appearances={appearances}
                packageContext={packageContext}
                authoredKey={authoredKey}
                phase={phase === "answers" ? "voting" : phase}
                locale={defaults.presentationLocale ?? i18n.language}
                timeline={timeline}
                paused={animatedQuestion !== question}
                elapsedMs={previewElapsedMs}
                deadlineMs={votingDeadlineMs}
                replay={replay}
                mediaRevealed={revealed}
                onQuestionCommitted={onQuestionCommitted}
              >
                <NativeGameSurface
                  theme={theme}
                  beforeGame={false}
                  answerEntrancePlayback={
                    phase === "answers"
                      ? {
                          epoch: key,
                          paused: animatedQuestion !== question,
                          elapsedMs: playback.elapsedMs,
                        }
                      : undefined
                  }
                >
                  <NativeQuestionHeading
                    question={title}
                    stageAnimations={animations}
                    questionDecoration={decoration}
                    epoch={key}
                    titleTestId="question-preview-title"
                    controlledTimeMs={playback.elapsedMs}
                    controlledPaused={animatedQuestion !== question}
                  />
                  {phase === "question" && (
                    <>
                      <NativeRazziaQuestion
                        hideHeading
                        data={{
                          question: title,
                          media: question.media,
                          cooldown: QUESTION_LEAD_IN_SECONDS,
                        }}
                        stageAnimations={animations}
                        questionDecoration={decoration}
                        epoch={key}
                        reveal={reveal}
                        isManuallyRevealed={revealed}
                        controlledTimeMs={0}
                        controlledPaused
                        revealTimeMs={revealTime}
                      />
                      {question.media && question.media.type !== "image" && (
                        <div className="relative z-10 mx-auto flex w-full justify-center">
                          <QuestionMedia
                            media={question.media}
                            autoPlay={false}
                            alt={title}
                          />
                        </div>
                      )}
                    </>
                  )}
                  {phase === "results" &&
                    (question.type === "estimation" ? (
                      <QUESTION_PRESENTATIONS.estimation.ResponsesComponent
                        data={resultData}
                      />
                    ) : (
                      <ChoiceResultsView
                        hideHeading
                        data={resultData}
                        extensionState={{
                          epoch: replay,
                          questionId: currentQuestionId,
                          pause: {
                            paused: animatedQuestion !== question,
                            remainingMs: null,
                            deadline: null,
                            phase: "responses",
                            epoch: replay,
                          },
                          extras: {
                            stageAnimations: perQuestion?.stageAnimations,
                            questionEntrance: perQuestion?.questionEntrance,
                            defaults,
                          },
                        }}
                        reveal={{
                          answerVisuals: visuals,
                          isSurvey: survey,
                          revealDistribution: undefined,
                          targetPercentages: percentages,
                          elapsedMs: previewElapsedMs,
                          timelineState: calculateRevealState(
                            {
                              timelineKey: key,
                              startedAt: 0,
                              targetPercentages: percentages,
                              reducedMotion:
                                Boolean(reducedMotion) ||
                                animatedQuestion !== question,
                              isSurvey: survey,
                            },
                            previewElapsedMs,
                          ),
                        }}
                      />
                    ))}
                  {phase === "answers" && (
                    <>
                      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-3">
                        {question.media && (
                          <QuestionMedia
                            media={question.media}
                            alt={title}
                            autoPlay={false}
                            reveal={reveal}
                            isManuallyRevealed={revealed}
                            controlledTimeMs={revealTime}
                            isManager
                          />
                        )}
                      </div>
                      <Answer
                        key={currentQuestionId}
                        answers={answers}
                        options={question.options}
                        visuals={visuals}
                        stageAnimations={animations}
                        animationEpochKey={key}
                        onSubmit={() => undefined}
                        readOnly
                      />
                      <AnswerCountdown
                        seconds={votingSeconds}
                        totalSeconds={question.time}
                        variant="display"
                      />
                    </>
                  )}
                </NativeGameSurface>
              </LiveEditorStagePreview>
            </StudioPreviewAdmission>
          </EditorPreviewViewport>
        </div>
      </ShowThemeScope>
    </StudioCanvasEditor>
  )

  return (
    <section
      data-testid="question-live-preview"
      data-question-id={currentQuestionId}
      data-preview-phase={
        phase === "question" &&
        animatedQuestion === question &&
        presentedReplay !== replay
          ? "preparing"
          : phase
      }
      className={
        workspace
          ? "native-question-preview relative z-10"
          : "border-accent bg-background relative z-10 flex min-w-0 flex-col gap-3 self-start rounded-xl border p-3 shadow-sm sm:p-4"
      }
      aria-labelledby={workspace ? undefined : id}
      aria-label={
        workspace
          ? t("extensions:editorPreview.title", "Live preview")
          : undefined
      }
    >
      {!workspace && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id={id}
            className="text-foreground flex items-center gap-2 text-sm font-bold"
          >
            <Eye className="size-4" aria-hidden="true" />
            {t("extensions:editorPreview.title", "Live preview")}
          </h2>
          <Button
            type="button"
            size="sm"
            className="bg-accent text-foreground"
            aria-expanded={visible}
            aria-controls={`${id}-content`}
            onClick={() => setVisible((value) => !value)}
          >
            {visible ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
            {visible
              ? t("extensions:editorPreview.hide", "Hide preview")
              : t("extensions:editorPreview.show", "Show preview")}
          </Button>
        </div>
      )}
      {(visible || workspace) && (
        <div
          id={`${id}-content`}
          className={
            workspace
              ? "native-question-preview-content"
              : "flex min-w-0 flex-col gap-3"
          }
        >
          {!workspace && (
            <p className="text-muted-foreground text-xs">
              {t(
                "extensions:editorPreview.description",
                "Updates as you edit. No save or live game is needed.",
              )}
            </p>
          )}
          <div
            className={
              workspace
                ? "native-question-preview-tools"
                : "flex flex-wrap items-center justify-between gap-2"
            }
          >
            <ToggleGroup
              value={phase}
              onChange={selectPhase}
              className={
                workspace
                  ? "h-9 shrink-0"
                  : "h-auto min-h-10 max-w-full flex-wrap"
              }
              items={[
                {
                  value: "question",
                  label: t("extensions:editorPreview.question", "Question"),
                },
                {
                  value: "answers",
                  label: t("extensions:editorPreview.answers", "Answers"),
                },
                {
                  value: "results",
                  label: t("extensions:editorPreview.results", "Results"),
                },
              ]}
              itemMetadata={(value) => ({
                "data-testid": `question-preview-phase-${value}`,
              })}
            />
            <div className="ms-auto flex shrink-0 items-center gap-1">
              <Tooltip content={t("extensions:editorPreview.replay")}>
                <Button
                  type="button"
                  size="sm"
                  className="bg-accent text-foreground focus-visible:outline-primary h-9 w-9 shrink-0 p-0 focus-visible:outline-2"
                  aria-label={t("extensions:editorPreview.replay")}
                  data-testid="question-preview-replay"
                  onClick={replayQuestion}
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                </Button>
              </Tooltip>
              {reveal && reveal.effect !== "none" && phase !== "results" && (
                <Tooltip
                  content={t(
                    revealed
                      ? "extensions:editorPreview.resetImage"
                      : "extensions:editorPreview.showImage",
                  )}
                >
                  <Button
                    type="button"
                    size="sm"
                    className="bg-accent text-foreground focus-visible:outline-primary h-9 w-9 shrink-0 p-0 focus-visible:outline-2"
                    aria-label={t(
                      revealed
                        ? "extensions:editorPreview.resetImage"
                        : "extensions:editorPreview.showImage",
                    )}
                    aria-pressed={revealed}
                    data-testid="question-preview-reveal"
                    onClick={() => setRevealed((value) => !value)}
                  >
                    {revealed ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                </Tooltip>
              )}
            </div>
          </div>
          {workspace ? (
            <EditorCanvasFrame aspect={aspect}>
              {stageContent}
            </EditorCanvasFrame>
          ) : (
            stageContent
          )}
        </div>
      )}
    </section>
  )
}
