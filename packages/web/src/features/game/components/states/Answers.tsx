// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import {
  AnswerStageHud,
  LegacyVotingMotion,
} from "../tadazz-show/answer-stage-elements"
import {
  useQuestionPresentation,
  useNativeVotingGate,
} from "../tadazz-show/use-question-presentation"
import {
  QuestionUnderline,
  TadazzSurveyCards,
  useStageFit,
} from "@razzia/extensions/presentation"
import { EVENTS, MEDIA_TYPES } from "@razzia/common/constants"
import type { QuestionMediaType } from "@razzia/common/types/game"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { type AnswerVisual, type QuestionReveal } from "@razzia/extensions/core"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import QuestionDialog from "@razzia/web/features/game/components/QuestionDialog"
import QuestionEntrance from "@razzia/web/features/game/components/QuestionEntrance"

import { useViewRole } from "@razzia/web/features/game/contexts/view-role-context"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerAnswer } from "../use-player-answer"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { PLAYER_TEXT_PLATE } from "@razzia/web/features/game/utils/player-text-plate"
import { SFX } from "@razzia/web/features/game/utils/constants"
import { QUESTION_REGISTRY } from "@razzia/web/features/questions"
import useScreenSize from "@razzia/web/hooks/useScreenSize"
import clsx from "clsx"
import { CircleQuestionMark, Image, Video } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

// Tailwind sm breakpoint
const MOBILE_BREAKPOINT = 640

interface Props {
  data: CommonStatusDataMap["SELECT_ANSWER"]
  hideHeading?: boolean
}

const Answers = ({
  data: {
    question,
    answers,
    media,
    time,
    totalPlayer,
    questionType,
    options,
    answersOnly,
    playMode,
    votingStartsAt,
  },
  data,
  hideHeading = false,
}: Props & { data?: { remainingTime?: number } }) => {
  const { player, gameId } = usePlayerStore()
  const { questionStates } = useQuestionStore()
  const viewRole = useViewRole()
  const isSpectator = viewRole === "spectator"
  const isVisualPlayerMode = Boolean(player) || isSpectator
  const roleCanSubmit = Boolean(player) && !isSpectator

  const initialCooldown =
    typeof data?.remainingTime === "number" ? data.remainingTime : time
  const [cooldown, setCooldown] = useState(initialCooldown)
  const [totalAnswer, setTotalAnswer] = useState(0)
  const {
    effectiveExtensionState,
    defaultsObj,
    stageAnimations,
    questionDecoration,
    animationEpochKey,
  } = useQuestionPresentation(question, "answers")
  const nativeVotingOpen = useNativeVotingGate(
    votingStartsAt,
    Boolean(effectiveExtensionState?.pause?.paused),
  )
  const platformAudio = Boolean(effectiveExtensionState?.gameId)
  const votingAllowed =
    roleCanSubmit && nativeVotingOpen && !effectiveExtensionState?.pause?.paused
  const { connected, pending, ready, sendAnswer } = usePlayerAnswer({
    gameId,
    epoch: effectiveExtensionState?.epoch,
    questionId: effectiveExtensionState?.questionId,
    localQuestionKey:
      effectiveExtensionState?.questionId ??
      `${questionStates?.current ?? ""}:${question}`,
    active:
      roleCanSubmit &&
      (!effectiveExtensionState ||
        effectiveExtensionState.phase === "question"),
    enabled: votingAllowed,
  })
  const canSubmit = votingAllowed && connected && ready && !pending
  const { t } = useTranslation()
  const { width } = useScreenSize()
  const { isUltraCompact } = useStageFit()

  const rawAnswerVisuals = effectiveExtensionState?.extras.answerVisuals as
    AnswerVisual[] | undefined

  const currentVisuals =
    rawAnswerVisuals &&
    rawAnswerVisuals.length === answers.length &&
    rawAnswerVisuals.some((v) => Boolean(v.url))
      ? rawAnswerVisuals
      : undefined

  const popupMedia: QuestionMediaType[] = [MEDIA_TYPES.IMAGE, MEDIA_TYPES.VIDEO]
  const isPopupMedia = popupMedia.includes(media?.type)
  const showAnswersOnly = viewRole === "player" && answersOnly
  const showMediaInPopup =
    isVisualPlayerMode &&
    (width < MOBILE_BREAKPOINT || isUltraCompact) &&
    isPopupMedia

  const [sfxPop] = useSound(SFX.ANSWERS.SOUND, {
    volume: 0.1,
  })

  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
  })

  const handleSubmit = (answerKeys: number[]) => {
    if (!canSubmit || !gameId) {
      return
    }

    sendAnswer(answerKeys, () => {
      if (platformAudio && effectiveExtensionState) {
        const { epoch, questionId } = effectiveExtensionState
        window.dispatchEvent(
          new CustomEvent("tadazz:sfx", {
            detail: {
              name: "answer-submitted",
              identity: `${gameId}:${epoch}:${questionId ?? question}:submitted`,
              volume: 0.2,
            },
          }),
        )
      } else {
        sfxPop()
      }
    })
  }

  useEffect(() => {
    // When extensionState is present, GameWrapper's unified AudioCuePlayer manages answersMusic
    if (effectiveExtensionState?.gameId) {
      stopMusic()

      return
    }

    const disabledMusicMedia: QuestionMediaType[] = [
      MEDIA_TYPES.AUDIO,
      MEDIA_TYPES.VIDEO,
    ]

    if (disabledMusicMedia.includes(media?.type)) {
      return
    }

    playMusic()

    return () => {
      stopMusic()
    }
    // oxlint-disable-next-line
  }, [playMusic, effectiveExtensionState?.gameId])

  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    setCooldown(sec)
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    setTotalAnswer(count)

    if (!platformAudio) {
      sfxPop()
    }
  })

  const { AnswerComponent } = QUESTION_REGISTRY[questionType]

  const MediaIcon = media?.type === MEDIA_TYPES.VIDEO ? Video : Image

  const showTadazzCards =
    defaultsObj?.tadazzBackground?.mode !== undefined &&
    defaultsObj.tadazzBackground.mode !== "original" &&
    playMode === "survey" &&
    questionType === "single" &&
    answers.length >= 2 &&
    answers.length <= 5 &&
    Boolean(currentVisuals)

  return (
    <QuestionEntrance
      entrance={
        hideHeading
          ? { preset: "none", durationMs: 0 }
          : stageAnimations.questionEntrance
      }
      epoch={animationEpochKey}
      className={clsx(
        "relative flex h-full min-h-0 w-full flex-1 flex-col justify-between",
        isUltraCompact
          ? "overflow-x-hidden overflow-y-auto overscroll-contain"
          : "overflow-hidden",
      )}
    >
      {/* A retained platform question must not be covered by a second legacy iframe question. */}
      {!hideHeading && (
        <LegacyVotingMotion
          showTadazzCards={showTadazzCards}
          defaultsObj={defaultsObj}
          viewRole={viewRole}
          isSpectator={isSpectator}
          currentVisuals={currentVisuals}
          effectiveExtensionState={effectiveExtensionState}
          gameId={gameId}
          animationEpochKey={animationEpochKey}
          question={question}
          questionStates={questionStates}
          answers={answers}
          time={time}
        />
      )}
      {/* Question Header & Media Area */}
      <div
        className={clsx("mx-auto w-full max-w-7xl px-2 text-center", {
          "shrink-0 pt-1 pb-1 sm:pt-2":
            showAnswersOnly || Boolean(currentVisuals),
          "inline-flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-hidden sm:gap-4":
            !showAnswersOnly && !currentVisuals,
        })}
      >
        {!hideHeading && (
          <>
            <h2
              data-testid="game-question-title"
              className={clsx(
                "text-center leading-tight font-bold break-words",
                viewRole === "player"
                  ? PLAYER_TEXT_PLATE
                  : "text-white drop-shadow-lg",
                (() => {
                  if (isUltraCompact) {
                    return "text-sm sm:text-base"
                  }

                  if (showAnswersOnly || currentVisuals) {
                    return "text-base sm:text-xl md:text-2xl"
                  }

                  return "text-lg sm:text-2xl md:text-3xl lg:text-4xl"
                })(),
              )}
            >
              {question}
            </h2>

            <QuestionUnderline
              decoration={questionDecoration}
              className="mx-auto mt-1 flex w-40 items-center justify-center sm:w-56"
              playerClassName="h-4 w-full"
            />
          </>
        )}

        {showAnswersOnly ? (
          <>
            <QuestionDialog
              question={question}
              media={media}
              showQuestion
              label={t("game:question.show")}
              className="hover:bg-accent mr-2 ml-auto flex size-11 items-center justify-center rounded-md bg-white text-black shadow-lg"
            >
              <CircleQuestionMark className="size-6" />
            </QuestionDialog>

            {media?.type === MEDIA_TYPES.AUDIO && (
              <div className="mt-1 flex justify-center">
                <QuestionMedia loopVideo media={media} alt={question} />
              </div>
            )}
          </>
        ) : (
          <>
            {showMediaInPopup ? (
              <QuestionDialog
                question={question}
                media={media}
                className="hover:bg-accent flex items-center gap-2 rounded-lg bg-white px-4 py-2 font-bold text-black drop-shadow-md"
              >
                <MediaIcon className="size-5" />
                {t(
                  media?.type === MEDIA_TYPES.VIDEO
                    ? "game:media.showVideo"
                    : "game:media.showImage",
                )}
              </QuestionDialog>
            ) : (
              <QuestionMedia
                loopVideo
                media={media}
                alt={question}
                reveal={
                  effectiveExtensionState?.extras.reveal as
                    QuestionReveal | undefined
                }
                serverStartedAt={effectiveExtensionState?.startedAt}
                currentEpoch={effectiveExtensionState?.epoch}
                isManager={!isVisualPlayerMode}
                isManuallyRevealed={
                  (
                    effectiveExtensionState?.extras.reveal as
                      { isRevealed?: boolean } | undefined
                  )?.isRevealed
                }
              />
            )}
          </>
        )}
      </div>

      <div
        className={clsx(
          "flex flex-col",
          isUltraCompact && !currentVisuals
            ? "min-h-max shrink-0"
            : "min-h-0 overflow-y-auto overscroll-contain",
          {
            "flex-1": showAnswersOnly || Boolean(currentVisuals),
            "[justify-content:safe_flex-end]":
              !isUltraCompact && (showAnswersOnly || Boolean(currentVisuals)),
          },
        )}
      >
        <AnswerStageHud
          time={time}
          cooldown={cooldown}
          totalAnswer={totalAnswer}
          totalPlayer={totalPlayer}
          isUltraCompact={isUltraCompact}
          isVisualPlayerMode={isVisualPlayerMode}
        />

        {showTadazzCards ? (
          <div className="flex min-h-0 w-full flex-1 flex-col justify-center overflow-hidden px-2">
            <TadazzSurveyCards
              key={animationEpochKey}
              answers={answers}
              visuals={currentVisuals}
              epochKey={animationEpochKey}
              onSubmit={(index) => handleSubmit([index])}
              readOnly={!canSubmit}
              animations={stageAnimations}
              choicesAriaLabel={t("game:hud.answers", "Answer choices")}
            />
          </div>
        ) : (
          <AnswerComponent
            answers={answers}
            options={options}
            onSubmit={handleSubmit}
            readOnly={!canSubmit}
            fill={showAnswersOnly}
            visuals={currentVisuals}
            stageAnimations={stageAnimations}
            animationEpochKey={animationEpochKey}
          />
        )}
      </div>
    </QuestionEntrance>
  )
}

export default Answers
