import {
  createContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { StageFitText } from "../stage-fit-text"
import type { FullShowInput } from "./FullShowScenes"
import { storyElapsedSeconds } from "./reference-story/story-clock"

export const StoryPreviewClock = createContext<
  { elapsedMs: number; paused: boolean } | undefined
>(undefined)
const media = "/tadazz-show/story-20261219/"
// Video seconds, badge centre Y and scale, ribbon centre Y and scale.
const frames = [
  [0, 475, 1.08, 659, 1.08],
  [1, 475, 1.08, 656, 1.07],
  [2, 470, 1.09, 655, 1.08],
  [3, 464, 1.08, 655, 1.07],
  [4, 469, 1.06, 655, 1.06],
  [5.75, 476, 1.04, 658, 1.04],
  [6.5, 478, 1.02, 658, 1.02],
  [7.958333, 485, 1, 660, 1],
]
function geometry(t: number) {
  const index = frames.findIndex((f) => f[0] > t)
  if (index <= 0) return frames[frames.length - 1]
  const a = frames[index - 1],
    b = frames[index]
  return a.map((x, i) => x + ((b[i] - x) * (t - a[0])) / (b[0] - a[0]))
}
function fade(t: number) {
  const u = Math.min(1, Math.max(0, t))
  return u * u * (3 - 2 * u)
}

export function StoryOpening({ data }: { data: FullShowInput }) {
  const video = useRef<HTMLVideoElement>(null)
  const ribbon = useRef<SVGTextElement>(null)
  const id = useId().replaceAll(":", "")
  const [time, setTime] = useState(0)
  const subtitle = data.subtitle ?? "Let the story begin"
  useLayoutEffect(() => {
    const el = ribbon.current
    if (!el) return
    el.style.fontSize = "58px"
    const length = el.getComputedTextLength()
    if (length > 646) el.style.fontSize = String((58 * 646) / length) + "px"
  }, [subtitle])
  const { sceneStartedAt, scenePaused } = data
  const position = useRef(data.sceneElapsedMs)
  position.current = data.sceneElapsedMs
  const sceneElapsedMs = scenePaused ? data.sceneElapsedMs : undefined
  useEffect(() => {
    const movie = video.current
    if (!movie) return
    let raf = 0,
      disposed = false
    const hold = () => {
      if (disposed) return
      movie.onseeked = null
      cancelAnimationFrame(raf)
      movie.pause()
      setTime(8)
    }
    const tick = () => {
      if (disposed) return
      if (movie.ended || movie.error) {
        hold()
        return
      }
      if (movie.readyState >= 2 && !movie.seeking) setTime(movie.currentTime)
      if (!scenePaused) raf = requestAnimationFrame(tick)
    }
    const sync = () => {
      if (disposed) return
      const t = storyElapsedSeconds({
        sceneStartedAt,
        sceneElapsedMs: position.current,
        scenePaused,
      })
      if (t >= 7.958) {
        hold()
        return
      }
      if (Math.abs(movie.currentTime - t) > 0.12 || scenePaused)
        movie.currentTime = t
      if (scenePaused) {
        movie.pause()
        setTime(movie.currentTime)
      } else {
        void movie.play().then(tick, hold)
      }
    }
    movie.onseeked = () => {
      if (!disposed && !movie.ended) setTime(movie.currentTime)
    }
    movie.onended = hold
    movie.onerror = hold
    if (movie.error) hold()
    else if (movie.readyState >= 1) sync()
    else movie.onloadedmetadata = sync
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      movie.onloadedmetadata =
        movie.onseeked =
        movie.onended =
        movie.onerror =
          null
      movie.pause()
    }
  }, [sceneStartedAt, sceneElapsedMs, scenePaused])
  const [, y, scale, ry, rs] = geometry(time)
  return (
    <>
      <img className="sb-art" alt="" src={media + "hold.jpg"} />
      <video
        ref={video}
        muted
        playsInline
        preload="auto"
        src={media + "intro.mp4"}
        poster={media + "hold.jpg"}
        style={{
          width: "100%",
          height: "100%",
          visibility: time >= 7.958 ? "hidden" : "visible",
        }}
      />
      <div
        data-studio-element="title"
        dir="auto"
        style={{
          position: "absolute",
          left: 565,
          top: y - 90,
          width: 790,
          height: 180,
          transform: "scale(" + scale + ")",
          opacity: fade(time - 5.8),
        }}
      >
        <StageFitText
          className="sb-copy"
          minFontSize={16}
          style={{
            animation: "none",
            fontSize: 128,
            color: "#fff2c5",
            textShadow: "0 5px 6px #031332",
            textWrap: "balance",
          }}
          text={data.title ?? "Story Builder"}
        />
      </div>
      {subtitle && (
        <svg
          viewBox="0 0 1920 1080"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
        >
          <defs>
            <path id={id} d="M -340 32 Q 0 -34 340 32" />
          </defs>
          <g
            transform={"translate(960 " + ry + ") scale(" + rs + ")"}
            opacity={fade(time - 6)}
          >
            <text
              data-studio-element="subtitle"
              ref={ribbon}
              fill="#102445"
              textAnchor="middle"
              style={{ unicodeBidi: "plaintext" }}
            >
              <textPath href={"#" + id} startOffset="50%">
                {subtitle}
              </textPath>
            </text>
          </g>
        </svg>
      )}
    </>
  )
}
