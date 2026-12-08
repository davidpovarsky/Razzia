// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import {
  percentagesFor,
  topIndicesFor,
  type TadazzV4Cue,
  type TadazzV4Data,
  type TadazzV4Scene,
} from "./types"
import {
  familyLeaderboardReveal,
  rollingLeaderboardScore,
} from "../family-mixup/leaderboard-reveal"
import {
  RESULT_PERCENTAGE_MS,
  RESULT_CORRECT_EMPHASIS_MS,
} from "../reveal-timeline"
import {
  isSharedAnswerEntrance,
  type AnswerEntrancePreset,
} from "../../core/answer-entrances"
import {
  planAnswerEntrance,
  sharedAnswerCards,
} from "../answer-entrance-motion"
import { correctRevealFrames } from "../original-themes/correct-reveal-motion"
import type { OriginalThemeId } from "../../core/show-themes/original-theme-families"
import {
  originalThemeMotion,
  originalThemeSparkColors,
} from "../original-themes/theme-motion"

// Native WAAPI choreography. Frame coordinates, keyframes, easings, and timings are
// transcribed from animation library set.html, TadazzStageKit v4, not approximated.
// No demo imagery/data, no iframe, and no HTML interpreter.
export const V4_EASE = "cubic-bezier(.16,.9,.23,1)"

export const V4_EASE_DRAMATIC = "cubic-bezier(.15,.82,.22,1.02)"

export const V4_FX_COLORS = [
  "#eaff59",
  "#26c9ff",
  "#ef79f8",
  "#ffd071",
  "#508dff",
] as const

export const V4_FRAME_SIZE = {
  width: 1920,
  height: 1080,
} as const

export interface MotionConfig {
  originalFamily?: OriginalThemeId
  answerEntrance?: AnswerEntrancePreset
  motionScale?: number
  reducedMotion?: boolean
  onCue?: (cue: TadazzV4Cue) => void
  onWipeCovered?: () => void
}

interface AnimOptions {
  duration?: number
  delay?: number
  easing?: string
  iterations?: number
  exactFrames?: boolean
  fill?: FillMode
}
interface RollingScore {
  node: HTMLElement
  target: number
  animation: Animation
}
const raf = (cb: FrameRequestCallback) => requestAnimationFrame(cb)
const ease = (p: number) => Math.max(0, Math.min(1, p))
const seededRandom = (initialSeed: number) => {
  let seed = initialSeed

  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0

    return seed / 4294967296
  }
}
/* oxlint-disable typescript/no-unnecessary-type-parameters -- Mirror querySelector<T> so callers select the expected DOM element type. */
function query<T extends Element = HTMLElement>(
  root: Element,
  selector: string,
): T | null {
  return root.querySelector<T>(selector)
}
/* oxlint-enable typescript/no-unnecessary-type-parameters */
function all<T extends Element = HTMLElement>(
  root: Element,
  selector: string,
): T[] {
  return Array.from(root.querySelectorAll<T>(selector))
}

export class TadazzV4Motion {
  private active: Animation[] = []
  private pausedAnimations = new Set<Animation>()
  private enteredAnswerCards = new Set<HTMLElement>()
  private tickerFrames: number[] = []
  private finalizers: Array<() => void> = []
  private token = 0
  private scene: TadazzV4Scene = "question"
  private countdownSweep: Animation | null = null
  private countdownFrame: number | null = null
  private countdownAwaitingCalibration = false
  private countdownCalibrationSeedMs: number | undefined = undefined
  private countdownCalibrationUsesSeedClock = false
  private resultSweep: Animation | null = null
  private resultEffects: Animation[] = []
  private resultRepaint: (() => void) | null = null
  private pausedResultDisplayElapsedMs: number | undefined = undefined
  private countdownTotal = 0
  private countdownUsesDeadlineAnchor = false
  private pausedCountdownRemainingMs: number | undefined = undefined
  private stage: HTMLElement
  private config: MotionConfig
  constructor(stage: HTMLElement, config: MotionConfig = {}) {
    this.stage = stage
    this.config = config
  }

  /** Stop only effects owned by this kit. Never mutate the Razzia/host timeline. */
  stop() {
    this.token += 1
    for (const animation of this.active) {
      try {
        animation.cancel()
      } catch {
        /* A stale WAAPI timeline */
      }
    }
    this.active = []
    this.pausedAnimations.clear()
    this.cancelCountdownFrame()
    this.countdownAwaitingCalibration = false
    this.countdownCalibrationSeedMs = undefined
    this.countdownCalibrationUsesSeedClock = false
    this.enteredAnswerCards.clear()
    this.countdownSweep = null
    this.resultSweep = null
    this.resultEffects = []
    this.resultRepaint = null
    this.pausedResultDisplayElapsedMs = undefined
    this.countdownUsesDeadlineAnchor = false
    this.pausedCountdownRemainingMs = undefined
    this.finalizers = []
    for (const id of this.tickerFrames) {
      cancelAnimationFrame(id)
    }
    this.tickerFrames = []
    const fx = this.fx()

    if (fx) {
      fx.replaceChildren()
    }

    const flash = this.flash()

    if (flash) {
      flash.style.opacity = "0"
    }
  }
  pause(countdownRemainingMs?: number, resultElapsedMs?: number) {
    this.pausedResultDisplayElapsedMs =
      this.scene === "survey-results" &&
      typeof resultElapsedMs === "number" &&
      Number.isFinite(resultElapsedMs) &&
      resultElapsedMs >= 0
        ? resultElapsedMs
        : undefined
    for (const a of this.root().getAnimations?.({
      subtree: true,
    }) ?? []) {
      if (!this.active.includes(a)) {
        this.active.push(a)
      }
    }
    this.active.forEach((a) => {
      try {
        // Pending native play tasks also report "running". Finished fill effects
        // must stay finished: playing them after a pause restarts their entrance.
        if (a.playState !== "running") {
          return
        }

        const { currentTime } = a
        a.pause()
        this.pausedAnimations.add(a)

        // Setting currentTime settles the native pending-pause task now,
        // instead of letting a later compositor frame choose the hold time.
        if (typeof currentTime === "number") {
          a.currentTime = currentTime
        }
      } catch {
        /* Stale */
      }
    })
    this.pausedCountdownRemainingMs = undefined
    const sweep = this.countdownSweep

    if (sweep && countdownRemainingMs !== undefined) {
      const duration = this.countdownTotal * 1000
      const remaining = Math.min(duration, Math.max(0, countdownRemainingMs))
      this.pausedCountdownRemainingMs = remaining

      if (this.countdownAwaitingCalibration) {
        // A server pause is a newer seed than the original join snapshot.
        this.countdownCalibrationSeedMs = remaining
      }

      sweep.effect?.updateTiming({ duration, delay: 0, fill: "both" })
      sweep.currentTime = duration - remaining
      this.paintCountdown()
    }

    if (this.pausedResultDisplayElapsedMs !== undefined) {
      this.resultRepaint?.()
    }
  }
  resume() {
    this.pausedResultDisplayElapsedMs = undefined
    this.pausedCountdownRemainingMs = undefined
    for (const animation of this.pausedAnimations) {
      try {
        const { effect } = animation
        const attached =
          effect &&
          (!("target" in effect) ||
            (effect.target instanceof Element &&
              this.stage.contains(effect.target)))

        if (
          animation.playState === "paused" &&
          animation.replaceState !== "removed" &&
          attached
        ) {
          animation.play()
        }
      } catch {
        /* Cancelled or detached effects must not be revived. */
      }
    }
    this.pausedAnimations.clear()
  }
  /** Use only a server seed while its absolute deadline cannot be projected. */
  holdCountdownUntilCalibrated(remainingMs?: number, openingKnown = false) {
    const sweep = this.countdownSweep

    if (!sweep) {
      return
    }

    const duration = this.countdownTotal * 1000
    const seed =
      typeof remainingMs === "number" && Number.isFinite(remainingMs)
        ? Math.min(duration, Math.max(0, remainingMs))
        : undefined
    this.countdownAwaitingCalibration = true
    this.countdownCalibrationSeedMs = seed
    this.countdownCalibrationUsesSeedClock =
      openingKnown && remainingMs === duration && duration > 0
    sweep.pause()
    sweep.effect?.updateTiming({ duration, delay: 0, fill: "both" })
    sweep.currentTime = seed === undefined ? 0 : duration - seed

    if (this.countdownCalibrationUsesSeedClock) {
      // Both server timestamps identify this opening, and the server supplied
      // the full remaining seed. Keep one native clock moving without guessing
      // an absolute offset; late joins and future openings stay held.
      sweep.play()
    }

    this.paintCountdown()
  }
  /** Seek existing result choreography without replaying a scene or result cue. */
  syncResults(elapsedMs: number, resultStartTime?: number) {
    if (
      this.scene !== "survey-results" ||
      !this.resultSweep ||
      !Number.isFinite(elapsedMs)
    ) {
      return
    }

    for (const animation of this.resultEffects) {
      try {
        if (
          typeof animation.timeline?.currentTime === "number" &&
          typeof resultStartTime === "number" &&
          Number.isFinite(resultStartTime)
        ) {
          // A running reconnect/resume uses the same fresh authority as commit.
          animation.startTime = resultStartTime
        } else {
          animation.currentTime = Math.max(0, elapsedMs)
        }
      } catch {
        /* Stale effect */
      }
    }
    this.resultRepaint?.()
  }
  setReducedMotion(on: boolean) {
    this.config.reducedMotion = on
  }
  /** Update only the clock. Choreography and real seconds are independent. */
  syncCountdown(data: TadazzV4Data) {
    const sweep = this.countdownSweep

    if (
      !sweep ||
      data.deadlineMs === undefined ||
      !this.countdownTotal ||
      this.pausedCountdownRemainingMs !== undefined
    ) {
      return
    }

    if (this.countdownAwaitingCalibration) {
      this.countdownAwaitingCalibration = false
      this.countdownCalibrationSeedMs = undefined
      this.countdownCalibrationUsesSeedClock = false
      sweep.play()
    }

    const now = Date.now()
    const timelineNow = performance.now()
    const opensAt = data.deadlineMs - this.countdownTotal * 1000
    const useDeadlineAnchor =
      typeof sweep.timeline?.currentTime === "number" &&
      sweep.playState !== "paused"

    sweep.effect?.updateTiming({
      duration: this.countdownTotal * 1000,
      // A future absolute start already holds the clock before it opens.
      delay: useDeadlineAnchor ? 0 : Math.max(0, opensAt - now),
      fill: "both",
    })

    if (useDeadlineAnchor) {
      // This sweep uses the default document timeline at playbackRate 1.
      // Its sampled currentTime can lag wall time during a busy task. Seeking
      // against that sample would add the lag again on the next frame.
      sweep.startTime = timelineNow + (opensAt - now)
      this.countdownUsesDeadlineAnchor = true
    } else {
      // A paused/preview seek must preserve its hold instead of resuming it.
      sweep.currentTime = Math.max(0, now - opensAt)
    }
    // A corrected deadline can revive a finished sweep. Rejoin its one RAF
    // owner so ring and digits recover together, without replaying the scene.

    this.tickCountdown()
  }
  private cancelCountdownFrame() {
    if (this.countdownFrame !== null) {
      cancelAnimationFrame(this.countdownFrame)
      this.countdownFrame = null
    }
  }
  private tickCountdown() {
    this.cancelCountdownFrame()
    const sweep = this.countdownSweep

    if (!sweep) {
      return
    }

    this.paintCountdown()

    if (sweep.playState !== "finished") {
      this.countdownFrame = raf(() => {
        this.countdownFrame = null
        this.tickCountdown()
      })
    }
  }
  private paintCountdown() {
    const value = query(this.root(), ".countdown-value")
    const sweep = this.countdownSweep

    if (!value || !sweep) {
      return
    }

    value.toggleAttribute(
      "data-clock-pending",
      this.countdownAwaitingCalibration,
    )
    const heldRemaining =
      this.pausedCountdownRemainingMs ??
      (this.countdownAwaitingCalibration &&
      !this.countdownCalibrationUsesSeedClock
        ? this.countdownCalibrationSeedMs
        : undefined)

    if (
      this.countdownAwaitingCalibration &&
      this.countdownCalibrationSeedMs === undefined
    ) {
      value.textContent =
        this.config.originalFamily === "family-mixup" ||
        value.closest?.('[data-clock-format="mm:ss"]')
          ? "--:--"
          : "--"
      value.classList.remove("timer-low")

      return
    }

    let progress = sweep.effect?.getComputedTiming().progress ?? 0
    const { startTime } = sweep

    if (
      this.countdownUsesDeadlineAnchor &&
      sweep.playState !== "paused" &&
      typeof startTime === "number"
    ) {
      // The same absolute anchor drives the ring and the digits. Read its
      // fresh time for synchronous initial paint, before the timeline samples
      // another frame; paused, unresolved and local preview clocks stay native.
      const delay = sweep.effect?.getTiming().delay ?? 0
      progress = Math.min(
        1,
        Math.max(
          0,
          (performance.now() - startTime - delay) /
            (this.countdownTotal * 1000),
        ),
      )
    }

    const seconds =
      heldRemaining === undefined
        ? this.countdownTotal * (1 - progress)
        : heldRemaining / 1000
    const left = Math.max(0, Math.ceil(seconds))
    this.paintClockValue(value, left)
  }
  private paintClockValue(value: HTMLElement, seconds: number) {
    const left = Math.max(0, Math.ceil(seconds))
    value.textContent =
      this.config.originalFamily === "family-mixup" ||
      value.closest?.('[data-clock-format="mm:ss"]')
        ? [Math.floor(left / 60), left % 60]
            .map((part) => String(part).padStart(2, "0"))
            .join(":")
        : String(left).padStart(2, "0")
    value.classList.toggle("timer-low", left <= 3)

    if (this.config.originalFamily === "family-mixup") {
      query(this.root(), ".fm-buzzer")?.setAttribute(
        "data-buzzer-state",
        left === 0 ? "expired" : "idle",
      )
    }
  }
  finishAll() {
    this.cancelCountdownFrame()
    for (const id of this.tickerFrames) {
      cancelAnimationFrame(id)
    }
    this.tickerFrames = []
    for (const a of this.active) {
      try {
        if (a.effect?.getTiming().iterations === Infinity) {
          a.cancel()
        } else {
          a.finish()
        }
      } catch {
        /* Infinite or disposed */
      }
    }
    const fin = [...this.finalizers]
    this.finalizers = []
    for (const fn of fin) {
      try {
        fn()
      } catch {
        /* Ignore */
      }
    }
  }
  private motionMs(ms: number) {
    return this.config.reducedMotion
      ? 1
      : Math.max(
          1,
          Math.round(ms / Math.max(0.2, this.config.motionScale ?? 1)),
        )
  }
  private animate(
    node: Element | null,
    frames: Keyframe[],
    options: AnimOptions = {},
  ): Animation | null {
    if (!node || !("animate" in node)) {
      return null
    }

    const visual = options.exactFrames
      ? { frames, easing: options.easing }
      : originalThemeMotion(this.config.originalFamily, node, frames)
    // Retained answer cards keep their readable colours after voting locks.
    // Classic result cards also settle on one baseline after the reveal accent.
    const classicCard =
      !this.config.originalFamily &&
      node.matches?.(".choice-slot, .photo-option")
    const readableCard =
      classicCard ||
      (this.config.originalFamily === "family-mixup" &&
        node.matches(".fm-choice"))
    const keyframes =
      !options.exactFrames && readableCard && frames[0]?.opacity !== 0
        ? visual.frames.map((frame, index) => ({
            ...frame,
            opacity: 1,
            ...(classicCard && index === visual.frames.length - 1
              ? { transform: "translate3d(0,0,0) scale(1)" }
              : {}),
          }))
        : visual.frames
    const a = node.animate(keyframes, {
      duration: this.motionMs(options.duration || 650),
      delay: this.config.reducedMotion
        ? 0
        : Math.round(
            (options.delay || 0) / Math.max(0.2, this.config.motionScale ?? 1),
          ),
      easing: visual.easing || options.easing || V4_EASE,
      fill: options.fill ?? "both",
      iterations: options.iterations || 1,
    })
    this.active.push(a)
    // A visible WebKit shadow stage can leave new effects play-pending until a
    // costly paint. Use this animation's native timeline as its start authority.
    const timelineTime = a.timeline?.currentTime

    if (typeof timelineTime === "number") {
      a.startTime = timelineTime
    }

    void a.finished.catch(() => undefined)

    return a
  }
  private fx(): HTMLElement | null {
    return query(this.stage, ".tzv4-fx-root")
  }
  private flash(): HTMLElement | null {
    return query(this.stage, ".tzv4-screen-flash")
  }
  private root(): HTMLElement {
    return query(this.stage, ".tzv4-scene-root") ?? this.stage
  }
  private cue(name: string, delay = 0, callback?: () => void) {
    const { token } = this
    const fire = () => {
      if (token !== this.token) {
        return
      }

      callback?.()
      this.config.onCue?.({
        name,
        scene: this.scene,
      })
    }

    if (delay <= 0 || this.config.reducedMotion) {
      fire()

      return
    }

    const owner = this.fx()

    if (!owner) {
      return
    }

    const clock = document.createElement("span")
    clock.setAttribute("aria-hidden", "true")
    clock.style.cssText =
      "position:absolute;width:0;height:0;visibility:hidden;pointer-events:none;"
    owner.appendChild(clock)
    const a = this.animate(
      clock,
      [
        {
          opacity: 0,
        },
        {
          opacity: 0,
        },
      ],
      {
        duration: 1,
        delay,
      },
    )
    void a?.finished.then(fire).catch(() => undefined)
  }
  private tick(callback: FrameRequestCallback) {
    const id = raf(callback)
    this.tickerFrames.push(id)

    return id
  }
  private questionMotion(delay = 80) {
    const root = this.root()
    const q = query(root, ".q-frame")
    this.animate(
      q,
      [
        {
          opacity: 0,
          transform: "translate3d(0,95px,0) scale(.96)",
        },
        {
          opacity: 1,
          transform: "translate3d(0,0,0) scale(1)",
        },
      ],
      {
        duration: 970,
        delay,
      },
    )
    this.animate(
      query(root, ".q-frame .eyebrow"),
      [
        {
          opacity: 0,
          transform: "translate3d(0,18px,0)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 730,
        delay: delay + 360,
      },
    )
    this.animate(
      query(root, ".q-text"),
      [
        {
          opacity: 0,
          transform: "translate3d(0,22px,0)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 760,
        delay: delay + 500,
      },
    )
  }
  private sharedCardsMotion(baseDelay: number): boolean {
    const preset = this.config.answerEntrance
    if (!isSharedAnswerEntrance(preset)) return false
    if (this.config.reducedMotion) return true
    const cards = sharedAnswerCards(this.root()).filter(
      (card) => !this.enteredAnswerCards.has(card),
    )
    for (const card of cards) this.enteredAnswerCards.add(card)
    for (const track of planAnswerEntrance(
      preset,
      cards,
      this.stage,
      baseDelay,
    )) {
      const animation = this.animate(track.target, track.frames, {
        duration: track.duration,
        delay: track.delay,
        easing: "linear",
        exactFrames: true,
        fill: "backwards",
      })
      if (animation) animation.id = "tadazz-answer-entrance"
    }
    return true
  }
  private cardsMotion(baseDelay = 460) {
    if (this.sharedCardsMotion(baseDelay)) return
    all(this.root(), ".choice-slot").forEach((slot, i) => {
      const side = i % 2 ? 1 : -1
      this.animate(
        slot,
        [
          {
            opacity: 0,
            transform: `translate3d(${side * 48}px,168px,0) rotate(${side * 5}deg) scale(.78)`,
          },
          {
            opacity: 1,
            transform: `translate3d(0,-9px,0) rotate(${side * -1.2}deg) scale(1.02)`,
            offset: 0.78,
          },
          {
            opacity: 1,
            transform: "translate3d(0,0,0) rotate(0deg) scale(1)",
          },
        ],
        {
          duration: 1180,
          delay: baseDelay + i * 105,
          easing: V4_EASE_DRAMATIC,
        },
      )
    })
  }
  private impact(delay = 0, style: "big" | "small" = "big") {
    const fx = this.fx()

    if (!fx) {
      return
    }

    this.cue("impact", delay + 65)
    const full = style === "big"
    const add = (cls: string) => {
      const el = document.createElement("div")
      el.className = cls
      fx.appendChild(el)

      return el
    }
    const ring = add("blast")
    this.animate(
      ring,
      [
        {
          opacity: 0,
          transform: "scale(.2)",
        },
        {
          opacity: 0.85,
          transform: "scale(.57)",
          offset: 0.14,
        },
        {
          opacity: 0.12,
          transform: "scale(2.8)",
          offset: 0.72,
        },
        {
          opacity: 0,
          transform: "scale(3.6)",
        },
      ],
      {
        duration: full ? 1060 : 800,
        delay,
        easing: "cubic-bezier(.14,.5,.45,1)",
      },
    )
    const blade = add("light-saber")
    this.animate(
      blade,
      [
        {
          opacity: 0,
          transform: "rotate(-24deg) scaleX(.1)",
        },
        {
          opacity: 0.95,
          transform: "rotate(-20deg) scaleX(1.4)",
          offset: 0.26,
        },
        {
          opacity: 0,
          transform: "rotate(-13deg) scaleX(1.95)",
        },
      ],
      {
        duration: 920,
        delay: delay + 35,
      },
    )
    this.animate(
      this.flash(),
      [
        {
          opacity: 0,
        },
        {
          opacity: 0.98,
          offset: 0.1,
        },
        {
          opacity: 0.26,
          offset: 0.28,
        },
        {
          opacity: 0,
        },
      ],
      {
        duration: 680,
        delay: delay + 55,
        easing: "ease-out",
      },
    )
    const random = seededRandom(7319)
    for (let i = 0; i < (full ? 55 : 22); i += 1) {
      const a = random() * Math.PI * 2
      const length = 300 + random() * 650
      const sx = Math.cos(a) * length
      const sy = Math.sin(a) * length * 0.72
      const spark = add("spark")
      const colors = this.config.originalFamily
        ? originalThemeSparkColors[this.config.originalFamily]
        : V4_FX_COLORS
      const color = colors[i % colors.length]
      spark.style.background = color
      spark.style.color = color
      spark.style.width = `${(12 + random() * 57).toFixed(0)}px`
      this.animate(
        spark,
        [
          {
            opacity: 0,
            transform: `translate3d(-50%,-50%,0) rotate(${a}rad) scaleX(.15)`,
          },
          {
            opacity: 0.92,
            transform: `translate3d(${sx * 0.3}px,${sy * 0.3}px,0) rotate(${a}rad) scaleX(1)`,
            offset: 0.13,
          },
          {
            opacity: 0,
            transform: `translate3d(${sx}px,${sy}px,0) rotate(${a}rad) scaleX(.4)`,
          },
        ],
        {
          duration: 700 + random() * 630,
          delay: delay + random() * 150,
          easing: "cubic-bezier(.2,.48,.48,1)",
        },
      )
    }
  }
  private voting(locked: boolean, data: TadazzV4Data = {}) {
    const keepCards = Boolean(data.cardsAlreadyOnStage)

    if (!keepCards) {
      if (!data.questionAlreadyOnStage) {
        this.questionMotion(40)
      }

      this.cardsMotion(data.questionAlreadyOnStage ? 0 : 230)
    }

    const status = query(this.root(), ".vote-status")
    this.animate(
      status,
      [
        {
          opacity: 0,
          transform: "translate(-50%,65px) scale(.72)",
        },
        {
          opacity: 1,
          transform: "translate(-50%,0) scale(1)",
        },
      ],
      {
        duration: 980,
        delay: (() => {
          if (keepCards) {
            if (locked) {
              return 80
            }

            return 120
          }

          if (locked) {
            return 950
          }

          return 1300
        })(),
      },
    )

    if (locked) {
      all(this.root(), ".choice-slot").forEach((slot, i) => {
        this.animate(
          slot,
          [
            {
              opacity: 1,
              transform: "translate3d(0,0,0) scale(1)",
            },
            {
              opacity: 0.75,
              transform: "translate3d(0,0,0) scale(.974)",
            },
            {
              opacity: 0.84,
              transform: "translate3d(0,0,0) scale(.98)",
            },
          ],
          {
            duration: 730,
            delay: (keepCards ? 90 : 960) + i * 42,
          },
        )
      })
      this.impact(keepCards ? 160 : 1030, "small")
    }
  }
  private countdown(data: TadazzV4Data) {
    const keepCards = Boolean(data.cardsAlreadyOnStage)

    if (!keepCards) {
      if (!data.questionAlreadyOnStage) {
        this.questionMotion(0)
      }

      this.cardsMotion(data.questionAlreadyOnStage ? 0 : 75)
    }

    const wrap = query(this.root(), ".countdown-floater")
    const label = query(this.root(), ".countdown-label")
    const ring = query<SVGCircleElement>(
      this.root(),
      ".countdown-ring .timer-progress",
    )
    const value = query(this.root(), ".countdown-value")
    const circumference = 2 * Math.PI * 73

    if (ring) {
      ring.style.strokeDasharray = String(circumference)
      ring.style.strokeDashoffset = "0"
    }

    this.animate(
      wrap,
      [
        {
          opacity: 0,
          transform: "translate3d(-790px,305px,0) scale(2.55)",
          offset: 0,
        },
        {
          opacity: 1,
          transform: "translate3d(-790px,305px,0) scale(2.55)",
          offset: 0.14,
        },
        {
          opacity: 1,
          transform: "translate3d(-300px,125px,0) scale(1.48)",
          offset: 0.61,
        },
        {
          opacity: 1,
          transform: "translate3d(0,0,0) scale(1)",
          offset: 1,
        },
      ],
      {
        duration: 1120,
        easing: "cubic-bezier(.15,.78,.24,1)",
      },
    )
    this.animate(
      label,
      [
        {
          opacity: 0,
        },
        {
          opacity: 1,
        },
      ],
      {
        duration: 550,
        delay: 720,
      },
    )
    const rawSeconds = data.seconds ?? data.remainingSeconds ?? 0
    const totalSeconds = Math.max(0, rawSeconds || 0)
    const duration = Math.max(1, totalSeconds * 1000)
    // Clock duration must never be scaled by reduced motion or show speed.
    const sweep =
      ring?.animate(
        [
          {
            strokeDashoffset: 0,
          },
          {
            strokeDashoffset: circumference,
          },
        ],
        {
          duration,
          easing: "linear",
          fill: "both",
        },
      ) ?? null
    this.countdownSweep = sweep
    this.countdownTotal = totalSeconds

    if (sweep) {
      this.active.push(sweep)
      void sweep.finished.catch(() => undefined)
      this.syncCountdown(data)
    }

    const finalizeCountdown = () => {
      if (value) {
        this.paintClockValue(value, 0)
      }
    }

    if (value) {
      this.finalizers.push(finalizeCountdown)
    }

    const { token } = this
    // Use WAAPI as one pause-safe time source; no divergent setInterval stopwatch.
    this.tickCountdown()
    void sweep?.finished
      .then(() => {
        if (
          token !== this.token ||
          this.countdownSweep !== sweep ||
          sweep.playState !== "finished"
        ) {
          return
        }

        finalizeCountdown()
        this.cue("countdown-ended")
      })
      .catch(() => undefined)
  }
  private chosen(data: TadazzV4Data) {
    const keepCards = Boolean(data.cardsAlreadyOnStage)

    if (!keepCards) {
      if (!data.questionAlreadyOnStage) {
        this.questionMotion(40)
      }

      this.cardsMotion(data.questionAlreadyOnStage ? 0 : 230)
    }

    const status = query(this.root(), ".vote-status")
    this.animate(
      status,
      [
        {
          opacity: 0,
          transform: "translate(-50%,70px) scale(.84)",
        },
        {
          opacity: 1,
          transform: "translate(-50%,0) scale(1)",
        },
      ],
      {
        duration: 760,
        delay: keepCards ? 180 : 1480,
      },
    )
    const chosenSet = new Set<number>(
      (() => {
        if (
          Array.isArray(data.selectedIndices) &&
          data.selectedIndices.length > 0
        ) {
          return data.selectedIndices
        }

        if (typeof data.selectedIndex === "number" && data.selectedIndex >= 0) {
          return [data.selectedIndex]
        }

        return []
      })(),
    )
    all(this.root(), ".choice-slot").forEach((slot, i) => {
      if (chosenSet.has(i)) {
        slot.classList.add("is-selected")
        this.animate(
          slot,
          [
            {
              transform: "translate3d(0,0,0) scale(1)",
            },
            {
              transform: "translate3d(0,-42px,0) scale(1.115)",
              offset: 0.65,
            },
            {
              transform: "translate3d(0,-32px,0) scale(1.09)",
            },
          ],
          {
            duration: 890,
            delay: keepCards ? 80 : 1380,
          },
        )
      } else {
        this.animate(
          slot,
          [
            {
              opacity: 1,
              transform: "translate3d(0,0,0) scale(1)",
            },
            {
              opacity: 0.38,
              transform: "translate3d(0,13px,0) scale(.94)",
            },
          ],
          {
            duration: 850,
            delay: keepCards ? 50 : 1350,
          },
        )
      }
    })

    if (chosenSet.size > 0) {
      this.impact(keepCards ? 270 : 1570, "small")
    }

    const hasResults = Boolean(
      (data.percentages && data.percentages.length > 0) ||
      (data.counts && data.counts.length > 0),
    )

    if (hasResults) {
      const cards = all(
        this.root(),
        ".choice-slot, .photo-option[data-v4-choice]",
      )
      const percentages = percentagesFor(data, cards.length)
      const showPercentages = data.showPercentages !== false
      cards.forEach((slot, i) => {
        const number = query(slot, ".result-percentage, .photo-choice-result")
        const track = query(slot, ".result-track")
        const fill = query(slot, ".result-track-fill")
        const target = Math.round(percentages[i] || 0)

        if (number) {
          number.textContent = `${target}%`
          number.style.visibility = showPercentages ? "visible" : "hidden"
          number.style.opacity = showPercentages ? "1" : "0"
        }

        if (track) {
          track.style.opacity = "1"
        }

        if (fill) {
          fill.style.transform = `scaleX(${(percentages[i] || 0) / 100})`
          fill.style.transformOrigin = "left center"
        }
      })
    }
  }
  // Fixed result clock, independent of theme entrance speed. The native
  // animations remain owned by this engine for pause, seek and cancellation.
  private resultEffect(
    node: Element | null,
    frames: Keyframe[],
    {
      duration,
      delay = 0,
      fill = "both",
      elapsedMs = 0,
      resultStartTime,
    }: {
      duration: number
      delay?: number
      fill?: FillMode
      elapsedMs?: number
      resultStartTime?: number
    },
  ): Animation | null {
    if (!node || typeof node.animate !== "function") {
      return null
    }

    const a = node.animate(frames, {
      duration,
      delay,
      fill,
      easing: "linear",
    })
    this.active.push(a)
    this.resultEffects.push(a)
    const time = a.timeline?.currentTime

    if (
      typeof time === "number" &&
      typeof resultStartTime === "number" &&
      Number.isFinite(resultStartTime)
    ) {
      // A running live authority is sampled against fresh monotonic time.
      // Seeking currentTime against a stale native timeline adds its lag again.
      a.startTime = resultStartTime
    } else if (elapsedMs > 0) {
      // Positive snapshots retain their native seek path. A zero-seed result
      // keeps native pending play instead of backdating to a stale sample.
      if (typeof time === "number") {
        a.startTime = time
      }

      a.currentTime = elapsedMs
    }

    void a.finished.catch(() => undefined)

    return a
  }

  private results(data: TadazzV4Data, resultStartTime?: number) {
    const root = this.root()
    const cards = all(root, ".choice-slot, .photo-option[data-v4-choice]")
    const percentages = percentagesFor(data, cards.length)
    const winners = new Set(topIndicesFor(data, cards.length))
    const quiz = data.mode === "quiz" && Boolean(data.solutions?.length)
    const showPercentages = data.showPercentages !== false
    const initialElapsedMs = Number.isFinite(data.resultElapsedMs)
      ? Math.max(0, data.resultElapsedMs ?? 0)
      : 0
    const accessibleLabels = cards.map((slot) =>
      slot.getAttribute("aria-label"),
    )
    const reveal = () => {
      for (const [i, slot] of cards.entries()) {
        const correct = winners.has(i)
        slot.classList.toggle("is-favourite", correct)
        slot.classList.toggle("is-correct", quiz && correct)
        slot.classList.toggle("is-incorrect", quiz && !correct)
        const label = accessibleLabels[i]

        if (label !== null && label !== undefined) {
          slot.setAttribute("aria-label", label)
        }

        const badge = query(slot, ".answer-result-badge")

        if (badge && correct) {
          badge.style.visibility = "visible"
          badge.style.opacity = "1"
          badge.setAttribute("aria-hidden", "false")
        }
      }
    }
    const paint = (progress: number, labelProgress = progress) => {
      cards.forEach((slot, i) => {
        const number = query(slot, ".result-percentage, .photo-choice-result")
        const track = query(slot, ".result-track")
        const fill = query(slot, ".result-track-fill")

        if (number) {
          number.textContent = showPercentages
            ? `${Math.round(percentages[i] * labelProgress)}%`
            : ""
          number.style.visibility = showPercentages ? "visible" : "hidden"
          number.style.opacity = showPercentages ? "1" : "0"
        }

        if (track) {
          track.style.opacity = "1"
        }

        if (fill) {
          fill.style.transition = "none"
          fill.style.transformOrigin = "left center"
          fill.style.transform = `scaleX(${(percentages[i] * progress) / 100})`
        }
      })
    }
    // The useLayoutEffect callback runs before the results frame: neutralize
    // the final React classes and badges until the authoritative milestone.
    const conceal = () => {
      for (const [i, slot] of cards.entries()) {
        slot.classList.remove("is-favourite", "is-correct", "is-incorrect")

        if (accessibleLabels[i] !== null) {
          slot.setAttribute(
            "aria-label",
            data.answers?.[i]?.title ?? data.answers?.[i]?.alt ?? String(i + 1),
          )
        }

        const badge = query(slot, ".answer-result-badge")

        if (badge) {
          badge.style.visibility = "hidden"
          badge.style.opacity = "0"
          badge.setAttribute("aria-hidden", "true")
        }

        // An implicit color transition must not freeze at its old verdict style.
        // The authored WAAPI choreography is separate and remains untouched.
        for (const animation of slot.getAnimations({ subtree: true })) {
          if ("transitionProperty" in animation) {
            animation.cancel()
          }
        }
      }
    }
    conceal()
    paint(
      this.config.reducedMotion
        ? 1
        : ease(initialElapsedMs / RESULT_PERCENTAGE_MS),
    )
    const clock = this.resultEffect(
      query(root, '[data-v4="answer-cards"]') ?? root,
      [{ opacity: 1 }, { opacity: 1 }],
      {
        duration:
          RESULT_PERCENTAGE_MS + (quiz ? RESULT_CORRECT_EMPHASIS_MS : 0),
        delay: 0,
        fill: "both",
        elapsedMs: initialElapsedMs,
        resultStartTime,
      },
    )
    this.resultSweep = clock

    if (clock) {
      clock.id = "tadazz-result-clock"
    }

    if (!clock) {
      paint(1)
      reveal()

      return
    }

    if (quiz && !this.config.reducedMotion) {
      for (const [i, slot] of cards.entries()) {
        if (winners.has(i)) {
          // Stacking is animated with the card, not by changing grid geometry.
          const frames = correctRevealFrames(this.config.originalFamily).map(
            (frame) => ({ ...frame, zIndex: 40 }),
          )
          this.resultEffect(slot, frames, {
            duration: RESULT_CORRECT_EMPHASIS_MS,
            delay: RESULT_PERCENTAGE_MS,
            fill: "none",
            elapsedMs: initialElapsedMs,
            resultStartTime,
          })
        } else if (this.config.originalFamily === "family-mixup") {
          this.resultEffect(
            slot,
            [
              { opacity: 1 },
              { opacity: 0.68, offset: 0.22 },
              { opacity: 0.68, offset: 0.76 },
              { opacity: 1 },
            ],
            {
              duration: RESULT_CORRECT_EMPHASIS_MS,
              delay: RESULT_PERCENTAGE_MS,
              fill: "none",
              elapsedMs: initialElapsedMs,
              resultStartTime,
            },
          )
        }
      }
    }

    const { token } = this
    let didReveal = false
    let cueConsumed = initialElapsedMs >= RESULT_PERCENTAGE_MS
    let tickQueued = false
    const sample = (emitCue = true) => {
      if (token !== this.token) {
        return
      }

      const progress = ease(
        Number(clock.currentTime ?? initialElapsedMs) / RESULT_PERCENTAGE_MS,
      )

      if (progress >= 1) {
        paint(1)
        reveal()

        if (!didReveal && emitCue && quiz && !cueConsumed) {
          this.cue("top-pick-reveal")
        }

        didReveal = true

        if (quiz || !emitCue) {
          cueConsumed = true
        }
      } else {
        if (didReveal) {
          conceal()
        }

        didReveal = false
        // A native hold can land either side of an integer rounding boundary.
        // Only paused labels use server authority; choreography stays native.
        const labelProgress =
          this.pausedResultDisplayElapsedMs === undefined
            ? progress
            : ease(this.pausedResultDisplayElapsedMs / RESULT_PERCENTAGE_MS)
        paint(
          this.config.reducedMotion ? 1 : progress,
          this.config.reducedMotion ? 1 : labelProgress,
        )
      }

      if (!didReveal && !tickQueued) {
        tickQueued = true
        this.tick(() => {
          tickQueued = false
          sample()
        })
      }
    }
    this.resultRepaint = () => sample(false)
    this.finalizers.push(() => {
      paint(1)
      reveal()
      didReveal = true
      cueConsumed = true
    })
    void clock.finished.then(() => sample()).catch(() => undefined)

    if (initialElapsedMs === 0) {
      this.cue("survey-reveal")
    }

    sample()
  }
  private topPick(data: TadazzV4Data) {
    const root = this.root()
    this.animate(
      query(root, ".spotlight-top"),
      [
        {
          opacity: 0,
          transform: "translateY(-30px)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 840,
        delay: 400,
      },
    )
    this.animate(
      query(root, ".spotlight-plate"),
      [
        {
          opacity: 0,
          transform: "scale(.5)",
        },
        {
          opacity: 1,
          transform: "scale(1.05)",
        },
      ],
      {
        duration: 1400,
      },
    )
    this.animate(
      query(root, ".spotlight-portrait"),
      [
        {
          opacity: 0,
          transform: "translateY(160px) rotate(-8deg) scale(.58)",
        },
        {
          opacity: 1,
          transform: "translateY(-24px) rotate(2deg) scale(1.06)",
          offset: 0.83,
        },
        {
          opacity: 1,
          transform: "translateY(0) rotate(0deg) scale(1)",
        },
      ],
      {
        duration: 1490,
        easing: V4_EASE_DRAMATIC,
      },
    )
    this.animate(
      query(root, ".spotlight-name"),
      [
        {
          opacity: 0,
          transform: "translateY(80px) scale(.87)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 1040,
        delay: 540,
      },
    )
    const hasWinner =
      (data.topIndex !== null && data.topIndex !== undefined) ||
      topIndicesFor(data, data.answers?.length ?? 0).length === 1

    if (hasWinner) {
      this.impact(690, "big")
      this.cue("top-pick-reveal", 690)
    }
  }
  private questionImage(data: TadazzV4Data) {
    if (data.cardsAlreadyOnStage) {
      return
    }

    const root = this.root()
    if (!this.sharedCardsMotion(data.questionAlreadyOnStage ? 0 : 740)) {
      all(root, ".photo-option").forEach((option, i) => {
        this.animate(
          option,
          [
            {
              opacity: 0,
              transform: "translate3d(75px,35px,0)",
            },
            {
              opacity: 1,
              transform: "none",
            },
          ],
          {
            duration: 850,
            delay: data.questionAlreadyOnStage ? i * 90 : 740 + i * 90,
          },
        )
      })
    }

    if (data.questionAlreadyOnStage) {
      return
    }

    this.animate(
      query(root, ".photo-question-img"),
      [
        {
          opacity: 0,
          transform: "translate3d(-130px,85px,0) scale(.78) rotate(-5deg)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 1370,
      },
    )

    if (data.questionAlreadyOnStage) {
      return
    }

    this.animate(
      query(root, ".photo-question-panel"),
      [
        {
          opacity: 0,
          transform: "translate3d(120px,0,0) scale(.94)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 1200,
        delay: 270,
      },
    )
  }
  private leaderboard() {
    const root = this.root()
    this.animate(
      query(root, ".leader-head"),
      [
        {
          opacity: 0,
          transform: "translateY(60px)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 880,
      },
    )
    const pages = all(root, ".fm-board-page")

    if (this.config.originalFamily === "family-mixup" && pages.length) {
      this.familyLeaderboard(pages)

      return
    }

    const rows = all(root, ".team-row")
    const bottomUp = Boolean(query(root, "[data-reveal-from-rank]"))
    const podium = Boolean(query(root, "[data-big12-podium]"))
    const timing = bottomUp
      ? familyLeaderboardReveal([rows.length]).pages[0]
      : undefined
    const runningScores: RollingScore[] = []
    rows.forEach((row, i) => {
      const roll = timing?.rows[i]
      this.animate(
        row,
        [
          {
            opacity: 0,
            transform: podium
              ? "translateY(80px) scale(.96)"
              : "translate3d(-190px,45px,0) scale(.96)",
          },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: roll?.entryMs ?? 1100,
          delay: roll?.delayMs ?? 270 + i * 180,
        },
      )
      if (roll) {
        const value = query(row, ".tz-rolling-score")
        this.startRollingScore(
          value,
          value?.dataset.score,
          roll.delayMs,
          roll.rollMs,
          runningScores,
        )
      }
    })
    this.paintRollingScores(runningScores)
  }

  private familyLeaderboard(pages: HTMLElement[]) {
    if (this.config.reducedMotion) {
      return
    }

    const rows = pages.map((page) => all(page, ".team-row"))
    const plan = familyLeaderboardReveal(
      rows.map((pageRows) => pageRows.length),
    )
    const runningScores: RollingScore[] = []
    const visible = { opacity: 1, visibility: "visible" }
    const hidden = { opacity: 0, visibility: "hidden" }
    pages.forEach((page, index) => {
      const timing = plan.pages[index]

      // Overlap pages in one grid area. Reveal the lowest page first and
      // leave the highest page on screen when all the finite effects finish.
      if (pages.length > 1) {
        const start = timing.startMs / plan.totalMs
        const end = timing.endMs / plan.totalMs
        const edge = Math.min(35, plan.pageMs / 10) / plan.totalMs
        const frames: Keyframe[] = [
          { ...(start === 0 ? visible : hidden), offset: 0 },
        ]

        if (start > 0) {
          frames.push(
            { ...hidden, offset: start },
            { ...visible, offset: start + edge },
          )
        }

        if (index === 0) {
          frames.push({ ...visible, offset: 1 })
        } else {
          frames.push(
            { ...visible, offset: end - edge },
            { ...hidden, offset: end },
            { ...hidden, offset: 1 },
          )
        }

        this.animate(page, frames, { duration: plan.totalMs, easing: "linear" })
      }

      rows[index].forEach((row, rowIndex) => {
        const { delayMs, entryMs, rollMs } = timing.rows[rowIndex]
        this.animate(
          row,
          [
            { opacity: 0, transform: "translateY(24px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: entryMs, delay: delayMs },
        )
        const value = query(row, ".fm-score-value")
        this.startRollingScore(
          value,
          value?.dataset.fmScore,
          delayMs,
          rollMs,
          runningScores,
        )
        if (row.classList.contains("fm-first")) {
          this.animate(
            query(row, ".fm-rank"),
            [
              { transform: "scale(1)" },
              { transform: "scale(1.13)", offset: 0.55 },
              { transform: "none" },
            ],
            {
              duration: Math.max(1, Math.round(plan.pageMs * 0.105)),
              delay: delayMs + rollMs,
            },
          )
        }
      })
    })
    this.paintRollingScores(runningScores)
  }

  private startRollingScore(
    node: HTMLElement | null,
    rawScore: string | undefined,
    delay: number,
    duration: number,
    runningScores: RollingScore[],
  ) {
    const target = Number(rawScore)
    if (this.config.reducedMotion || !node || !Number.isFinite(target)) return

    const animation = this.animate(
      node,
      [{ transform: "translateY(0.22em)" }, { transform: "none" }],
      { duration, delay, easing: "cubic-bezier(.2,.7,.3,1)" },
    )
    if (!animation) return

    const { token } = this
    const settle = () => {
      node.textContent = target.toLocaleString()
    }
    this.finalizers.push(settle)
    node.textContent = "0"
    runningScores.push({ node, target, animation })
    void animation.finished
      .then(() => {
        if (token === this.token) settle()
      })
      .catch(() => undefined)
  }

  private paintRollingScores(runningScores: RollingScore[]) {
    const { token } = this
    const paint = () => {
      if (token !== this.token) {
        return
      }

      let running = false
      for (const item of runningScores) {
        const p =
          item.animation.playState === "finished"
            ? 1
            : (item.animation.effect?.getComputedTiming().progress ?? 0)
        item.node.textContent = rollingLeaderboardScore(
          item.target,
          p,
        ).toLocaleString()

        if (item.animation.playState !== "finished") {
          running = true
        }
      }

      if (running) {
        this.tick(paint)
      }
    }

    if (runningScores.length) {
      paint()
    }
  }
  private recap() {
    const root = this.root()
    this.animate(
      query(root, ".story-connection"),
      [
        {
          opacity: 0,
          transform: "scaleX(.06)",
        },
        {
          opacity: 0.82,
          transform: "scaleX(1)",
        },
      ],
      {
        duration: 1650,
        delay: 970,
      },
    )
    all(root, ".choice-slot").forEach((slot, i) => {
      this.animate(
        slot,
        [
          {
            opacity: 0,
            transform: `translate3d(${(i - 2) * -45}px,145px,0) rotate(${(i - 2) * -4}deg) scale(.72)`,
          },
          {
            opacity: 1,
            transform: "translate3d(0,-10px,0) rotate(0deg) scale(1.02)",
            offset: 0.85,
          },
          {
            opacity: 1,
            transform: "translate3d(0,0,0) scale(1)",
          },
        ],
        {
          duration: 1230,
          delay: 180 + i * 140,
          easing: V4_EASE_DRAMATIC,
        },
      )
    })
    this.animate(
      query(root, ".story-finale"),
      [
        {
          opacity: 0,
          transform: "translate3d(0,70px,0) scale(.88)",
        },
        {
          opacity: 1,
          transform: "translate3d(0,-8px,0) scale(1.03)",
          offset: 0.76,
        },
        {
          opacity: 1,
          transform: "translate3d(0,0,0) scale(1)",
        },
      ],
      {
        duration: 1240,
        delay: 1450,
        easing: V4_EASE_DRAMATIC,
      },
    )
    this.cue("story-begin", 1800)
  }
  private interlude() {
    const root = this.root()

    if (this.config.originalFamily === "family-mixup") {
      // No stage-wide impact, rays or zoom: only the title and foreground move.
      this.animate(
        query(root, ".interlude-title"),
        [
          { opacity: 0, transform: "translateY(12px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 750 },
      )

      return
    }

    this.animate(
      query(root, ".interlude-ray"),
      [
        {
          opacity: 0,
          transform: "translate(-50%,-50%) scale(.6)",
        },
        {
          opacity: 1,
          transform: "translate(-50%,-50%) scale(1.25)",
        },
      ],
      {
        duration: 1500,
      },
    )
    this.animate(
      query(root, ".interlude-mini"),
      [
        {
          opacity: 0,
          transform: "translateY(40px)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 950,
        delay: 380,
      },
    )
    this.animate(
      query(root, ".interlude-title"),
      [
        {
          opacity: 0,
          transform: "translateY(110px) scale(.7)",
        },
        {
          opacity: 1,
          transform: "translateY(-15px) scale(1.035)",
          offset: 0.8,
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 1310,
        delay: 220,
        easing: V4_EASE_DRAMATIC,
      },
    )
    this.animate(
      query(root, ".interlude-rule"),
      [
        {
          opacity: 0,
          transform: "scaleX(.03)",
        },
        {
          opacity: 1,
          transform: "scaleX(1)",
        },
      ],
      {
        duration: 980,
        delay: 660,
      },
    )
    this.impact(400, "small")
  }
  private zWipe() {
    const root = this.root()
    this.animate(
      query(root, ".wipe:not(.second)"),
      [
        {
          opacity: 0,
          transform: "translateX(-2000px) skewX(-22deg)",
        },
        {
          opacity: 1,
          transform: "translateX(700px) skewX(-22deg)",
          offset: 0.38,
        },
        {
          opacity: 0.85,
          transform: "translateX(2450px) skewX(-22deg)",
        },
      ],
      {
        duration: 1490,
        easing: "cubic-bezier(.55,0,.22,1)",
      },
    )
    this.animate(
      query(root, ".wipe.second"),
      [
        {
          opacity: 0,
          transform: "translateX(2500px) skewX(21deg)",
        },
        {
          opacity: 1,
          transform: "translateX(600px) skewX(21deg)",
          offset: 0.55,
        },
        {
          opacity: 0,
          transform: "translateX(-2000px) skewX(21deg)",
        },
      ],
      {
        duration: 1570,
        delay: 160,
        easing: "cubic-bezier(.55,0,.22,1)",
      },
    )
    this.impact(680, "small")
    this.cue("wipe-covered", 720, () => this.config.onWipeCovered?.())
  }
  private holdScene(durationMs: number) {
    if (typeof document === "undefined") {
      return
    }

    const owner = this.fx() ?? this.root()

    if (!owner || typeof owner.appendChild !== "function") {
      return
    }

    const clock = document.createElement("span")
    clock.setAttribute("aria-hidden", "true")
    clock.style.cssText =
      "position:absolute;width:0;height:0;visibility:hidden;pointer-events:none;"
    owner.appendChild(clock)
    this.finalizers.push(() => {
      try {
        clock.remove()
      } catch {
        /* Ignore */
      }
    })
    this.animate(
      clock,
      [
        {
          opacity: 0,
        },
        {
          opacity: 0,
        },
      ],
      {
        duration: durationMs,
      },
    )
  }
  play(
    scene: TadazzV4Scene,
    data: TadazzV4Data = {},
    resultStartTime?: number,
  ): Promise<boolean> {
    this.stop()
    this.scene = scene
    this.cue(`scene:${scene}`)
    const { token } = this
    const root = this.root()
    const safeData = data || {}

    if (this.config.originalFamily === "family-mixup") {
      const buzzer = query(root, ".fm-buzzer")
      buzzer?.setAttribute(
        "data-buzzer-state",
        scene === "vote-locked" ? "expired" : "idle",
      )
      buzzer?.setAttribute(
        "data-buzzer-motion",
        this.config.reducedMotion ? "reduce" : "full",
      )

      if (scene === "question" || scene === "question-image") {
        this.animate(
          query(root, ".fm-buzzer i"),
          [
            { transform: "translateY(-10px)" },
            { transform: "translateY(3px)", offset: 0.38 },
            { transform: "translateY(-10px)" },
          ],
          { duration: 620, delay: 90 },
        )
      }
    }

    const duration = (
      safeData as {
        durationMs?: number
      }
    ).durationMs
    const authoredDuration =
      typeof duration === "number" && duration > 0 ? duration : undefined
    /* oxlint-disable max-params -- Preserve the existing positional protocol/animation API; changing callers is outside this lint repair. */
    const fade = (
      selector: string,
      delay = 100,
      durationValue = 880,
      from = "translate3d(0,38px,0) scale(.97)",
    ) =>
      this.animate(
        query(root, selector),
        [
          {
            opacity: 0,
            transform: from,
          },
          {
            opacity: 1,
            transform: "none",
          },
        ],
        {
          delay,
          duration: durationValue,
        },
      )
    /* oxlint-enable max-params */
    fade(".full-head", 100, 900)
    fade(".full-corner-logo", 70, 670, "translate3d(-32px,0,0) scale(.94)")
    fade(".full-status-pill", 160, 660, "translate3d(24px,0,0) scale(.96)")

    switch (scene) {
      case "question":
        if (data.photoLayout) {
          this.questionImage(data)

          break
        }

        this.questionMotion(100)
        this.animate(
          query(root, ".rail.top"),
          [
            {
              opacity: 0,
              transform: "scaleX(.1)",
            },
            {
              opacity: 0.8,
              transform: "scaleX(1)",
            },
          ],
          {
            duration: 1300,
            delay: 250,
          },
        )
        this.animate(
          query(root, ".hud-focus"),
          [
            {
              opacity: 0,
              transform: "translateY(30px)",
            },
            {
              opacity: 1,
              transform: "none",
            },
          ],
          {
            duration: 850,
            delay: 820,
          },
        )

        break

      case "picture-answers":
        if (!data.questionAlreadyOnStage && !data.cardsAlreadyOnStage) {
          this.questionMotion(70)
        }

        if (!data.cardsAlreadyOnStage) {
          this.cardsMotion(370)
        }

        break

      case "voting-open":
        if (data.photoLayout) {
          this.questionImage(data)
        }

        this.voting(false, data)

        break

      case "countdown":
        if (data.photoLayout) {
          this.questionImage(data)
        }

        this.countdown(data)

        break

      case "vote-locked":
        this.voting(true, data)

        break

      case "chosen":
        this.chosen(data)

        break

      case "survey-results":
        this.results(data, resultStartTime)

        break

      case "top-pick":
        this.topPick(data)

        break

      case "question-image":
        this.questionImage(data)

        break

      case "leaderboard":
        this.leaderboard()

        break

      case "round-recap":
        this.recap()

        break

      case "interlude":
        this.interlude()

        break

      case "z-wipe":
        this.zWipe()

        break

      case "company-opening":
        this.cue("company-ident", 0)
        this.cue("tadazz-welcome", 2070)
        this.holdScene(authoredDuration ?? 2940)

        break

      case "grand-opening":
        this.cue("opening-portal", 1600)
        this.cue("opening-logo", 2650)
        this.holdScene(authoredDuration ?? 4360)

        break

      case "representative-directory":
        fade(
          ".full-directory-dial",
          170,
          760,
          "translate3d(0,18px,0) scale(.96)",
        )
        all(root, ".full-directory-col").forEach((column, col) => {
          this.animate(
            column,
            [
              {
                opacity: 0,
                transform: "translate3d(0,18px,0) scale(.98)",
              },
              {
                opacity: 1,
                transform: "none",
              },
            ],
            {
              delay: 140 + col * 90,
              duration: 700,
            },
          )
          all(column, ".full-rep-row").forEach((row, i) => {
            this.animate(
              row,
              [
                {
                  opacity: 0,
                  transform: "translate3d(0,27px,0)",
                },
                {
                  opacity: 1,
                  transform: "none",
                },
              ],
              {
                delay: 300 + i * 45 + col * 65,
                duration: 650,
              },
            )
          })
        })
        this.cue("directory-loaded", 650)
        this.holdScene(authoredDuration ?? 1500)

        break

      case "phone-instructions":
        fade(
          ".full-phone",
          190,
          1300,
          "translate3d(-100px,110px,0) rotate(-8deg) scale(.80)",
        )
        all(root, ".full-step").forEach((step, i) => {
          this.animate(
            step,
            [
              {
                opacity: 0,
                transform: "translate3d(85px,0,0) scale(.96)",
              },
              {
                opacity: 1,
                transform: "none",
              },
            ],
            {
              delay: 450 + i * 320,
              duration: 850,
            },
          )
        })
        all(root, ".full-number-key").forEach((key, i) => {
          this.animate(
            key,
            [
              {
                backgroundColor: "#35125e",
                transform: "scale(1)",
              },
              {
                backgroundColor: i % 2 ? "#31a7dc" : "#dbff51",
                transform: "scale(1.13)",
                offset: 0.5,
              },
              {
                backgroundColor: "#35125e",
                transform: "scale(1)",
              },
            ],
            {
              duration: 590,
              delay: 1150 + i * 180,
            },
          )
        })
        this.cue("phone-ready", 1490)
        this.holdScene(authoredDuration ?? 2000)

        break

      case "connection-readiness":
        all(root, ".full-table-led").forEach((tile, i) => {
          this.animate(
            tile,
            [
              {
                opacity: 0,
                transform: "translate3d(0,35px,0) scale(.84)",
              },
              {
                opacity: 1,
                transform: "none",
              },
            ],
            {
              duration: 540,
              delay: 300 + ((i + 1) % 10) * 62 + Math.floor(i / 10) * 80,
            },
          )
        })
        fade(".full-connection-status", 1200, 750)
        this.cue("readiness-grid", 600)
        this.holdScene(authoredDuration ?? 1500)

        break

      case "round-one":

      case "round-two":
        this.animate(
          query(root, ".full-launch-glow"),
          [
            {
              opacity: 0,
              transform: "translate(-50%,-50%) scale(.5)",
            },
            {
              opacity: 1,
              transform: "translate(-50%,-50%) scale(1.15)",
            },
          ],
          {
            duration: 1800,
          },
        )
        this.animate(
          query(root, ".full-round-plaque"),
          [
            {
              opacity: 0,
              transform: "translate3d(0,150px,0) scale(.76)",
            },
            {
              opacity: 1,
              transform: "none",
            },
          ],
          {
            delay: 390,
            duration: 1250,
          },
        )
        this.animate(
          query(root, ".full-round-underline"),
          [
            {
              opacity: 0,
              transform: "scaleX(.01)",
            },
            {
              opacity: 1,
              transform: "scaleX(1)",
            },
          ],
          {
            delay: 1200,
            duration: 970,
          },
        )
        this.impact(700, "small")
        this.cue("round-launch", 1600)
        this.holdScene(authoredDuration ?? 2500)

        break

      case "story-progress":
        all(root, ".full-progress-piece").forEach((card, i) => {
          this.animate(
            card,
            [
              {
                opacity: 0,
                transform: "translate3d(0,105px,0) scale(.77)",
              },
              {
                opacity: 1,
                transform: "translate3d(0,-10px,0) scale(1.03)",
                offset: 0.84,
              },
              {
                opacity: 1,
                transform: "none",
              },
            ],
            {
              duration: 1090,
              delay: 220 + i * 135,
              easing: V4_EASE_DRAMATIC,
            },
          )
        })
        fade(".full-progress-bottom", 1300, 740)
        this.animate(
          query(root, ".full-progress-bridge"),
          [
            {
              opacity: 0,
              transform: "scaleX(.03)",
            },
            {
              opacity: 0.9,
              transform: "scaleX(1)",
            },
          ],
          {
            delay: 950,
            duration: 1350,
          },
        )
        this.cue("story-progress-update", 1280)
        this.holdScene(authoredDuration ?? 2200)

        break

      case "tie-break": {
        const hasResolved =
          (
            data as {
              resolvedIndex?: number | null
            }
          ).resolvedIndex !== null &&
          (
            data as {
              resolvedIndex?: number | null
            }
          ).resolvedIndex !== undefined
        this.cue(
          hasResolved ? "tie-resolved" : "tie-unresolved",
          hasResolved ? 1810 : 1510,
        )
        this.holdScene(authoredDuration ?? 2500)

        break
      }

      case "story-assembly":

      case "story-live":
        // Reference React renderer owns choreography; server owns advancement.
        // Do not replay the previous kit's decorative story audio.
        this.holdScene(1)

        break

      case "grand-finale":
        this.cue("finale-impact", 3920)
        this.cue("curtains-closed", 8680)
        this.holdScene(authoredDuration ?? 9200)

        break
    }

    for (const a of root.getAnimations?.({
      subtree: true,
    }) ?? []) {
      if (
        !this.active.includes(a) &&
        a.effect?.getTiming().iterations !== Infinity
      ) {
        this.active.push(a)
      }
    }

    if (this.config.reducedMotion) {
      // Hidden preview bootstraps can suspend WebKit timelines even at 1 ms.
      // Settle decoration explicitly; the authored clock keeps its real timing.
      for (const animation of this.active) {
        if (
          animation === this.countdownSweep ||
          animation === this.resultSweep ||
          animation.effect?.getTiming().iterations === Infinity
        ) {
          continue
        }

        try {
          animation.finish()
        } catch {
          // A canceled or detached decorative effect is already unavailable.
        }
      }
    }

    // A reduced-motion frame is already at its final decorative state. Waiting
    // for a browser's hidden-element finish notification would reintroduce a
    // rendering dependency; only genuine countdown/result clocks remain pending.
    const pending = this.config.reducedMotion
      ? this.active.filter(
          (animation) =>
            animation === this.countdownSweep || animation === this.resultSweep,
        )
      : this.active

    return Promise.allSettled(pending.map((a) => a.finished)).then(
      () => token === this.token,
    )
  }
  dispose() {
    this.stop()
  }
}
