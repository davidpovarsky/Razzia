import { perfectPairClip } from "../../core/perfect-pair-scene"
import { useOptionalShowTheme } from "../show-themes/context"
import { useTranslation } from "react-i18next"
import type { ReactNode } from "react"
import type {
  ActiveSceneData,
  SceneConfig,
} from "../../core/studio-timeline-schema"
import {
  CinematicLayerStack,
  type CinematicLayerStackProps,
} from "../cinematic-layer-stack"
import type { SceneDescriptor } from "../tadazz-show/presentation-scene"
import {
  hasAuthoredCinematicContent,
  usesSharedScenePresenter,
} from "../tadazz-show/show-director"
import { ScenePresenter } from "../scene-presenter"
import {
  TadazzCountdownScreen,
  TadazzMessageScreen,
  TadazzRecapScreen,
  TadazzSceneTitleScreen,
} from "../tadazz-show/native-scene-screens"

// Same native custom-screen primitives and cinematic stack as TadazzShowView.
// The editor provides a controlled clock and real draft context, never a room.
export function NativeClassicScene({
  scene,
  activeSceneData,
  elapsedMs,
  paused,
  epoch,
  reducedMotion,
}: {
  scene: SceneConfig
  activeSceneData?: ActiveSceneData | null
  elapsedMs: number
  paused: boolean
  epoch: number
  reducedMotion?: boolean
}) {
  const { t } = useTranslation()
  const descriptor: SceneDescriptor = scene
  const theme = useOptionalShowTheme()

  if (
    (theme?.definition.id === "birthday-spotlight" && descriptor.birthday) ||
    (perfectPairClip(theme?.definition, descriptor) && !hasAuthoredCinematicContent(descriptor))
  ) {
    return (
      <TadazzSceneTitleScreen
        scene={descriptor}
        elapsedMs={elapsedMs}
        paused={paused}
        reducedMotion={reducedMotion}
      />
    )
  }

  if (usesSharedScenePresenter(descriptor)) {
    return (
      <ScenePresenter
        scene={scene}
        activeSceneData={activeSceneData}
        epoch={epoch}
        controlledTimeMs={elapsedMs}
        controlledPaused={paused}
        tadazzEnabled
      />
    )
  }

  let content: ReactNode = null

  if (scene.kind === "countdown") {
    content = (
      <TadazzCountdownScreen
        title={scene.title}
        seconds={scene.durationSeconds}
        controlledTimeMs={elapsedMs}
      />
    )
  } else if (scene.kind === "answerRecap" && activeSceneData?.answerRecap) {
    content = (
      <TadazzRecapScreen
        title={scene.title}
        recap={activeSceneData.answerRecap}
      />
    )
  } else if (scene.kind === "interimResults" || scene.kind === "leaderboard") {
    content = (
      <TadazzMessageScreen
        element={scene.kind === "interimResults" ? "results" : "leaderboard"}
        headline={scene.title}
        sub={t(
          "extensions:tadazzShow.noResponses",
          "No responses recorded yet.",
        )}
      />
    )
  } else {
    content = (
      <TadazzSceneTitleScreen
        scene={descriptor}
        elapsedMs={elapsedMs}
        paused={paused}
        reducedMotion={reducedMotion}
      />
    )
  }

  const cinematic =
    (scene.kind === "opening" ||
      scene.kind === "closing" ||
      scene.kind === "media") &&
    hasAuthoredCinematicContent(descriptor)

  return (
    <>
      {!cinematic && content}
      {cinematic && (
        <div
          className="tz-scene-media"
          style={{ zIndex: 20 }}
          data-testid="tadazz-cinematic-scene"
        >
          <CinematicLayerStack
            sceneId={scene.id}
            sceneKind={
              scene.kind === "opening" || scene.kind === "closing"
                ? scene.kind
                : "media"
            }
            epoch={epoch}
            titleSlot={content}
            titleSlotLayout="stage"
            titleSlotVisible={scene.textOverlay !== false}
            mediaUrl={descriptor.mediaUrl}
            mediaType={descriptor.mediaType}
            mediaFit={descriptor.mediaFit}
            volume={descriptor.volume}
            loop={descriptor.loop}
            muted={descriptor.muted}
            endBehavior={descriptor.endBehavior}
            advanceOnMediaEnd={
              descriptor.advance === "onMediaEnd" ||
              (descriptor.advance !== "manual" && descriptor.endBehavior === "advanceNext")
            }
            contrastOverlayOpacity={0}
            lottieUrl={descriptor.lottieUrl}
            lottieFit={descriptor.lottieFit}
            lottieLoop={descriptor.lottieLoop}
            lottieSpeed={descriptor.lottieSpeed}
            overlayAnimations={
              descriptor.overlayAnimations as CinematicLayerStackProps["overlayAnimations"]
            }
            controlledTimeMs={elapsedMs}
            controlledPaused={paused}
            showAutoplayControl={false}
          />
        </div>
      )}
    </>
  )
}
