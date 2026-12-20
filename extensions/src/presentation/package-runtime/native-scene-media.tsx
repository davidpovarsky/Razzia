import type { ShowScene } from "../tadazz-show/presentation-scene"
import {
  CinematicLayerStack,
  type CinematicLayerStackProps,
} from "../cinematic-layer-stack"

/** The same native cinematic layers, placed by the package's semantic media slot. */
export function PackageNativeSceneMedia({
  scene,
  paused,
  elapsedMs,
  soundEnabled = true,
  epoch,
  onEnded,
  showAutoplayControl = true,
  activateAudioLabel,
}: {
  scene: ShowScene
  paused: boolean
  elapsedMs?: number
  soundEnabled?: boolean
  epoch?: number
  onEnded?: () => void
  showAutoplayControl?: boolean
  activateAudioLabel?: string
}) {
  const descriptor = scene.kind === "scene" ? scene.scene : undefined
  const interlude = scene.kind === "interlude" ? scene.interlude : undefined

  if (!descriptor && !interlude) {
    return null
  }

  return (
    <CinematicLayerStack
      sceneId={descriptor?.id ?? scene.key}
      sceneKind={
        descriptor?.kind === "opening" || descriptor?.kind === "closing"
          ? descriptor.kind
          : "media"
      }
      epoch={epoch}
      serverStartedAt={"startedAt" in scene ? scene.startedAt : undefined}
      mediaUrl={descriptor?.mediaUrl ?? interlude?.url}
      mediaType={
        descriptor?.mediaType ??
        (interlude?.kind === "image" || interlude?.kind === "video"
          ? interlude.kind
          : undefined)
      }
      mediaFit={descriptor?.mediaFit ?? "contain"}
      volume={soundEnabled ? descriptor?.volume : 0}
      loop={descriptor?.loop}
      showControls={descriptor?.showControls}
      muted={!soundEnabled || descriptor?.muted}
      endBehavior={descriptor?.endBehavior}
      advanceOnMediaEnd={
        descriptor
          ? descriptor.advance === "onMediaEnd" ||
            (descriptor.advance !== "manual" && descriptor.endBehavior === "advanceNext")
          : interlude?.advance === "onMediaEnd"
      }
      lottieUrl={descriptor?.lottieUrl}
      lottieFit={descriptor?.lottieFit}
      lottieLoop={descriptor?.lottieLoop}
      lottieSpeed={descriptor?.lottieSpeed}
      overlayAnimations={
        descriptor?.overlayAnimations as CinematicLayerStackProps["overlayAnimations"]
      }
      titleSlotVisible={false}
      contrastOverlayOpacity={0}
      controlledPaused={paused}
      controlledTimeMs={elapsedMs}
      showAutoplayControl={showAutoplayControl}
      activateAudioLabel={activateAudioLabel}
      onForegroundMediaEnded={onEnded}
    />
  )
}
