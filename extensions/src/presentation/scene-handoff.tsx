import { Component, createRef, useEffect } from "react"
import { isSafeMediaUrl } from "../core/media"

interface HandoffProps {
  identity: string
  reduced: boolean
}

// Capture before React detaches the outgoing film. No extra video/audio
// player, scene clone or asynchronous callback may restore an old scene.
export class SceneHandoff extends Component<HandoffProps, object, boolean> {
  private surface = createRef<HTMLCanvasElement>()
  private animation?: Animation

  getSnapshotBeforeUpdate(previous: HandoffProps) {
    if (previous.identity === this.props.identity || this.props.reduced) {
      return false
    }
    const canvas = this.surface.current
    const root = canvas?.parentElement
    if (!canvas || !root || !canvas.animate) return false
    const stage = root.getBoundingClientRect()
    if (!stage.width || !stage.height) return false
    for (const film of root.querySelectorAll("video")) {
      if (
        film.readyState < 2 ||
        !film.videoWidth ||
        !film.videoHeight ||
        film.error ||
        film.closest("[data-own-dissolve]") ||
        film.currentTime === 0 ||
        !film.checkVisibility?.({
          opacityProperty: true,
          visibilityProperty: true,
        })
      )
        continue
      const rect = film.getBoundingClientRect()
      if (
        rect.width < stage.width * 0.9 ||
        rect.height < stage.height * 0.85 ||
        Math.abs(rect.left - stage.left) > stage.width * 0.1 ||
        Math.abs(rect.top - stage.top) > stage.height * 0.1
      )
        continue
      const style = getComputedStyle(film)
      if (Number(style.opacity) < 0.9) continue
      canvas.width = Math.min(1920, film.videoWidth)
      canvas.height = Math.round(
        (canvas.width * film.videoHeight) / film.videoWidth,
      )
      const ctx = canvas.getContext("2d")
      if (!ctx) return false
      try {
        ctx.drawImage(film, 0, 0, canvas.width, canvas.height)
      } catch {
        return false
      }
      canvas.style.objectFit = style.objectFit
      canvas.style.objectPosition = style.objectPosition
      return true
    }
    return false
  }

  componentDidUpdate(previous: HandoffProps, _: object, captured?: boolean) {
    if (previous.identity === this.props.identity && !this.props.reduced) return
    this.animation?.cancel()
    const canvas = this.surface.current
    if (!canvas) return
    if (!captured) {
      canvas.width = 0
      return
    }
    const fade = canvas.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 300,
      easing: "ease-out",
    })
    this.animation = fade
    fade.onfinish = () => {
      if (this.animation === fade) canvas.width = 0
    }
  }

  componentWillUnmount() {
    this.animation?.cancel()
  }

  render() {
    return (
      <canvas
        aria-hidden="true"
        ref={this.surface}
        width={0}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: 0,
          pointerEvents: "none",
          zIndex: 25,
        }}
      />
    )
  }
}

// Only warm local, authorized media already present in the editor's show.
// Never request third-party URLs or expose future questions to players.
export function useWarmNextMedia(card: unknown) {
  const media = card as { mediaUrl?: string; mediaType?: string } | undefined
  const url = media?.mediaUrl
  const type = media?.mediaType
  useEffect(() => {
    if (!isSafeMediaUrl(url) || !url.startsWith("/media/")) return
    if (type === "image") {
      const image = new Image()
      image.decoding = "async"
      image.src = url
      return () => image.removeAttribute("src")
    }
    if (type !== "video") return
    const video = document.createElement("video")
    video.muted = true
    video.preload = "auto"
    video.playsInline = true
    video.src = url
    video.load()
    return () => {
      video.removeAttribute("src")
      video.load()
    }
  }, [url, type])
}

export function upcomingStageMedia(extras?: Record<string, unknown>) {
  const active = extras?.activeTimelineStep as
    { stepIndex?: number } | undefined
  const index = active?.stepIndex
  const timeline = extras?.timeline
  const scenes = extras?.scenes
  if (
    !Array.isArray(timeline) ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    !scenes ||
    typeof scenes !== "object"
  )
    return
  const next = timeline[index + 1]
  if (
    !next ||
    next.kind === "question" ||
    typeof next.sceneId !== "string" ||
    !Object.hasOwn(scenes, next.sceneId)
  )
    return
  return (scenes as Record<string, unknown>)[next.sceneId]
}
