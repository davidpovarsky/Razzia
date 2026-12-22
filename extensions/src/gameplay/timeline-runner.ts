// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import { isPerfectPairSceneEnabled } from "../core/perfect-pair-scene"
import { isThroughTheYearsSceneEnabled } from "../core/show-themes/through-the-years"
import { isBirthdaySceneEnabled } from "../core/birthday-scene"
import { isUnconfiguredMediaScene } from "../core/optional-media-scene"
import type { TimelineItem, SceneConfig } from "../core/studio-timeline-schema"
import { sceneMediaCompletionSource } from "../core/media-completion"

export interface TimelineStepState {
  index: number
  total: number
  item: TimelineItem
  scene?: SceneConfig
  canAcceptAnswers: boolean
  advanceMode: "auto" | "manual" | "onMediaEnd"
  durationMs: number
  safetyTimeoutMs?: number
}

function resolveSceneAdvanceMode(
  scene: SceneConfig | undefined,
): "auto" | "manual" | "onMediaEnd" {
  if (!scene || !("advance" in scene)) {
    return "manual"
  }

  const rawAdvance =
    (scene as { advance?: "auto" | "manual" | "onMediaEnd" }).advance ??
    "manual"

  if (rawAdvance === "manual") {
    return "manual"
  }

  if (rawAdvance === "onMediaEnd") {
    return "onMediaEnd"
  }

  // Legacy compatibility: endBehavior: "advanceNext" on opening/closing/media with foreground video/audio
  if (
    "endBehavior" in scene &&
    scene.endBehavior === "advanceNext" &&
    "mediaType" in scene &&
    (scene.mediaType === "video" || scene.mediaType === "audio") &&
    typeof scene.mediaUrl === "string" &&
    scene.mediaUrl.trim().length > 0
  ) {
    return "onMediaEnd"
  }

  return rawAdvance
}

export function computeSceneSafetyTimeoutMs(
  scene: SceneConfig | undefined,
  advanceMode: "auto" | "manual" | "onMediaEnd",
  durationMs: number,
): number | undefined {
  if (advanceMode === "manual") {
    return undefined
  }

  if (advanceMode === "auto") {
    return durationMs
  }

  // AdvanceMode === "onMediaEnd"
  const media = sceneMediaCompletionSource(scene, true)

  // Looping audio and a missing timed source still use the bounded visual duration.
  if (!media || media.loop) {
    return durationMs
  }

  const explicitFallback =
    scene && "mediaEndFallbackMs" in scene
      ? (scene as { mediaEndFallbackMs?: number }).mediaEndFallbackMs
      : undefined

  if (
    typeof explicitFallback === "number" &&
    Number.isFinite(explicitFallback) &&
    explicitFallback >= 500
  ) {
    return Math.min(600000, Math.max(durationMs, explicitFallback))
  }

  // A song accompanying a title/image can be longer than its visual duration.
  // Missing media or denied autoplay still reaches a bounded authoritative fallback.
  if (media.kind === "soundtrack") {
    return 600000
  }

  // When durationMs is still at or below the 5000ms default, do not cut an 8s–25s clip at 5s;
  // use a bounded 30s safety timeout unless durationMs is explicitly longer (then add 5s grace).
  if (durationMs <= 5000) {
    return 30000
  }

  return durationMs + 5000
}

/**
 * Server and gameplay runner managing progression through the timeline of all 10 card kinds.
 * Enforces:
 * - Non-question scenes (transition, animation, media, leaderboard, interimResults, countdown, opening, closing)
 *   do not accept answer submissions.
 * - Accurate advance modes (auto vs manual) and duration timings.
 * - Isolated question index mapping so question numbering is independent of non-question scene placement.
 */
export class TimelineRunner {
  private currentIndex: number
  private readonly timeline: TimelineItem[]
  private readonly scenes: Record<string, SceneConfig>

  constructor(
    timeline: TimelineItem[],
    scenes: Record<string, SceneConfig> = {},
  ) {
    this.timeline = timeline
    this.scenes = scenes
    this.currentIndex = this.findEnabledIndex(0, 1) ?? timeline.length
  }

  get length(): number {
    return this.timeline.length
  }

  get index(): number {
    return this.currentIndex
  }

  get currentItem(): TimelineItem | undefined {
    return this.timeline[this.currentIndex]
  }

  get currentScene(): SceneConfig | undefined {
    const item = this.currentItem

    if (!item || item.kind === "question") {
      return undefined
    }

    return this.scenes[item.sceneId]
  }

  get isQuestion(): boolean {
    return this.currentItem?.kind === "question"
  }

  getItem(index: number): TimelineItem | undefined {
    return this.timeline[index]
  }

  private isEnabled(item: TimelineItem): boolean {
    if (item.kind === "question") {
      return true
    }

    const scene = this.scenes[item.sceneId]
    return !isUnconfiguredMediaScene(scene) &&
      isBirthdaySceneEnabled(scene) &&
      isPerfectPairSceneEnabled(scene) &&
      isThroughTheYearsSceneEnabled(scene)
  }

  private findEnabledIndex(
    from: number,
    direction: 1 | -1,
  ): number | undefined {
    for (
      let index = from;
      index >= 0 && index < this.timeline.length;
      index += direction
    ) {
      if (this.isEnabled(this.timeline[index])) {
        return index
      }
    }

    return undefined
  }

  peekNextItem(): TimelineItem | undefined {
    const index = this.findEnabledIndex(this.currentIndex + 1, 1)

    return index === undefined ? undefined : this.timeline[index]
  }

  peekPrevious(): TimelineStepState | null {
    const prevIndex = this.findEnabledIndex(this.currentIndex - 1, -1)

    if (prevIndex === undefined) {
      return null
    }

    const item = this.timeline[prevIndex]
    const scene =
      item.kind === "question" ? undefined : this.scenes[item.sceneId]
    const advanceMode = resolveSceneAdvanceMode(scene)
    const durationMs =
      scene && "durationMs" in scene
        ? ((scene as { durationMs?: number }).durationMs ?? 5000)
        : 5000
    const safetyTimeoutMs = computeSceneSafetyTimeoutMs(
      scene,
      advanceMode,
      durationMs,
    )

    return {
      index: prevIndex,
      total: this.timeline.length,
      item,
      scene,
      canAcceptAnswers: item.kind === "question",
      advanceMode,
      durationMs,
      safetyTimeoutMs,
    }
  }

  get canAcceptAnswers(): boolean {
    return this.isQuestion
  }

  getAdvanceMode(): "auto" | "manual" | "onMediaEnd" {
    return resolveSceneAdvanceMode(this.currentScene)
  }

  getDurationMs(): number {
    const scene = this.currentScene

    if (scene && "durationMs" in scene) {
      return (scene as { durationMs?: number }).durationMs ?? 5000
    }

    return 5000
  }

  getCurrentStep(): TimelineStepState | null {
    const item = this.currentItem

    if (!item) {
      return null
    }

    const advanceMode = this.getAdvanceMode()
    const durationMs = this.getDurationMs()

    return {
      index: this.currentIndex,
      total: this.timeline.length,
      item,
      scene: this.currentScene,
      canAcceptAnswers: this.canAcceptAnswers,
      advanceMode,
      durationMs,
      safetyTimeoutMs: computeSceneSafetyTimeoutMs(
        this.currentScene,
        advanceMode,
        durationMs,
      ),
    }
  }

  advance(): { step: TimelineStepState | null; done: boolean } {
    const next = this.findEnabledIndex(this.currentIndex + 1, 1)

    if (next === undefined) {
      return { step: null, done: true }
    }

    this.currentIndex = next

    return { step: this.getCurrentStep(), done: false }
  }

  canPrevious(): boolean {
    return this.findEnabledIndex(this.currentIndex - 1, -1) !== undefined
  }

  previous(): { step: TimelineStepState | null; done: boolean } {
    const previous = this.findEnabledIndex(this.currentIndex - 1, -1)

    if (previous === undefined) {
      return { step: null, done: true }
    }

    this.currentIndex = previous

    return { step: this.getCurrentStep(), done: false }
  }

  jumpTo(index: number): TimelineStepState | null {
    const item = this.timeline[index]

    if (!item || !this.isEnabled(item)) {
      return null
    }

    this.currentIndex = index

    return this.getCurrentStep()
  }

  getQuestionOrdinal(): number {
    let qCount = 0

    for (let i = 0; i <= this.currentIndex; i += 1) {
      if (this.timeline[i]?.kind === "question") {
        qCount += 1
      }
    }

    return qCount
  }
}
