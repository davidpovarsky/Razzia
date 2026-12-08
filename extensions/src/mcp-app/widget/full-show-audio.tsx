import NativeButton from "../../../../packages/web/src/components/Button"
import { useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { AudioCuePlayer } from "../../presentation/audio-cue-player.tsx"
import { resolveTadazzAudioPolicy } from "../../presentation/tadazz-audio-policy.ts"
import { previewNativeLabels } from "../../presentation/show-library-preview/i18n.ts"
import { createDefaultAudioExtras } from "../../core/quiz-extras.ts"
import type { CueId } from "../../core/constants.ts"
import { isOriginalThemeId } from "../../core/show-themes/original-theme-families.ts"
import type { FullShowFrameV3 } from "../contracts/full-show-frame.ts"

/** The existing native audio owner runs only after an actual widget gesture. */
export function FullShowAudioV3({
  value,
  enabled,
  onEnabled,
  paused = false,
  replayEpoch = 0,
  controlsTarget,
}: {
  value: FullShowFrameV3
  enabled: boolean
  onEnabled: (value: boolean) => void
  paused?: boolean
  replayEpoch?: number
  controlsTarget: HTMLElement | null
}) {
  const [playing, setPlaying] = useState(false)
  const labels = useMemo(
    () => previewNativeLabels(value.inventory.context.locale),
    [value.inventory.context.locale],
  )
  const chapter = value.inventory.chapters.find(
    (c) => c.id === value.inventory.selectedChapterId,
  )
  const phase = chapter?.kind ?? "question"
  const authoredScene =
    value.content.kind === "scene" ? value.content.scene : undefined
  const runtimeScene =
    value.content.kind === "runtime" ? value.content.snapshot.scene : undefined
  const policy = resolveTadazzAudioPolicy({
    sceneKind: phase,
    openingActive: phase === "opening",
    scenePreset: authoredScene?.preset ?? runtimeScene?.preset,
  })
  const cues: Partial<Record<string, CueId>> = {
    opening: "start",
    question: "showQuestion",
    voting: "answersMusic",
    results: "revealResults",
    leaderboard: "leaderboard",
  }
  const projectedAudio = value.presentation.audio
  const audioExtras = useMemo(() => {
    if (!projectedAudio) {
      return undefined
    }

    const base = createDefaultAudioExtras()

    return {
      ...base,
      packId: "tadazz-classic",
      cues:
        projectedAudio.cueId && projectedAudio.cue
          ? { ...base.cues, [projectedAudio.cueId]: projectedAudio.cue }
          : base.cues,
      soundtrack: projectedAudio.soundtrack
        ? { [projectedAudio.slot]: projectedAudio.soundtrack }
        : {},
      effects: projectedAudio.effects,
    }
  }, [projectedAudio])
  const tx = (key: string) =>
    labels.i18n.t(`audio.${key}`, { ns: "extensions" })

  return (
    <div
      className="widget-audio"
      data-testid="full-show-audio"
      data-audio-enabled={enabled}
      data-audio-playing={playing && enabled && !paused}
    >
      <AudioCuePlayer
        cueId={projectedAudio?.cueId ?? cues[phase]}
        audioExtras={audioExtras}
        gameId={value.inventory.draftId}
        activeCardKey={value.inventory.selectedChapterId}
        phase={phase}
        epoch={`${value.inventory.selectedChapterId}:${replayEpoch}`}
        soundtrackSlot={projectedAudio?.slot ?? policy.slot}
        continuityKey={policy.continuityKey}
        autoPlay={enabled}
        paused={paused}
        initiallyPaused
        stageOwnsReveal={
          value.content.kind === "runtime" ||
          value.theme.rendererId === "tadazz-classic-stage" ||
          (value.theme.rendererId === "tadazz-original-stage" &&
            isOriginalThemeId(value.theme.id))
        }
        hasCompetingMedia={
          value.content.kind === "runtime"
            ? value.content.media.some(
                (media) =>
                  (media.kind === "question" || media.kind === "scene") &&
                  (media.type === "audio" || media.type === "video"),
              )
            : value.content.kind === "scene" &&
              (value.content.scene.mediaType === "audio" ||
                value.content.scene.mediaType === "video")
        }
        onPlaybackStarted={() => setPlaying(true)}
        onEnded={() => setPlaying(false)}
        onError={() => setPlaying(false)}
        showControls
        controlLabels={{
          enable: tx("enableSound"),
          mute: tx("mute"),
          unmute: tx("unmute"),
          pause: tx("pauseAudio"),
          play: tx("playAudio"),
          volume: tx("volume"),
          track: tx("track"),
          followShow: tx("followShow"),
        }}
        renderControls={(controls) => {
          if (!controlsTarget) {
            return null
          }

          return createPortal(
            <div className="widget-toolbar">
              {!enabled || controls.blocked ? (
                <NativeButton
                  className="ux-editor-secondary"
                  classNameContent="contents"
                  data-control-source="razzia"
                  type="button"
                  data-testid="full-show-enable-audio"
                  onClick={() => {
                    // This path is reached only by a native browser click/key gesture.
                    controls.unlock()
                    onEnabled(true)
                  }}
                >
                  {tx("enableSound")}
                </NativeButton>
              ) : (
                <NativeButton
                  className="ux-editor-secondary"
                  classNameContent="contents"
                  data-control-source="razzia"
                  type="button"
                  data-testid="full-show-mute-audio"
                  onClick={() => {
                    controls.togglePause()
                    onEnabled(false)
                    setPlaying(false)
                  }}
                >
                  {tx("mute")}
                </NativeButton>
              )}
            </div>,
            controlsTarget,
          )
        }}
      />
    </div>
  )
}
