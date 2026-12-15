import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react"
import type { RuntimeSnapshot } from "../../core/packages/protocol"
import {
  STAGE_ANIMATION_PRESETS,
  type StageAnimationPreset,
  type StageAnimationSlot,
} from "../../core/card-appearance"
import { isSharedAnswerEntrance } from "../../core/answer-entrances"
import {
  planAnswerEntrance,
  sharedAnswerCards,
  type AnswerEntranceTrack,
} from "../answer-entrance-motion"

interface StageEffect {
  frames: Keyframe[]
  easing: string
}
type SDKMotionTrack = AnswerEntranceTrack & { easing?: string }
const cssFrames = new Map<StageAnimationPreset, StageEffect>()
const answerPhases = new Set(["answerCards", "voting"])
const reducedQuery = "(prefers-reduced-motion: reduce)"
function subscribeReducedMotion(update: () => void) {
  const media = window.matchMedia(reducedQuery)
  media.addEventListener("change", update)

  return () => media.removeEventListener("change", update)
}
const readReducedMotion = () => window.matchMedia(reducedQuery).matches
const serverReducedMotion = () => false
function useSystemReducedMotion() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    serverReducedMotion,
  )
}
/** Read the platform's actual stylesheet, so SDK and native presets cannot drift. */
function stageFrames(
  root: HTMLElement,
  preset: StageAnimationPreset,
): StageEffect {
  if (preset === "none") {
    return { frames: [], easing: "linear" }
  }

  const cached = cssFrames.get(preset)

  if (cached) {
    return cached
  }

  const probe = document.createElement("span")
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;left:-10000px;top:-10000px;width:1px;height:1px"
  probe.className = `tada-entrance-${preset}`
  probe.style.animationDuration = "1000ms"
  root.appendChild(probe)
  const animation = probe.getAnimations().at(0)
  const frames =
    animation?.effect instanceof KeyframeEffect
      ? animation.effect.getKeyframes().map((frame) => {
          const { computedOffset: _computedOffset, ...keyframe } = frame

          return keyframe
        })
      : []
  const effect = {
    frames,
    easing: animation?.effect?.getTiming().easing ?? "linear",
  }
  animation?.cancel()
  probe.remove()

  if (frames.length) {
    cssFrames.set(preset, effect)
  }

  return effect
}

function styledFrames(target: HTMLElement, frames: Keyframe[]): Keyframe[] {
  const style = getComputedStyle(target)
  const baseTransform = style.transform === "none" ? "" : style.transform
  const baseFilter = style.filter === "none" ? "" : style.filter

  return frames.map((frame) => ({
    ...frame,
    ...(frame.opacity !== undefined
      ? { opacity: Number(frame.opacity) * Number(style.opacity) }
      : {}),
    ...(typeof frame.transform === "string" && baseTransform
      ? {
          transform: [
            frame.transform === "none" ? "" : frame.transform,
            baseTransform,
          ]
            .filter(Boolean)
            .join(" "),
        }
      : {}),
    ...(typeof frame.filter === "string" && baseFilter
      ? {
          filter: [baseFilter, frame.filter === "none" ? "" : frame.filter]
            .filter(Boolean)
            .join(" "),
        }
      : {}),
  }))
}

interface MotionGroup {
  key: string
  targets: Set<Element>
  animations: Animation[]
}

function cancel(group: MotionGroup) {
  for (const animation of group.animations) {
    animation.cancel()
  }
  group.animations = []
  group.targets.clear()
}

function play(
  group: MotionGroup,
  tracks: SDKMotionTrack[],
  {
    elapsed,
    paused,
    reduced,
  }: {
    elapsed: number | undefined
    paused: boolean
    reduced: boolean
  },
) {
  for (const track of tracks) {
    if (
      reduced ||
      (paused && elapsed === undefined) ||
      (elapsed !== undefined && elapsed >= track.delay + track.duration)
    ) {
      continue
    }

    const animation = track.target.animate(track.frames, {
      duration: track.duration,
      delay: track.delay,
      easing: track.easing ?? "linear",
      fill: "backwards",
    })
    animation.id = "tadazz-sdk-motion"

    if (elapsed !== undefined && Number.isFinite(elapsed)) {
      animation.currentTime = Math.max(0, elapsed)
    }

    if (paused) {
      animation.pause()
    }

    void animation.finished.catch(() => undefined)
    group.animations.push(animation)
  }
}

function stageTracks(
  root: HTMLElement,
  nodes: HTMLElement[],
  slot: StageAnimationSlot,
): SDKMotionTrack[] {
  const { frames, easing } = stageFrames(root, slot.preset)

  if (!frames.length) {
    return []
  }

  return nodes.map((target, index) => ({
    target,
    frames: styledFrames(target, frames),
    easing,
    duration: slot.durationMs,
    delay: slot.timing === "sequential" ? index * slot.staggerMs : 0,
  }))
}

export function questionMotionKey(snapshot: RuntimeSnapshot): string {
  return (
    snapshot.presentation?.answerEntranceKey ??
    `${snapshot.roomId}:${snapshot.questionId}`
  )
}

/** Local painting follows host time. A transport epoch or heartbeat never replays an entrance. */
export function useSDKMotion(
  root: RefObject<HTMLElement | null>,
  snapshot: RuntimeSnapshot,
) {
  const systemReducedMotion = useSystemReducedMotion()
  const groups = useRef(new Map<string, MotionGroup>())
  const cssAnimations = useRef(new WeakSet<Animation>())
  useLayoutEffect(
    () => () => {
      for (const group of groups.current.values()) {
        cancel(group)
      }
      groups.current.clear()
    },
    [],
  )
  useLayoutEffect(() => {
    const node = root.current

    if (!node) {
      return
    }

    const { presentation } = snapshot
    const reduced = snapshot.reducedMotion || systemReducedMotion
    const active = new Set<string>()
    const key = questionMotionKey(snapshot)
    const run = (
      name: string,
      runKey: string,
      {
        targets,
        tracks,
        elapsed,
      }: {
        targets: HTMLElement[]
        tracks: (nodes: HTMLElement[]) => SDKMotionTrack[]
        elapsed: number | undefined
      },
    ) => {
      active.add(name)
      let group = groups.current.get(name)

      if (!group || group.key !== runKey) {
        if (group) {
          cancel(group)
        }

        group = { key: runKey, targets: new Set(), animations: [] }
        groups.current.set(name, group)
      }

      const fresh = targets.filter((target) => !group.targets.has(target))
      // Already-painted semantic nodes are never hidden again on clock updates.
      for (const target of fresh) {
        group.targets.add(target)
      }
      play(group, fresh.length ? tracks(fresh) : [], {
        elapsed,
        paused: snapshot.paused,
        reduced,
      })

      if (reduced) {
        for (const animation of group.animations) {
          animation.cancel()
        }
        group.animations = []
      } else {
        for (const animation of group.animations) {
          if (
            elapsed !== undefined &&
            Number.isFinite(elapsed) &&
            (snapshot.paused ||
              typeof animation.currentTime !== "number" ||
              Math.abs(animation.currentTime - elapsed) > 120)
          ) {
            animation.currentTime = Math.max(0, elapsed)
          }

          if (snapshot.paused && animation.playState === "running") {
            animation.pause()
          } else if (!snapshot.paused && animation.playState === "paused") {
            animation.play()
          }
        }
      }
    }
    const select = (selector: string) =>
      Array.from(node.querySelectorAll<HTMLElement>(selector))
    const entrance = presentation?.answerEntrance

    if (answerPhases.has(snapshot.phase) && snapshot.role !== "player") {
      const elapsed =
        presentation?.answerEntranceElapsedMs ??
        (snapshot.phase === "answerCards" ? snapshot.phaseElapsedMs : undefined)
      const cards = sharedAnswerCards(node)

      if (isSharedAnswerEntrance(entrance)) {
        // Late admission without an entrance clock shows settled answers.
        const settledElapsed =
          elapsed ?? (snapshot.phase === "voting" ? 86400000 : undefined)
        const stage = node.parentElement ?? node
        run("answers", `${key}:${entrance}`, {
          targets: cards,
          tracks: (nodes) =>
            planAnswerEntrance(entrance, cards, { stage }).filter((track) =>
              nodes.some(
                (card) => card === track.target || card.contains(track.target),
              ),
            ),
          elapsed: settledElapsed,
        })
      } else {
        const slot = presentation?.stageAnimations?.answerEntrance

        if (slot && slot.preset !== "none") {
          run("answers", `${key}:${JSON.stringify(slot)}`, {
            targets: cards,
            tracks: (nodes) => stageTracks(node, nodes, slot),
            elapsed:
              elapsed ?? (snapshot.phase === "voting" ? 86400000 : undefined),
          })
        }
      }

      const badge = presentation?.stageAnimations?.answerBadgeEntrance

      if (badge && badge.preset !== "none" && entrance !== "snap-build") {
        run("badges", `${key}:${JSON.stringify(badge)}`, {
          targets: select(
            '[data-tadazz-answer-badge],[data-studio-element^="answer-badge:"]',
          ),
          tracks: (nodes) => stageTracks(node, nodes, badge),
          elapsed:
            elapsed ?? (snapshot.phase === "voting" ? 86400000 : undefined),
        })
      }
    }

    const question = presentation?.stageAnimations?.questionEntrance

    if (
      snapshot.phase === "question" &&
      question &&
      question.preset !== "none"
    ) {
      run("question", `${key}:${JSON.stringify(question)}`, {
        targets: select('[data-tadazz-question],[data-studio-element="title"]'),
        tracks: (nodes) => stageTracks(node, nodes, question),
        elapsed: snapshot.phaseElapsedMs,
      })
    }

    const result = presentation?.stageAnimations?.resultsRevealEntrance

    if (
      ["results", "personalResult"].includes(snapshot.phase) &&
      result &&
      result.preset !== "none"
    ) {
      run("results", `${key}:${snapshot.phase}:${JSON.stringify(result)}`, {
        targets: select('[data-tadazz-result],[data-studio-element="results"]'),
        tracks: (nodes) => stageTracks(node, nodes, result),
        elapsed: snapshot.phaseElapsedMs,
      })
    }

    for (const [name, group] of groups.current) {
      if (!active.has(name)) {
        cancel(group)
        groups.current.delete(name)
      }
    }
    // Authored CSS effects and editable decorations use the same pause/restore clock.
    for (const animation of node.getAnimations({ subtree: true })) {
      if (!("animationName" in animation)) {
        continue
      }

      if (reduced) {
        animation.cancel()

        continue
      }

      if (!cssAnimations.current.has(animation)) {
        cssAnimations.current.add(animation)

        if (snapshot.phaseElapsedMs !== undefined) {
          animation.currentTime = snapshot.phaseElapsedMs
        }
      }

      if (snapshot.paused && animation.playState === "running") {
        animation.pause()
      } else if (!snapshot.paused && animation.playState === "paused") {
        animation.play()
      }
    }
  })
}

export interface ThemeAnimationOptions {
  durationMs?: number
  delayMs?: number
  /** Use a host-owned identity when the same component survives a phase boundary. */
  key?: string
  elapsedMs?: number
}

/** Apply any standard entrance to an existing element without changing its design. */
export function useThemeAnimation(
  root: RefObject<HTMLElement | null>,
  snapshot: RuntimeSnapshot,
  options: ThemeAnimationOptions & { preset: StageAnimationPreset },
) {
  const { preset } = options
  const systemReducedMotion = useSystemReducedMotion()
  const current = useRef<MotionGroup>({
    key: "",
    targets: new Set(),
    animations: [],
  })
  const key = `${
    options.key ?? `${questionMotionKey(snapshot)}:${snapshot.phase}`
  }:${preset}:${options.durationMs ?? 800}:${options.delayMs ?? 0}`
  useLayoutEffect(() => {
    const node = root.current

    if (!node || !STAGE_ANIMATION_PRESETS.includes(preset)) {
      return
    }

    const group = current.current

    if (group.key !== key) {
      cancel(group)
      group.key = key
    }

    if (!group.targets.has(node)) {
      group.targets.add(node)
      const effect = stageFrames(node, preset)
      const frames = styledFrames(node, effect.frames)

      if (frames.length) {
        play(
          group,
          [
            {
              target: node,
              frames,
              easing: effect.easing,
              duration: options.durationMs ?? 800,
              delay: options.delayMs ?? 0,
            },
          ],
          {
            elapsed: options.elapsedMs ?? snapshot.phaseElapsedMs,
            paused: snapshot.paused,
            reduced: snapshot.reducedMotion || systemReducedMotion,
          },
        )
      }
    }

    for (const animation of group.animations) {
      const elapsed = options.elapsedMs ?? snapshot.phaseElapsedMs

      if (
        elapsed !== undefined &&
        Number.isFinite(elapsed) &&
        (snapshot.paused ||
          typeof animation.currentTime !== "number" ||
          Math.abs(animation.currentTime - elapsed) > 120)
      ) {
        animation.currentTime = Math.max(0, elapsed)
      }

      if (snapshot.reducedMotion || systemReducedMotion) {
        animation.cancel()
      } else if (snapshot.paused && animation.playState === "running") {
        animation.pause()
      } else if (!snapshot.paused && animation.playState === "paused") {
        animation.play()
      }
    }
  })
  useLayoutEffect(() => () => cancel(current.current), [])
}
