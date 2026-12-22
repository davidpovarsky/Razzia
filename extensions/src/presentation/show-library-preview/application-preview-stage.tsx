import { isStaffClosingPrelude } from "../../core/staff-scene-motion"
import { StaffPartyClosingSweep } from "../package-runtime/staff-party-motion"
import { SceneHandoff, useWarmNextMedia } from "../scene-handoff"
import { authoredCelebrationRound } from "../../core/celebration-round"
import { authoredPerfectPairRound } from "../../core/perfect-pair-scene"
import { isPerfectPairTheme } from "../../core/show-themes/perfect-pair-theme"
import { isManualBirthdayTribute } from "../../core/birthday-scene"
import { BirthdayTributeSweep } from "../celebrations/BirthdayMotion"
import { StoryPreviewClock } from "../tadazz-v4/StoryOpening"
import { applicationCardThemeScope } from "../../core/show-library/application-composition-pin"
import {
  resolveSequenceTheme,
  hasThemeSequence,
} from "../../core/show-themes/sequence"
import { authoredQuestionSolutions } from "../../core/authored-question-values"
import { TadazzEstimationResultScreen } from "../../../../packages/web/src/features/game/components/tadazz-show/TadazzEstimationResultScreen"
import { TadazzEstimationPad } from "../../../../packages/web/src/features/game/components/tadazz-show/TadazzAnswerPad"
import NativeButton from "../../../../packages/web/src/components/Button"
import { flushSync } from "react-dom"
import { I18nextProvider } from "react-i18next"
import { NativeClassicLobbyPanel } from "./native-room-panel"
import { previewRoom } from "./preview-room"
import { RoomFooter } from "../../../../packages/web/src/features/game/components/tadazz-show/RoomJoinLine"
import { NativeClassicPlayerResult } from "./native-player-result"
// oxlint-disable typescript/no-unnecessary-condition -- Sparse chapter arrays and asynchronous stage completion require runtime guards.
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { authoredShowToNativeBundleDraft } from "../../core/show-authoring-convert"
import {
  applicationChapterPhase,
  compileFullShowPreviewTimeline,
} from "../../core/show-library/full-show-preview-timeline"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
} from "../../core/show-themes/resolve"
import { resolveStageLook } from "../../core/stage-look"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import {
  ShowThemeScope,
  showThemeStyle,
  themeAdapterAsset,
} from "../show-themes/context"
import { authoredBig12Round, BIG12_DESIGN_ID } from "../../core/big12-scene"
import type { ScenePresenterProps } from "../scene-presenter"
import { NativeClassicScene } from "./native-classic-scene"
import { usesAuthoredNativeInterim } from "../../core/show-themes/native-interim"
import { themeSlotForSceneKind } from "../show-themes/scene"
import { TadazzV4StageAdapter } from "../tadazz-show/TadazzV4StageAdapter"
import { PlatformOpeningIdent } from "../platform-opening-ident"
import { createPlatformAudioExtras } from "../../core/platform-audio-defaults"
import type {
  StageQuestion,
  TadazzStageHandle,
} from "../tadazz-show/TadazzStage"
import {
  collapseForResume,
  planTransition,
  runSteps,
  showSceneTransitionIdentity,
  type StageStep,
} from "../tadazz-show/show-director"
import type { ShowScene } from "../tadazz-show/presentation-scene"
import { previewNativeLabels } from "./i18n"
import {
  ApplicationComposition,
  admittedApplicationTemplate,
} from "./application-composition"
import { RazziaApplicationStage } from "./razzia-application-stage"
import type { PreviewPhase } from "../../core/show-library/primitives"
import { resolveTadazzStageBackground } from "../../core/tadazz-appearance"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import { AudioCuePlayer } from "../audio-cue-player"
import { isAudioEffectAllowed } from "../../core/audio-playback-context"
import { resolveTadazzAudioPolicy } from "../tadazz-audio-policy"
import type { CueId } from "../../core/constants"
import { NativeQuestionMedia } from "../tadazz-show/native-question-media"
import { stageOwnsQuestionImage } from "./question-media-owner"
import { createPreviewStageContinuity } from "./preview-stage-continuity"
import {
  createShowThemeRegistry,
  type ShowThemeRegistry,
} from "../../core/show-themes/registry"
import { PackageApplicationPreviewStage } from "./package-application-stage"
import { observeQuestionPresentation } from "../question-lead-in"
import { isOriginalThemeId } from "../../core/show-themes/original-theme-families"
import { previewCountdownRemainingMs } from "./preview-clock"
import { previewSampleSceneData } from "./preview-sample-scene-data"
import { AtelierBrush } from "../package-runtime/AtelierBrush"
import { TadazzQuestionTransition } from "../tadazz-show/question-transition"
import { PLATFORM_CLOSING_HOLD_MS, PLATFORM_OPENING_DURATION_MS } from "../../core/platform-opening"
import { PlatformClosingBoundary } from "../platform-closing"

// First-party native stage only. The host admits exact built bytes and account assets
// before mounting. This component has no room/socket/score/telephone transport.
//
interface ApplicationPreviewStageProps {
  frame: ApplicationPreviewFrame
  /** Account catalog for trusted native adapters; executable themes still need a package receipt. */
  themeRegistry?: ShowThemeRegistry
  questionPosition?: { number: number; total: number }
  activeSceneData?: ScenePresenterProps["activeSceneData"]
  onCommitted: () => void
  onUnavailable: () => void
}

const platformOpeningAudio = createPlatformAudioExtras()

function PreviewPlatformOpening({
  frame,
  onCommitted,
}: Pick<ApplicationPreviewStageProps, "frame" | "onCommitted">) {
  useLayoutEffect(onCommitted, [onCommitted])
  const track = platformOpeningAudio.soundtrack?.openingIntro
  const showTrack = track?.url ? {
    key: "platform-opening:" + frame.clock.epoch,
    url: track.url,
    volume: track.volume,
    startOffsetSeconds: track.startOffsetSeconds,
    elapsedMs: frame.clock.elapsedMs,
    durationMs: Math.min(track.maxDurationMs ?? PLATFORM_OPENING_DURATION_MS, PLATFORM_OPENING_DURATION_MS),
    loop: track.loop,
  } : null

  return (
    <>
      <PlatformOpeningIdent
        elapsedMs={frame.clock.elapsedMs}
        paused={frame.clock.paused}
        reducedMotion={frame.reducedMotion}
      />
      <AudioCuePlayer
        audioContext={frame.audioContext}
        audioExtras={platformOpeningAudio}
        showTrack={showTrack}
        soundtrackSlot="openingIntro"
        gameId="read-only-preview"
        phase="platform-opening"
        epoch={frame.clock.epoch}
        muted={!frame.soundEnabled}
        paused={frame.clock.paused || !frame.soundEnabled}
        autoPlay={frame.soundEnabled}
      />
    </>
  )
}

export function ApplicationPreviewStage(props: ApplicationPreviewStageProps) {
  const { frame, themeRegistry } = props
  const chapters = useMemo(
    () => compileFullShowPreviewTimeline(frame.show),
    [frame.show],
  )
  const index = frame.stagePhase || frame.platformOpening
    ? -1
    : (chapters[frame.chapterIndex]?.cardIndex ?? -1)
  const registry = useMemo(
    () =>
      themeRegistry ??
      createShowThemeRegistry(frame.packageContext?.definitions),
    [themeRegistry, frame.packageContext?.definitions],
  )
  const selection = useMemo(
    () => resolveSequenceTheme(frame.show.defaults, frame.show.cards, index),
    [frame.show, index],
  )
  const definition = selection
    ? registry.get(selection.id, selection.version)
    : registry.classic()

  useWarmNextMedia(frame.show.cards[index + 1])

  if (frame.platformOpening === "active") {
    return (
      <PreviewPlatformOpening frame={frame} onCommitted={props.onCommitted} />
    )
  }

  const stage = frame.packageContext && definition?.kind === "sandboxed-react" ? (
    <PackageApplicationPreviewStage
      {...props}
      renderNative={(nativeFrame) => (
        <NativeApplicationPreviewStage {...props} frame={nativeFrame} />
      )}
    />
  ) : (
    <NativeApplicationPreviewStage {...props} themeRegistry={registry} />
  )

  const preview = frame.lobbyPreview && frame.role !== "player" &&
    !frame.stagePhase && frame.platformClosing !== "active" &&
    (frame.lobbyPreview.showStrip ?? frame.show.defaults?.lobby?.showConnectionStrip ?? true)
    ? previewRoom(frame)
    : undefined
  const previewVoting = chapters[frame.chapterIndex]?.phase === "voting"
  const outgoingCard = frame.show.cards[index]
  const birthdaySweep =
    frame.platformClosing === "active" &&
    definition?.id === "birthday-spotlight" &&
    isManualBirthdayTribute(outgoingCard)
  const staffSweep =
    frame.platformClosing === "active" &&
    isStaffClosingPrelude(definition, outgoingCard)

  return (
    <PlatformClosingBoundary
      elapsedMs={
        frame.platformClosing === "active"
          ? (birthdaySweep || staffSweep ? 0 : PLATFORM_CLOSING_HOLD_MS) +
            frame.clock.elapsedMs
          : null
      }
      prelude={
        staffSweep ? (
          <StaffPartyClosingSweep
            elapsedMs={frame.clock.elapsedMs}
            paused={frame.clock.paused}
          />
        ) : birthdaySweep ? (
          <BirthdayTributeSweep
            elapsedMs={frame.clock.elapsedMs}
            paused={frame.clock.paused}
          />
        ) : undefined
      }
      suppressAuthoredCurtain={frame.platformClosing === "upcoming"}
      reducedMotion={frame.reducedMotion}
    >
      <SceneHandoff identity={JSON.stringify([frame.stagePhase, frame.chapterIndex, frame.platformClosing])} reduced={frame.reducedMotion} />
      {preview ? (
        <div className="tdz-preview-with-strip">
          <div>{stage}</div>
          <RoomFooter
            connected={preview.count}
            answered={0}
            voting={previewVoting}
            stageJoin={preview.join}
            theme={definition?.tokens}
            recentPlayers={preview.recentPlayers}
            translate={previewNativeLabels(frame.locale).i18n.t}
          />
        </div>
      ) : (
        stage
      )}
    </PlatformClosingBoundary>
  )
}

function NativeApplicationPreviewStage({
  frame,
  themeRegistry,
  questionPosition,
  activeSceneData: suppliedSceneData,
  onCommitted,
  onUnavailable,
}: ApplicationPreviewStageProps) {
  const stage = useRef<TadazzStageHandle>(null)
  const chapters = useMemo(
    () => compileFullShowPreviewTimeline(frame.show),
    [frame.show],
  )
  const bundle = useMemo(
    () => authoredShowToNativeBundleDraft(frame.show, "preview"),
    [frame.show],
  )
  const chapter = chapters[frame.chapterIndex]
  const card = chapter ? frame.show.cards[chapter.cardIndex] : undefined
  const activeSelection = useMemo(
    () =>
      resolveSequenceTheme(
        frame.show.defaults,
        frame.show.cards,
        frame.stagePhase === "lobby" ? -1 : (chapter?.cardIndex ?? -1),
      ),
    [frame.show, chapter?.cardIndex, frame.stagePhase],
  )
  const phase: PreviewPhase =
    frame.stagePhase ??
    applicationChapterPhase(chapter?.phase ?? "question", frame.role)
  const template = useMemo(
    () => admittedApplicationTemplate(frame, phase),
    [
      frame.appearance,
      frame.role,
      phase,
      frame.chapterIndex,
      frame.show,
      frame.scopeIds,
      frame.stagePhase,
    ],
  )
  const rootComponent = template?.nodes.find(
    (node) => node.nodeId === template.rootNodeId,
  )?.component.id
  const rootFit = template?.nodes.find(
    (node) => node.nodeId === template.rootNodeId,
  )?.props.fit
  const registry = useMemo(
    () =>
      themeRegistry ??
      createShowThemeRegistry(frame.packageContext?.definitions),
    [frame.packageContext, themeRegistry],
  )
  const mixedAppearance =
    frame.appearance && hasThemeSequence(frame.show.cards)
      ? frame.appearance
      : undefined
  // The wire decoder creates a fresh scope map on clock updates. Only the
  // active card binding is relevant to the resolved theme and stage lifecycle.
  const cardScopeId = card
    ? (frame.scopeIds?.[card.key] ?? card.key)
    : undefined
  const theme = useMemo(() => {
    const selection = mixedAppearance?.document.selection ?? activeSelection
    let scope: unknown = undefined

    if (!frame.stagePhase) {
      scope = mixedAppearance
        ? applicationCardThemeScope(
            mixedAppearance,
            cardScopeId,
            card?.themeOverrides,
          )
        : card?.themeOverrides
    }

    return resolveShowTheme({
      selection,
      scope,
      role: frame.role,
      registry,
      editableElements: frame.appearance?.document.editableElements,
    })
  }, [
    activeSelection,
    mixedAppearance,
    cardScopeId,
    card,
    frame.role,
    frame.stagePhase,
    registry,
    frame.appearance?.document.editableElements,
  ])
  const celebrationResult = useMemo(() => {
    const themeId = frame.show.defaults?.showTheme?.id
    if (
      (themeId !== "the-big-12" &&
        themeId !== "birthday-spotlight" &&
        themeId !== "through-the-years" &&
        !isPerfectPairTheme(theme.definition)) ||
      !chapter ||
      !card
    ) {
      return undefined
    }

    const remaining = frame.show.cards.slice(chapter.cardIndex + 1)
    const afterLastQuestion = !remaining.some(
      (next) => next.kind === "quiz" || next.kind === "survey",
    )

    if (card.kind === "leaderboard") {
      const final =
        afterLastQuestion &&
        !remaining.some((next) => next.kind === "leaderboard")

      return final ? "podium" : "leaderboard"
    }

    if (
      card.kind === "animation" &&
      card.preset === "grand-finale" &&
      afterLastQuestion
    ) {
      return "winner"
    }

    if (card.kind === "closing") {
      return "closing"
    }

    return undefined
  }, [card, chapter, frame.show.cards, frame.show.defaults?.showTheme?.id, theme.definition])

  const activeSceneData = useMemo(
    () =>
      previewSampleSceneData(card?.kind, suppliedSceneData, {
        locale: frame.locale,
        celebration: celebrationResult,
        scored: frame.show.cards.some((item) => item.kind === "quiz"),
      }),
    [card?.kind, suppliedSceneData, frame.locale, frame.show.cards, celebrationResult],
  )
  const labels = useMemo(
    () => previewNativeLabels(frame.locale),
    [frame.locale],
  )
  const originalFamily =
    theme.definition.rendererId === "tadazz-original-stage" &&
    isOriginalThemeId(theme.definition.id)
  const original =
    !originalFamily &&
    (rootComponent === "native.original-stage" ||
      (rootComponent !== "native.cinematic-stage" &&
        theme.definition.rendererId === "razzia-native-stage"))
  let continuityRenderer = "cinematic"
  let previewEngine = "tadazz-classic-stage"

  if (originalFamily) {
    continuityRenderer = `original:${theme.definition.id}`
    previewEngine = "tadazz-original-stage"
  } else if (original) {
    continuityRenderer = "razzia"
    previewEngine = "razzia-native-stage"
  }

  const guessOffLook =
    !original &&
    !originalFamily &&
    resolveStageLook({ ...frame.show.defaults, showTheme: activeSelection }) ===
      "guess-off"
  const guessOffTextAnswers =
    guessOffLook &&
    (card?.kind === "quiz" || card?.kind === "survey") &&
    !(
      card.media?.type === "image" &&
      (!card.reveal || card.reveal.effect === "none")
    ) &&
    card.answers.every(
      (answer) => answer.display === "text" || !answer.imageUrl,
    )
  const slot: ShowThemeSlotId =
    !frame.stagePhase && card && card.kind !== "quiz" && card.kind !== "survey"
      ? themeSlotForSceneKind(card.kind)
      : ((
          {
            lobby: "lobby",
            personalResult: "personalResult",
            results: "resultsReveal",
            voteLocked: "voteLock",
            opening: "opening",
            closing: "closing",
            answerCards: "answerCards",
            voting: "voting",
            leaderboard: "leaderboard",
          } as Record<string, ShowThemeSlotId>
        )[phase] ?? "question")
  const authoredBackground = resolveTadazzStageBackground({
    settings: frame.show.defaults?.tadazzBackground,
    cardBackground: frame.stagePhase ? undefined : card?.background,
    reducedMotion: frame.reducedMotion,
  })
  const themeBackground = theme.slots[slot]
  const backdrop = resolveThemeBackdrop(theme, slot, authoredBackground)
  const key = `${frame.clock.epoch}:${frame.chapterIndex}:${frame.appearanceRevision}`
  const [continuity] = useState(() => createPreviewStageContinuity())
  const stageIdentity = continuity.select({
    cardKey:
      !frame.stagePhase &&
      card &&
      (card.kind === "quiz" || card.kind === "survey")
        ? card.key
        : null,
    phase,
    clockEpoch: frame.clock.epoch,
    appearanceRevision: frame.appearanceRevision,
    renderer: continuityRenderer,
    role: frame.role,
  })
  const [committed, setCommitted] = useState("")
  const [prepared, setPrepared] = useState("")
  const [committedStage, setCommittedStage] = useState<number | null>(null)
  const presentationRoot = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onCommitted, onUnavailable })
  callbacks.current = { onCommitted, onUnavailable }
  const native = bundle.bundleDraft
  const item = chapter && native?.extras.timeline[chapter.cardIndex]
  const config =
    !frame.stagePhase && item && item.kind !== "question"
      ? native?.extras.scenes[item.sceneId]
      : undefined
  const safeConfig = useMemo(
    () =>
      config
        ? {
            ...config,
            // Preview lifetime follows the authored card, not regenerated storage IDs.
            id: card?.key ?? config.id,
            ...(config.kind === "media" ||
            config.kind === "opening" ||
            config.kind === "closing"
              ? {
                  muted: !frame.soundEnabled || config.muted === true,
                  volume: frame.soundEnabled ? (config.volume ?? 0.8) : 0,
                  showControls: false,
                }
              : {}),
            audio: { mode: "mute" as const, volume: 0, loop: false },
          }
        : undefined,
    [config, card?.key, frame.soundEnabled],
  )
  const storyPreview =
    theme.definition.id === "story-builder" &&
    theme.definition.version === "1.3.0" &&
    card?.kind === "animation"
  const sampleChoices =
    storyPreview && chapter
      ? frame.show.cards
          .slice(0, chapter.cardIndex)
          .flatMap((c) => (c.kind === "survey" ? [c] : []))
          .slice(-5)
      : []
  const sampleDeck =
    storyPreview &&
    (card.preset === "story-live" || card.preset === "story-assembly")
      ? {
          winners: sampleChoices.map((c) => {
            const a = c.answers[0]
            return {
              title: a?.text ?? "",
              imageUrl: a?.display === "text" ? undefined : a?.imageUrl,
              alt: a?.alt,
              imageTreatment: a?.imageTreatment,
            }
          }),
          subtitle: "Preview · Sample choices",
        }
      : {}
  const previewScene: ShowScene | undefined =
    card && card.kind !== "quiz" && card.kind !== "survey"
      ? {
          kind: "scene",
          key: card.key,
          scene: { ...card, ...sampleDeck, id: card.key },
          activeSceneData: activeSceneData ?? undefined,
          elapsedMs: frame.clock.elapsedMs,
          paused: frame.clock.paused,
        }
      : undefined
  // The editor rebuilds scene data during display-clock and layout updates.
  // Re-enter only for changed content; the clock effect below patches timing.
  const sceneIdentity = previewScene
    ? showSceneTransitionIdentity(previewScene)
    : undefined
  const scenePlan = useMemo(
    () =>
      previewScene
        ? planTransition(null, previewScene, {
            mode: "idle",
            questionKey: null,
            theme: theme.definition,
          })
        : [],
    [card, key, sceneIdentity, theme.definition],
  )
  // Editor scrubs keep sequence stable; only recap paging needs elapsed updates.
  const recapPreviewTimeMs = scenePlan.some(
    (step) => step.op === "showRoundRecap",
  )
    ? frame.clock.elapsedMs
    : undefined
  const countdownRemainingMs =
    chapter?.phase === "voting" &&
    card &&
    (card.kind === "quiz" || card.kind === "survey")
      ? previewCountdownRemainingMs(
          frame.clock,
          card.timeSeconds > 0 ? card.timeSeconds : null,
        )
      : undefined
  const pausedCountdownRemainingMs = frame.clock.paused
    ? countdownRemainingMs
    : undefined
  const audioPolicy = resolveTadazzAudioPolicy({
    sceneKind: phase,
    scenePreset: config && "preset" in config ? config.preset : undefined,
    openingActive: phase === "opening",
  })
  const audioCue: Partial<Record<string, CueId>> = {
    opening: "start",
    question: "showQuestion",
    voting: "answersMusic",
    results: "revealResults",
    personalResult: "revealResults",
    leaderboard: "leaderboard",
  }
  const audition = frame.audioAudition,
    auditionAudio =
      audition && isAudioEffectAllowed(audition.event, frame.audioContext)
        ? theme.audio[audition.event]
        : undefined
  const auditionTrack =
    audition && auditionAudio?.url && !auditionAudio.silent
      ? {
          key: `audition:${audition.event}:${audition.sequence}`,
          url: auditionAudio.url,
          startedAt: audition.startedAt,
          durationMs: 10_000,
          volume: auditionAudio.volume,
        }
      : null
  const estimationCard =
    !frame.stagePhase &&
    (card?.kind === "quiz" || card?.kind === "survey") &&
    card.questionType === "estimation"
      ? card
      : undefined
  const estimationTarget = estimationCard
    ? authoredQuestionSolutions(estimationCard)?.[0]
    : undefined
  const showEstimationPad = Boolean(
    !original &&
    estimationCard &&
    frame.role === "player" &&
    phase === "voting",
  )
  let auxiliary: ReactNode = undefined

  if (estimationCard && phase === "results") {
    auxiliary = (
      <TadazzEstimationResultScreen
        question={estimationCard.question}
        estimation={
          estimationTarget === undefined
            ? undefined
            : { target: estimationTarget, guessesCount: 0 }
        }
        note={estimationCard.note}
        isManager={frame.role === "manager"}
      />
    )
  } else if (frame.stagePhase === "lobby") {
    const preview = previewRoom(frame)
    auxiliary = (
      <NativeClassicLobbyPanel
        join={preview.join}
        isManager={frame.role === "manager"}
        fullShowData={frame.role === "player" ? { ...preview.directory, playerDisplay: "hidden" } : preview.directory}
        tx={(name, fallback, vars) =>
          labels.i18n.t(`extensions:tadazzShow.${name}`, {
            defaultValue: fallback,
            ...vars,
          })
        }
      />
    )
  } else if (phase === "personalResult") {
    auxiliary = (
      <NativeClassicPlayerResult
        correct={false}
        message={card?.kind === "survey" ? "game:answerNoted" : "game:wrong"}
        points={0}
        rank={1}
        aheadOfMe={null}
        survey={card?.kind === "survey"}
      />
    )
  }

  useLayoutEffect(() => {
    if (original) {
      return
    }

    const handle = stage.current

    if (
      !handle ||
      !chapter ||
      !card ||
      !bundle.ok ||
      theme.diagnostics.length ||
      (!originalFamily &&
        !["tadazz-classic-stage", "razzia-native-stage"].includes(
          theme.definition.rendererId,
        ))
    ) {
      callbacks.current.onUnavailable()

      return
    }

    let current = true
    const steps: StageStep[] = []

    if (
      frame.stagePhase === "lobby" ||
      phase === "personalResult" ||
      (estimationCard && phase === "results")
    ) {
      steps.push({ op: "custom" })
    } else if (card.kind === "quiz" || card.kind === "survey") {
      const question: StageQuestion = {
        key: card.key,
        entranceSeconds: card.timeSeconds > 0 ? card.timeSeconds : undefined,
        answerCount:
          card.questionType === "estimation" ? 0 : card.answers.length,
        hasAnswerImages:
          card.questionType !== "estimation" &&
          card.answers.some(
            (answer) => Boolean(answer.imageUrl) && answer.display !== "text",
          ),
        question: card.question,
        round: isPerfectPairTheme(theme.definition)
          ? authoredPerfectPairRound(frame.show.cards.slice(0, chapter.cardIndex))
          : theme.definition.id === BIG12_DESIGN_ID
            ? authoredBig12Round(frame.show.cards.slice(0, chapter.cardIndex))
            : authoredCelebrationRound(
                theme.definition.id,
                frame.show.cards.slice(0, chapter.cardIndex),
              ),
        number:
          questionPosition?.number ??
          frame.show.cards
            .slice(0, chapter.cardIndex + 1)
            .filter((c) => c.kind === "quiz" || c.kind === "survey").length,
        totalQuestions:
          questionPosition?.total ??
          frame.show.cards.filter(
            (c) => c.kind === "quiz" || c.kind === "survey",
          ).length,
        note: frame.role === "manager" ? card.note : undefined,
        options:
          chapter.phase === "question" || card.questionType === "estimation"
            ? []
            : card.answers.map((a) => ({
                label: a.text,
                image: a.display === "text" ? undefined : a.imageUrl,
                alt: a.alt,
                display: a.display === "text" ? undefined : a.display,
                ...(a.imageTreatment
                  ? { imageTreatment: a.imageTreatment }
                  : {}),
              })),
        ...(card.media?.type === "image" &&
        (!card.reveal || card.reveal.effect === "none")
          ? { questionImage: card.media.url, photoAlt: card.question }
          : {}),
      }

      if (chapter.phase !== "voting") {
        steps.push({
          op:
            handle.questionKey === question.key && chapter.phase !== "question"
              ? "presentOptions"
              : "showQuestion",
          question,
        })
      }

      if (chapter.phase === "voting") {
        steps.push({
          op: "openVoting",
          question,
          seconds: card.timeSeconds > 0 ? card.timeSeconds : null,
          ...(frame.clock.deadlineMs === null
            ? {}
            : {
                deadlineMs:
                  Date.now() +
                  Math.max(0, frame.clock.deadlineMs - frame.clock.elapsedMs),
              }),
        })
      }

      if (chapter.phase === "voteLocked") {
        steps.push({ op: "lockVoting" })
      }

      if (chapter.phase === "results") {
        steps.push({
          op: "revealResults",
          reveal: {
            mode: card.kind,
            counts: card.answers.map(() => 0),
            percentages: card.answers.map(() => 0),
            ...(card.kind === "quiz"
              ? { solutions: authoredQuestionSolutions(card) }
              : {}),
          },
        })
      }
    } else {
      steps.push(...scenePlan)
    }

    const run = async () => {
      if (frame.clock.paused) {
        // Seed the explicit hold before a new countdown engine commits. Merely
        // pausing its wall-clock animation can retain a stale finished value.
        handle.pauseAnimations?.(countdownRemainingMs)
      } else {
        handle.resumeAnimations?.()
      }

      const plan =
        frame.clock.paused && chapter.phase !== "voteLocked"
          ? collapseForResume(steps)
          : steps
      const last = plan.at(-1)
      const publish = () => {
        if (current) {
          setPrepared(key)
          setCommittedStage(stageIdentity)
        }
      }

      if (last?.op === "openVoting") {
        if (
          !(await runSteps(handle, plan.slice(0, -1), () => current)) ||
          !current
        ) {
          return
        }

        void handle
          .openVoting(last.seconds, last.deadlineMs, last.question)
          .catch(() => {
            if (current) {
              callbacks.current.onUnavailable()
            }
          })
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })

        if (!current) {
          return
        }

        if (frame.clock.paused) {
          handle.pauseAnimations?.(countdownRemainingMs)
        }

        publish()
      } else if (frame.clock.paused) {
        if (!(await runSteps(handle, plan, () => current)) || !current) {
          return
        }

        handle.pauseAnimations?.(countdownRemainingMs)
        publish()
      } else {
        void runSteps(handle, plan, () => current).catch(() => {
          if (current) {
            callbacks.current.onUnavailable()
          }
        })
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
        publish()
      }
    }
    void run().catch(() => {
      if (current) {
        callbacks.current.onUnavailable()
      }
    })

    return () => {
      current = false

      if (chapter.phase === "voting") {
        // A source/layout refresh reuses this question's native countdown.
        // Finishing it paints 00 and cancels its digit updates before the next
        // same-question patch; hold its snapshot instead. Unmount disposes it.
        handle.pauseAnimations?.(countdownRemainingMs)
      } else {
        handle.finishAnimations()
      }
    }
    // Elapsed display updates stay with the single preview clock and existing native timer.
  }, [
    key,
    bundle,
    card,
    chapter,
    frame.role,
    frame.locale,
    theme,
    original,
    originalFamily,
    questionPosition?.number,
    questionPosition?.total,
    scenePlan,
  ])
  useLayoutEffect(() => {
    const element = presentationRoot.current

    if (prepared !== key || !element) {
      return
    }

    const publish = () => {
      setCommitted(key)
      callbacks.current.onCommitted()
    }

    // Reveal the committed scene before measuring its text. Its entrance may
    // still be at opacity zero; no local reading clock starts until it is shown.
    if (phase === "question") {
      return observeQuestionPresentation(element, () => {
        flushSync(() => setCommitted(key))
        callbacks.current.onCommitted()
      })
    }

    publish()
  }, [prepared, key, phase])
  useLayoutEffect(() => {
    const handle = stage.current

    if (!handle || committed !== key) {
      return
    }

    let current = true

    if (!frame.clock.paused) {
      handle.resumeAnimations?.()
    }

    if (
      chapter?.phase === "voting" &&
      card &&
      (card.kind === "quiz" || card.kind === "survey")
    ) {
      // The original adapter patches an existing voting clock without replaying
      // its entrance. Re-anchor that visual clock to the one demo-clock snapshot.
      void handle
        .openVoting(
          card.timeSeconds > 0 ? card.timeSeconds : null,
          frame.clock.deadlineMs === null
            ? undefined
            : Date.now() +
                Math.max(0, frame.clock.deadlineMs - frame.clock.elapsedMs),
        )
        .catch(() => {
          if (current) {
            callbacks.current.onUnavailable()
          }
        })
    }

    if (previewScene) {
      const recap = planTransition(null, previewScene, {
        questionKey: handle.questionKey,
        mode: handle.mode,
      }).find((step) => step.op === "showRoundRecap")

      if (recap?.op === "showRoundRecap") {
        handle.updateRoundRecapPlayback?.(recap.playback)
      }
    }

    if (frame.clock.paused) {
      handle.pauseAnimations?.(countdownRemainingMs)
    }

    return () => {
      current = false
    }
  }, [
    key,
    committed,
    frame.clock.sequence,
    frame.clock.paused,
    pausedCountdownRemainingMs,
    recapPreviewTimeMs,
  ])

  if (!card || !native) {
    return null
  }

  const questionCard =
    card.kind === "quiz" || card.kind === "survey" ? card : undefined
  const questionMedia =
    questionCard &&
    !frame.stagePhase &&
    ["question", "answerCards", "voting", "voteLocked"].includes(chapter.phase)
      ? questionCard.media
      : undefined
  const stageOwnsImage = stageOwnsQuestionImage({
    card: questionCard,
    phase,
    originalFamily,
  })
  const nativeMedia =
    questionMedia && !stageOwnsImage ? (
      <NativeQuestionMedia
        media={questionMedia}
        alt={questionCard?.question ?? ""}
        muted={!frame.soundEnabled || chapter.phase === "voting"}
        controls={false}
        controlledTimeMs={
          frame.mediaRevealed && questionCard?.reveal?.trigger === "manual"
            ? questionCard.reveal.durationMs
            : frame.clock.elapsedMs
        }
        controlledPaused={frame.clock.paused}
        isManuallyRevealed={frame.mediaRevealed}
        reveal={questionCard?.reveal}
        isManager={frame.role === "manager"}
        reducedMotion={frame.reducedMotion}
      />
    ) : undefined

  return (
    <I18nextProvider i18n={labels.i18n}>
      <ShowThemeScope theme={theme}>
        <div
          data-preview-locale={frame.locale}
          data-preview-theme={theme.definition.id}
          data-preview-theme-slot={slot}
          data-theme-inheritance={themeBackground.inheritance}
          data-preview-question-number={questionPosition?.number}
          data-preview-question-total={questionPosition?.total}
          data-preview-engine={previewEngine}
          data-preview-reduced-motion={String(frame.reducedMotion)}
          data-preview-audio-event={audition?.event}
          data-preview-audio-silent={
            audition
              ? String(!auditionAudio?.url || auditionAudio.silent)
              : undefined
          }
          style={{
            ...showThemeStyle(theme),
            width: "100%",
            height: "100%",
            position: "relative",
            color: theme.definition.tokens.foreground,
            background: theme.definition.tokens.background,
          }}
        >
          <ApplicationComposition
            frame={frame}
            phase={phase}
            template={template}
          >
            <div
              ref={presentationRoot}
              data-native-application-preview
              data-guess-off-stage={guessOffLook || undefined}
              data-guess-off-media={guessOffTextAnswers ? "text" : undefined}
              data-preview-ready={committed === key}
              data-preview-chapter-index={frame.chapterIndex}
              data-preview-phase={
                phase === "question" && committed !== key ? "preparing" : phase
              }
              style={{
                ...showThemeStyle(theme),
                width: "100%",
                height: "100%",
                visibility:
                  committedStage === stageIdentity ? "visible" : "hidden",
              }}
            >
              {original ? (
                <RazziaApplicationStage
                  key={stageIdentity}
                  questionEpoch={stageIdentity}
                  frame={frame}
                  chapter={chapter}
                  theme={theme}
                  scene={safeConfig}
                  activeSceneData={activeSceneData}
                  backdropUrl={
                    backdrop.url ??
                    (themeBackground.inheritance === "independent"
                      ? undefined
                      : themeAdapterAsset(theme, "questionBackdrop"))
                  }
                  backdropFit={rootFit ?? backdrop.fit}
                  backdropPosition={backdrop.position}
                  backdropOverlayOpacity={backdrop.overlayOpacity}
                  backdropTreatment={backdrop.treatment}
                  backdropFill={backdrop.fill}
                  onCommitted={() => {
                    setPrepared(key)
                    setCommittedStage(stageIdentity)
                  }}
                />
              ) : (
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      flex: "1 1 0%",
                      minHeight: 0,
                      minWidth: 0,
                    }}
                  >
                    <StoryPreviewClock.Provider
                      value={storyPreview ? frame.clock : undefined}
                    >
                      <TadazzV4StageAdapter
                        key={stageIdentity}
                        ref={stage}
                        direction={frame.locale === "he" ? "rtl" : "ltr"}
                        themeSlot={slot}
                        authoredInterim={usesAuthoredNativeInterim(
                          theme,
                          safeConfig?.kind,
                        )}
                        labels={labels.labels}
                        v4Labels={
                          guessOffLook
                            ? {
                                ...labels.v4Labels,
                                teamLeaderboard: "LEADERBOARD",
                              }
                            : labels.v4Labels
                        }
                        guessOffLook={guessOffLook}
                        reducedMotion={
                          frame.reducedMotion || frame.clock.paused
                        }
                        interactive={false}
                        backdropUrl={backdrop.url}
                        backdropFit={rootFit ?? backdrop.fit}
                        backdropPosition={backdrop.position}
                        backdropOverlayOpacity={backdrop.overlayOpacity}
                        backdropTreatment={backdrop.treatment}
                        backdropFill={backdrop.fill}
                        underlay={
                          questionMedia?.type === "audio"
                            ? undefined
                            : nativeMedia
                        }
                        customScreen={
                          auxiliary ??
                          (safeConfig &&
                          (scenePlan.some((step) => step.op === "custom") ||
                            usesAuthoredNativeInterim(
                              theme,
                              safeConfig.kind,
                            )) ? (
                            <NativeClassicScene
                              scene={safeConfig}
                              activeSceneData={activeSceneData}
                              epoch={frame.clock.epoch}
                              elapsedMs={frame.clock.elapsedMs}
                              paused={frame.clock.paused}
                              reducedMotion={frame.reducedMotion}
                            />
                          ) : undefined)
                        }
                      />
                    </StoryPreviewClock.Provider>
                  </div>
                  {showEstimationPad && estimationCard ? (
                    <TadazzEstimationPad
                      key={estimationCard.key}
                      options={estimationCard.options}
                      disabled
                      onSubmit={() => undefined}
                    />
                  ) : null}
                </div>
              )}
            </div>
          </ApplicationComposition>
          {!frame.stagePhase &&
            phase === "question" &&
            questionPosition &&
            committedStage !== stageIdentity &&
            (activeSelection?.id === "yhs-atelier" ||
            activeSelection?.id === "office-plot-twist-atelier" ||
            theme.definition.id === "yhs-atelier" ||
            theme.definition.id === "office-plot-twist-atelier" ? (
              <AtelierBrush />
            ) : (
              <TadazzQuestionTransition
                key={stageIdentity}
                label={labels.i18n.t("tadazzShow.questionNumber", {
                  ns: "extensions",
                  defaultValue: "Question {{n}}",
                  n: questionPosition.number,
                })}
                paused={frame.reducedMotion || frame.clock.paused}
                backdrop={backdrop}
              />
            ))}
          {!original && questionMedia?.type === "audio" ? nativeMedia : null}
          <AudioCuePlayer
            audioContext={frame.audioContext}
            cueId={audition ? undefined : audioCue[phase]}
            audioExtras={native.extras.audio}
            cardAudioCues={
              card.kind === "quiz" || card.kind === "survey"
                ? card.audioCues
                : undefined
            }
            sceneAudio={audition ? undefined : config?.audio}
            showTrack={audition ? auditionTrack : undefined}
            gameId="read-only-preview"
            activeCardKey={card.key}
            phase={phase}
            epoch={frame.clock.epoch}
            soundtrackSlot={audition ? undefined : audioPolicy.slot}
            continuityKey={audioPolicy.continuityKey}
            paused={(!audition && frame.clock.paused) || !frame.soundEnabled}
            autoPlay={frame.soundEnabled}
            stageOwnsReveal={!original}
            hasCompetingMedia={
              frame.soundEnabled &&
              (Boolean(questionMedia && questionMedia.type !== "image") ||
                Boolean(
                  config &&
                  (config.kind === "media" ||
                    config.kind === "opening" ||
                    config.kind === "closing") &&
                  config.mediaType !== "image",
                ))
            }
            onError={
              audition ? () => callbacks.current.onUnavailable() : undefined
            }
            showControls
            renderControls={(controls) =>
              controls.blocked && frame.soundEnabled ? (
                <NativeButton
                  classNameContent="contents"
                  data-control-source="razzia"
                  type="button"
                  data-testid="preview-unlock-audio"
                  onClick={controls.unlock}
                  style={{
                    position: "absolute",
                    left: 8,
                    bottom: 8,
                    zIndex: 20,
                    borderRadius: 8,
                    padding: "4px 8px",
                    background: theme.definition.tokens.background,
                    color: theme.definition.tokens.foreground,
                  }}
                >
                  {labels.i18n.t("audio.enableSound", { ns: "extensions" })}
                </NativeButton>
              ) : null
            }
          />
        </div>
      </ShowThemeScope>
    </I18nextProvider>
  )
}
