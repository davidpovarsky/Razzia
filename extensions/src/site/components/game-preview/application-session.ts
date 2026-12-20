import { isStaffClosingPrelude } from "../../../core/staff-scene-motion"
import { isManualBirthdayTribute } from "../../../core/birthday-scene"
import {
  resolveSequenceAppearance,
  compositionSelectionKey,
} from "../../../core/show-themes/sequence"
import { findBuiltinMediaCatalogItem } from "../../../core/media-library-catalog"
// oxlint-disable typescript/no-unnecessary-condition -- Disposal and generation change across awaits and callbacks; keep cancellation guards.
import { createDemoClock } from "../../../presentation/show-library-preview/demo-clock"
import { assertApplicationPreviewPlan } from "../../../core/show-library/application-preview-resolve"
import {
  applicationAppearanceSchema,
  type ApplicationPreviewFrame,
} from "../../../core/show-library/application-preview-schema"
import { resolveApplicationTemplate } from "../../../core/show-library/application-library"
import { applicationCardThemeScope } from "../../../core/show-library/application-composition-pin"
import {
  freeze,
  assertBoundedJson,
} from "../../../core/show-library/primitives"
import { tadaShowV1Schema } from "../../../core/show-authoring-schema"
import { resolveShowTheme } from "../../../core/show-themes/resolve"
import {
  SHOW_THEME_AUDIO_EVENTS,
  type ShowThemeSelection,
} from "../../../core/show-themes/selection"
import {
  createShowThemeRegistry,
  showThemeRegistry,
} from "../../../core/show-themes/registry"
import { previewRuntimeUrl } from "../../../core/show-library/application-package-preview"
import type { PreviewPlan } from "../../../core/show-library/preview-schemas"
import { compileFullShowPreviewTimeline } from "../../../core/show-library/full-show-preview-timeline"
import type {
  GamePreviewSession,
  PreviewPreferences,
  PreviewSource,
} from "./contracts"
import { isSeekableMediaTime } from "./timeline-input"
import { demoPlaybackDuration, foregroundPlaybackPolicy } from "./demo-playback"
import { retryPreviewValidation } from "./preview-validation"
import {
  isAuthoredTadazzOutro,
  PLATFORM_CURTAIN_DURATION_MS,
  PLATFORM_CLOSING_DURATION_MS,
  PLATFORM_OPENING_DURATION_MS,
  PLATFORM_PREVIEW_LOBBY_MS,
} from "../../../core/platform-opening"
import type {
  ApplicationPreviewMount,
  loadApplicationPreviewRuntime,
} from "./application-runtime"

/** One existing demo clock + one existing native renderer. No gameplay authority. */
export function createApplicationPreviewSession(options: {
  source: PreviewSource
  show: ApplicationPreviewFrame["show"]
  plan: Readonly<PreviewPlan>
  /** Readonly rehearsal supplies a presenter for manual milestones. */
  fullPlayback?: boolean
  /** Full show entry uses the platform ident, not an extra authored chapter. */
  platformOpening?: boolean
  scopeIds?: Record<string, string>
  preferences: Readonly<PreviewPreferences>
  runtime: Awaited<ReturnType<typeof loadApplicationPreviewRuntime>>
  revalidate: (signal: AbortSignal) => Promise<void>
  authorizeMedia: (
    urls: string[],
    signal: AbortSignal,
  ) => Promise<Array<{ url: string; sha256: string; bytes: number }>>
  getPackageContext?: () => ApplicationPreviewFrame["packageContext"]
  authorizeTheme?: (
    selection: Pick<ShowThemeSelection, "id" | "version">,
    signal: AbortSignal,
  ) => Promise<void>
  sequenceAppearances?: Record<
    string,
    NonNullable<ApplicationPreviewFrame["appearance"]>
  >
}): GamePreviewSession {
  assertApplicationPreviewPlan(options.show, options.plan)
  const clock = createDemoClock()
  const chapters = compileFullShowPreviewTimeline(options.show).map(
    (chapter) => ({
      ...chapter,
      seek: "chapter-only" as const,
    }),
  )
  const finalCard = options.show.cards.at(-1)
  const platformClosingIndex =
    chapters.length > 0 && !isAuthoredTadazzOutro(finalCard)
      ? chapters.length
      : -1

  const outgoingCard = options.show.cards[chapters.at(-1)?.cardIndex ?? -1]
  const theme = options.show.defaults?.showTheme
  const closingPrelude =
    (theme?.id === "birthday-spotlight" &&
      isManualBirthdayTribute(outgoingCard)) ||
    isStaffClosingPrelude(theme, outgoingCard)
  const closingDurationMs = closingPrelude
    ? PLATFORM_CLOSING_DURATION_MS
    : PLATFORM_CURTAIN_DURATION_MS

  if (platformClosingIndex >= 0) {
    chapters.push({
      id: "tadazz:platformClosing",
      authoredKey: "tadazz:platformClosing",
      cardIndex: options.show.cards.length - 1,
      title: "tadazz.com",
      phase: "platformClosing",
      seek: "chapter-only",
      duration: { kind: "known", milliseconds: closingDurationMs },
    })
  }

  const listeners = new Set<() => void>()
  const abort = new AbortController()
  let watchedMedia: HTMLMediaElement | null = null,
    mediaEvents = new AbortController()
  let native: ApplicationPreviewMount | null = null,
    chapterIndex = 0,
    generation = 0,
    ended = false,
    disposed = false
  let { show } = options,
    appearance: ApplicationPreviewFrame["appearance"] = undefined,
    appearanceRevision = 0
  let stagePhase: "lobby" | undefined = undefined
  let prelude: "opening" | "lobby" | undefined
  let openingPending = options.platformOpening === true
  const atPlatformClosing = () => chapterIndex === platformClosingIndex
  let mediaRevealed = false
  const manualRevealAvailable = () => {
    if (prelude || stagePhase || atPlatformClosing()) {
      return false
    }

    const card = show.cards[chapters[chapterIndex].cardIndex]

    return (
      (card.kind === "quiz" || card.kind === "survey") &&
      card.media?.type === "image" &&
      card.reveal?.trigger === "manual" &&
      (card.reveal.audience === "all" || role === "manager")
    )
  }
  let role: ApplicationPreviewFrame["role"] = "spectator",
    soundEnabled = false
  let audioAudition: ApplicationPreviewFrame["audioAudition"] = undefined,
    auditionSequence = 0
  let appearanceAssets: Awaited<ReturnType<typeof options.authorizeMedia>> = []
  let lastPackageValidation = Date.now()
  const revalidate = async (signal: AbortSignal) => {
    const validate = async (nextSignal: AbortSignal) => {
      await options.revalidate(nextSignal)

      if (
        appearanceAssets.length &&
        JSON.stringify(
          await options.authorizeMedia(
            appearanceAssets.map((asset) => asset.url),
            nextSignal,
          ),
        ) !== JSON.stringify(appearanceAssets)
      ) {
        throw new Error("Preview assets changed")
      }
    }

    // Public responses already have their own bounded retry. All private
    // validations remain fresh, including access and immutable asset checks.
    if (options.source.kind === "account-owned") {
      await retryPreviewValidation(validate, signal)
    } else {
      await validate(signal)
    }

    lastPackageValidation = Date.now()
  }
  const preserveRehearsal =
    options.fullPlayback && options.source.kind === "account-owned"
  let playRequested = false
  let timer: ReturnType<typeof setTimeout> | undefined = undefined
  const emit = () => {
    if (!disposed) {
      for (const listener of listeners) {
        listener()
      }
    }
  }
  const clear = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
    }

    timer = undefined
  }
  const frameAppearance = () => {
    if (!options.sequenceAppearances) {
      return appearance
    }

    const pin = resolveSequenceAppearance(
      show.defaults,
      show.cards,
      stagePhase ? -1 : (chapters[chapterIndex]?.cardIndex ?? -1),
    ).composition

    return pin
      ? options.sequenceAppearances[compositionSelectionKey(pin)]
      : undefined
  }
  // Explicit foreground clips own their playback position. Never let a wall
  // clock or an unrelated theme video seek them past buffered content.
  const foregroundPolicy = () =>
    prelude || stagePhase || atPlatformClosing()
      ? null
      : foregroundPlaybackPolicy(
          show.cards[chapters[chapterIndex].cardIndex],
          options.source,
          options.fullPlayback,
        )
  const activeMedia = () =>
    prelude || atPlatformClosing()
      ? null
      : (native?.mediaElement(Boolean(foregroundPolicy())) ?? null)
  const playbackDuration = () => {
    if (prelude === "opening") {
      return PLATFORM_OPENING_DURATION_MS
    }

    if (prelude === "lobby") {
      return PLATFORM_PREVIEW_LOBBY_MS
    }

    const policy = foregroundPolicy()

    if (policy) {
      return policy.durationMs
    }

    return demoPlaybackDuration(options.source, chapters[chapterIndex], {
      hasMedia: Boolean(activeMedia()),
      fullPlayback: options.fullPlayback,
    })
  }
  let lastMediaProgressAt = performance.now()
  let lastMediaPosition = 0
  const resetMediaProgress = () => {
    lastMediaProgressAt = performance.now()
    lastMediaPosition = 0
  }
  const syncForegroundClock = (media: HTMLMediaElement | null) => {
    const position =
      media && Number.isFinite(media.currentTime)
        ? Math.max(0, media.currentTime)
        : lastMediaPosition

    if (Math.abs(position - lastMediaPosition) > 0.001) {
      lastMediaProgressAt = performance.now()
      lastMediaPosition = position
    }

    const wasPaused = clock.snapshot().paused
    clock.seek(Math.min(86_400_000, position * 1000))

    if (!wasPaused) {
      clock.play()
    }
  }
  const frame = (): ApplicationPreviewFrame => {
    const packageContext = options.getPackageContext?.()

    return {
      show,
      scopeIds: options.scopeIds ?? {},
      chapterIndex: atPlatformClosing() ? chapterIndex - 1 : chapterIndex,
      ...(atPlatformClosing()
        ? { platformClosing: "active" as const }
        : platformClosingIndex >= 0 &&
            chapterIndex === platformClosingIndex - 1 &&
            finalCard?.kind === "animation" &&
            finalCard.preset === "grand-finale"
          ? { platformClosing: "upcoming" as const }
          : {}),
      clock: clock.snapshot(),
      role,
      soundEnabled,
      audioContext:
        options.source.kind === "published-demo"
          ? "gallery-preview"
          : "gameplay",
      mediaRevealed,
      ...(stagePhase ? { stagePhase } : {}),
      ...(options.source.kind === "account-owned"
        ? { lobbyPreview: { count: 0 } }
        : {}),
      ...(prelude === "opening" ? { platformOpening: "active" as const } : {}),
      ...(audioAudition ? { audioAudition } : {}),
      ...options.preferences,
      appearanceRevision,
      ...(frameAppearance() ? { appearance: frameAppearance() } : {}),
      ...(packageContext !== undefined ? { packageContext } : {}),
    }
  }
  const render = async (presentQuestion = false) => {
    const nextFrame = frame()

    if (presentQuestion) {
      // Entrance motion can run while the one reading clock waits for the
      // renderer's visible-question acknowledgement.
      nextFrame.clock = { ...nextFrame.clock, paused: false }
    }

    await native?.update(nextFrame)
    const media = activeMedia()

    if (media === watchedMedia || disposed) {
      return
    }

    mediaEvents.abort()
    mediaEvents = new AbortController()
    watchedMedia = media

    if (media) {
      for (const event of [
        "loadedmetadata",
        "durationchange",
        "progress",
        "seeked",
        "timeupdate",
      ]) {
        media.addEventListener(event, emit, { signal: mediaEvents.signal })
      }
    }
  }
  const beginChapter = (carryMs = 0) => {
    prelude = undefined
    stagePhase = undefined
    mediaRevealed = false
    audioAudition = undefined
    clock.replay()
    resetMediaProgress()
    const chapter = chapters[chapterIndex]

    const duration = demoPlaybackDuration(options.source, chapter, {
      hasMedia: false,
      fullPlayback: options.fullPlayback,
    })

    if (chapter.phase === "voting" && duration !== null) {
      clock.startVoting(duration / 1000)
    }

    // A previous scene's late tick cannot consume a new question's reading
    // interval. Carry remains authoritative for voting and all other phases.
    if (
      !atPlatformClosing() &&
      carryMs > 0 &&
      chapter.phase !== "question" &&
      !foregroundPolicy()?.followsMedia
    ) {
      clock.seek(carryMs)
    }
  }
  const beginOpeningPrelude = () => {
    beginChapter()
    openingPending = false
    prelude = "opening"
  }
  const stop = (preserveIntent = false) => {
    if (!preserveIntent) {
      playRequested = false
    }

    clear()

    if (foregroundPolicy()?.followsMedia && !clock.snapshot().paused) {
      syncForegroundClock(activeMedia())
    }

    clock.pause()
  }
  const playAfterQuestionPresentation = async (
    ticket: number,
    signal: AbortSignal = abort.signal,
  ) => {
    if (
      !prelude &&
      !stagePhase &&
      chapters[chapterIndex].phase === "question" &&
      clock.snapshot().paused
    ) {
      await render(true)
    }

    if (
      disposed ||
      ticket !== generation ||
      signal.aborted ||
      document.hidden
    ) {
      return false
    }

    lastMediaProgressAt = performance.now()
    clock.play()

    return true
  }
  const tick = async () => {
    if (disposed || clock.snapshot().paused) {
      return
    }

    const ticket = generation

    if (
      options.getPackageContext &&
      Date.now() - lastPackageValidation > 240_000
    ) {
      await revalidate(abort.signal)

      if (disposed || ticket !== generation || clock.snapshot().paused) {
        return
      }
    }

    const chapter = chapters[chapterIndex]
    const policy = foregroundPolicy()
    const media = activeMedia()

    if (policy?.followsMedia) {
      syncForegroundClock(media)

      if (media?.ended && !policy.advanceOnEnd) {
        // Hold the actual last frame. Repeated play() on an ended cinematic
        // video would otherwise restart it while the presenter is waiting.
        stop()
        await render()

        if (!disposed && ticket === generation) {
          emit()
        }

        return
      }

      // An unavailable/blocked clip is an explicit playback failure, not a
      // successful advance. Bound lack of progress, never total clip length.
      if (
        !media?.ended &&
        (media?.error || performance.now() - lastMediaProgressAt >= 30_000)
      ) {
        throw new Error("Preview foreground media unavailable")
      }
    }

    const { elapsedMs } = clock.snapshot()
    const mediaEnded = policy
      ? policy.advanceOnEnd && media?.ended && !media.loop
      : chapter.duration.kind === "unknown" && media?.ended && !media.loop
    const elapsedDuration = playbackDuration()

    if (prelude && elapsedDuration !== null && elapsedMs >= elapsedDuration) {
      if (prelude === "opening") {
        prelude = "lobby"
        stagePhase = "lobby"
        clock.replay()
      } else {
        beginChapter()
      }

      if (!(await playAfterQuestionPresentation(ticket))) {
        return
      }
    } else if (
      !prelude &&
      !stagePhase &&
      (mediaEnded || (elapsedDuration !== null && elapsedMs >= elapsedDuration))
    ) {
      if (chapterIndex + 1 === chapters.length) {
        ended = true
        stop()
      } else {
        let nextPhase: "voting" | "results" | null = null

        if (!options.fullPlayback) {
          if (chapter.phase === "question") {
            nextPhase = "voting"
          } else if (chapter.phase === "voting") {
            nextPhase = "results"
          }
        }

        const phaseIndex =
          nextPhase === null
            ? -1
            : chapters.findIndex(
                (candidate) =>
                  candidate.cardIndex === chapter.cardIndex &&
                  candidate.phase === nextPhase,
              )
        chapterIndex = phaseIndex >= 0 ? phaseIndex : chapterIndex + 1
        const carryMs =
          elapsedDuration !== null
            ? Math.max(0, elapsedMs - elapsedDuration)
            : 0
        beginChapter(carryMs)

        if (!(await playAfterQuestionPresentation(ticket))) {
          return
        }
      }
    }

    await render()

    if (disposed || ticket !== generation) {
      return
    }

    emit()

    scheduleTick()
  }
  const fail = () => {
    const observers = [...listeners]
    stop()
    dispose()
    for (const listener of observers) {
      listener()
    }
  }
  const failCurrent = (ticket: number) => {
    if (!disposed && ticket === generation) {
      fail()
    }
  }
  const scheduleTick = () => {
    clear()

    if (disposed || clock.snapshot().paused) {
      return
    }

    const duration = playbackDuration()
    const remaining =
      (!stagePhase || prelude) && duration !== null
        ? Math.max(0, duration - clock.snapshot().elapsedMs)
        : 100
    timer = setTimeout(
      () => {
        timer = undefined
        const ticket = generation
        void tick().catch(() => failCurrent(ticket))
      },
      Math.min(100, remaining),
    )
  }
  const visibility = () => {
    if (disposed) {
      return
    }

    if (document.hidden) {
      generation += 1

      const ticket = generation
      stop(Boolean(preserveRehearsal))
      void render()
        .then(() => {
          if (!disposed && ticket === generation) {
            emit()
          }
        })
        .catch(() => {
          if (!disposed && ticket === generation) {
            fail()
          }
        })
    } else if (
      preserveRehearsal &&
      playRequested &&
      !ended &&
      clock.snapshot().paused
    ) {
      // Keep the same session, chapter, elapsed time and media position.
      // A deliberate Pause/seek/close clears the intent and never restarts.
      const resumed = startPlayback()
      const ticket = generation
      void Promise.resolve(resumed).catch(() => failCurrent(ticket))
    }
  }
  const measured = () => {
    const element = activeMedia()

    if (
      !element ||
      !Number.isFinite(element.duration) ||
      element.duration <= 0
    ) {
      return undefined
    }

    return {
      timeSeconds: element.currentTime,
      durationSeconds: element.duration,
      seekable: Array.from(
        { length: element.seekable.length },
        (_, n) => [element.seekable.start(n), element.seekable.end(n)] as const,
      ),
    }
  }
  function dispose() {
    if (disposed) {
      return
    }

    disposed = true
    generation += 1
    abort.abort()
    mediaEvents.abort()
    watchedMedia = null
    stop()
    listeners.clear()
    document.removeEventListener("visibilitychange", visibility)
    native?.dispose()
    native = null
    options.runtime.dispose()
  }
  const startPlayback: GamePreviewSession["play"] = async (signal) => {
    // A superseded UI continuation must not invalidate the current request.
    signal?.throwIfAborted()

    if (disposed) {
      throw new Error("Preview disposed")
    }

    playRequested = true
    generation += 1
    // An earlier tick must not run in parallel while Play revalidates.
    stop(true)

    const ticket = generation,
      combined = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal
    await revalidate(combined)
    combined.throwIfAborted()

    if (disposed || ticket !== generation) {
      return
    }

    audioAudition = undefined

    if (openingPending) {
      beginOpeningPrelude()
    } else if (stagePhase && !prelude && !options.getPackageContext) {
      beginChapter()
    }

    if (!(await playAfterQuestionPresentation(ticket, combined))) {
      return
    }

    await render()

    if (disposed || ticket !== generation || combined.aborted) {
      return
    }

    emit()
    scheduleTick()
  }

  beginChapter()

  return {
    source: options.source,
    plan: options.plan,
    coverage: "full-show",
    sampleData: true,
    chapters,
    async mount(element, settings) {
      if (disposed || native || !settings.muted) {
        throw new Error("Preview unavailable")
      }

      native = options.runtime.mount(element, () => {
        const ticket = generation
        queueMicrotask(() => failCurrent(ticket))
      })
      document.addEventListener("visibilitychange", visibility)
      await render()

      if (disposed) {
        throw new Error("Preview unavailable")
      }
    },
    async capturePoster(signal) {
      signal.throwIfAborted()

      if (disposed || !native?.capturePoster || !clock.snapshot().paused) {
        throw new Error("Poster capture requires a ready paused preview")
      }

      const ticket = generation
      const combined = AbortSignal.any([signal, abort.signal])
      const result = await native.capturePoster(combined)
      combined.throwIfAborted()

      if (disposed || generation !== ticket) {
        throw new DOMException("Preview frame changed", "AbortError")
      }

      return result
    },
    snapshot: () => {
      if (disposed) {
        throw new Error("Preview disposed")
      }

      return {
        chapterId: chapters[chapterIndex].id,
        clock: clock.snapshot(),
        ended,
        ...(stagePhase ? { screenPhase: stagePhase } : {}),
        ...(manualRevealAvailable()
          ? { manualImageReveal: mediaRevealed }
          : {}),
        ...(measured() ? { media: measured() } : {}),
      }
    },
    subscribe(listener) {
      if (disposed) {
        throw new Error("Preview disposed")
      }

      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    play: startPlayback,
    async pause() {
      generation += 1
      audioAudition = undefined
      stop()
      await render()
      emit()
    },
    async replay(signal) {
      // A superseded UI continuation must not invalidate the current request.
      signal?.throwIfAborted()

      if (disposed) {
        throw new Error("Preview disposed")
      }

      generation += 1

      const ticket = generation,
        combined = signal
          ? AbortSignal.any([signal, abort.signal])
          : abort.signal
      stop()
      playRequested = true
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      ended = false

      if (stagePhase === "lobby" && !prelude && options.getPackageContext) {
        clock.replay()
      } else {
        chapterIndex = 0

        if (options.platformOpening) {
          beginOpeningPrelude()
        } else {
          beginChapter()
        }
      }

      if (!(await playAfterQuestionPresentation(ticket, combined))) {
        return
      }

      await render()

      if (disposed || ticket !== generation || combined.aborted) {
        return
      }

      emit()
      scheduleTick()
    },
    async seekChapter(id, signal) {
      signal.throwIfAborted()
      const index = chapters.findIndex((chapter) => chapter.id === id)

      if (index < 0 || disposed) {
        throw new Error("Preview chapter unavailable")
      }

      generation += 1

      const ticket = generation
      stop()
      const combined = AbortSignal.any([signal, abort.signal])
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      const playClosingPrelude =
        closingPrelude &&
        index === platformClosingIndex &&
        chapterIndex === index - 1
      chapterIndex = index
      openingPending = false
      ended = atPlatformClosing() && !playClosingPrelude
      beginChapter()

      if (ended) {
        clock.seek(closingDurationMs)
      } else if (playClosingPrelude) {
        clock.play()
      }

      await render()

      if (!disposed && ticket === generation && !signal.aborted) {
        emit()
        if (playClosingPrelude) {
          scheduleTick()
        }
      }
    },
    async seekMedia(seconds, signal) {
      generation += 1

      const ticket = generation,
        combined = AbortSignal.any([signal, abort.signal])
      stop()
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      const element = activeMedia()

      if (!element || !isSeekableMediaTime(measured(), seconds)) {
        throw new Error("Media seek unavailable")
      }

      stop()
      clock.seek(seconds * 1000)
      await render()
      combined.throwIfAborted()

      if (Math.abs(element.currentTime - seconds) > 0.05 || element.seeking) {
        await new Promise<void>((resolve, reject) => {
          const controller = new AbortController()
          const cleanup = () => {
            clearTimeout(timeout)
            controller.abort()
          }
          const timeout = setTimeout(() => {
            cleanup()
            reject(new Error("Media seek unavailable"))
          }, 5000)
          element.addEventListener(
            "seeked",
            () => {
              cleanup()

              if (Math.abs(element.currentTime - seconds) <= 0.1) {
                resolve()
              } else {
                reject(new Error("Media seek unavailable"))
              }
            },
            { signal: controller.signal, once: true },
          )
          combined.addEventListener(
            "abort",
            () => {
              cleanup()
              reject(
                new Error("Media seek cancelled", {
                  cause: combined.reason as unknown,
                }),
              )
            },
            { signal: controller.signal, once: true },
          )
          element.currentTime = seconds
        })
      }

      emit()
    },
    async setAppearance(value, signal) {
      if (disposed || options.source.kind !== "account-owned") {
        throw new Error("Preview disposed")
      }

      assertBoundedJson(value)
      const next = applicationAppearanceSchema.parse(value)
      const { selection } = next.document
      generation += 1
      const ticket = generation
      stop()
      const combinedSignal = AbortSignal.any([signal, abort.signal])
      await options.authorizeTheme?.(selection, combinedSignal)

      if (disposed || signal.aborted || ticket !== generation) {
        return
      }

      const packageContext = options.getPackageContext?.()
      const registry = createShowThemeRegistry(packageContext?.definitions)
      const theme = resolveShowTheme({
        selection,
        role: "spectator",
        editableElements: next.document.editableElements,
        registry,
      })

      if (
        ![
          "tadazz-classic-stage",
          "tadazz-original-stage",
          "razzia-native-stage",
          "tadazz-sandbox-stage",
        ].includes(theme.definition.rendererId) ||
        theme.diagnostics.length ||
        (theme.definition.kind === "sandboxed-react" &&
          (!theme.definition.runtime ||
            !previewRuntimeUrl(packageContext, theme.definition)))
      ) {
        throw new Error("Unsupported preview theme")
      }

      const requested = new Set<string>(),
        builtins = new Set(
          showThemeRegistry
            .list()
            .flatMap((definition) =>
              definition.assets.map((asset) => asset.url),
            ),
        )
      const check = (assetValue: unknown, key = "") => {
        if (
          typeof assetValue === "string" &&
          /url$/iu.test(key) &&
          assetValue
        ) {
          if (assetValue.startsWith("/media/")) {
            requested.add(assetValue)
          } else if (
            !builtins.has(assetValue) &&
            !findBuiltinMediaCatalogItem(assetValue)
          ) {
            throw new Error("Unbound preview asset")
          }
        }

        if (Array.isArray(assetValue)) {
          assetValue.forEach((item) => {
            check(item)
          })
        } else if (assetValue && typeof assetValue === "object") {
          Object.entries(assetValue).forEach(([name, item]) => {
            check(item, name)
          })
        }
      }
      check(next)
      for (const template of next.registry.templates) {
        if (template.roles.includes("spectator")) {
          resolveApplicationTemplate(next, "spectator", template.phase)
        }
      }
      await retryPreviewValidation(options.revalidate, combinedSignal)
      const assets = requested.size
        ? await options.authorizeMedia(
            [...requested].sort(),
            AbortSignal.any([signal, abort.signal]),
          )
        : []

      if (disposed || signal.aborted || ticket !== generation) {
        return
      }

      show = freeze(
        tadaShowV1Schema.parse({
          ...options.show,
          defaults: { ...options.show.defaults, showTheme: selection },
          cards: options.show.cards.map((card) => {
            const scope = applicationCardThemeScope(
              next,
              options.scopeIds?.[card.key] ?? card.key,
              card.themeOverrides,
            )

            return scope ? { ...card, themeOverrides: scope } : card
          }),
        }),
      )
      audioAudition = undefined
      appearanceAssets = assets
      appearance = freeze(next)
      appearanceRevision += 1
      await render()
      emit()
    },
    async setRole(next, signal) {
      if (
        disposed ||
        options.source.kind !== "account-owned" ||
        !["manager", "player", "spectator"].includes(next)
      ) {
        throw new Error("Preview role unavailable")
      }

      if (next === role) {
        return
      }

      generation += 1

      const ticket = generation
      stop()
      const combined = AbortSignal.any([signal, abort.signal])
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      audioAudition = undefined
      role = next
      mediaRevealed = false
      appearanceRevision += 1
      await render()
      emit()
    },
    async previewLobby(signal) {
      if (disposed) {
        throw new Error("Preview unavailable")
      }

      generation += 1
      const ticket = generation
      const combined = AbortSignal.any([signal, abort.signal])
      stop()
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      openingPending = false
      prelude = undefined
      stagePhase = "lobby"

      if (options.getPackageContext) {
        clock.replay()
      }

      audioAudition = undefined
      mediaRevealed = false
      appearanceRevision += 1
      await render()
      emit()
    },
    async setMediaRevealed(next, signal) {
      if (disposed || typeof next !== "boolean" || !manualRevealAvailable()) {
        throw new Error("Preview reveal unavailable")
      }

      generation += 1
      const ticket = generation
      const combined = AbortSignal.any([signal, abort.signal])
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      mediaRevealed = next
      await render()

      if (!disposed && ticket === generation && !combined.aborted) {
        emit()
        scheduleTick()
      }
    },
    async setSoundEnabled(next, signal) {
      if (disposed || typeof next !== "boolean") {
        throw new Error("Preview sound unavailable")
      }

      const combined = AbortSignal.any([signal, abort.signal])
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed) {
        return
      }

      soundEnabled = next
      await render()
      emit()
    },
    async auditionAudioEvent(event, signal) {
      if (
        disposed ||
        (event !== null && !SHOW_THEME_AUDIO_EVENTS.includes(event))
      ) {
        throw new Error("Preview audio event unavailable")
      }

      generation += 1

      const ticket = generation,
        combined = AbortSignal.any([signal, abort.signal])
      stop()
      await revalidate(combined)
      combined.throwIfAborted()

      if (disposed || ticket !== generation) {
        return
      }

      soundEnabled = event !== null
      audioAudition =
        event === null
          ? undefined
          : { event, sequence: (auditionSequence += 1), startedAt: Date.now() }
      await render()
      emit()
    },
    dispose,
  }
}
