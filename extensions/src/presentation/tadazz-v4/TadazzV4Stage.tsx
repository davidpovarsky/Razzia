import { StoryTurn, prepareStoryImage } from "./StoryTurn"
import storyArt from "../../core/show-themes/story-screens.json" with { type: "json" }
import { StoryBook, storyScreen } from "./StoryBook"
import { SchoolFilesPlaybackProvider } from "../school-files/SchoolFilesScene"
import {
  type CSSProperties,
  type ReactNode,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import {
  StageAmbientV4,
  StageBackdropV4,
  StageSceneV4,
  ZWipeV4,
} from "./components"
import {
  showThemeStyle,
  useOptionalShowTheme,
  ThemeVisualSlotProvider,
} from "../show-themes/context"
import { EditableThemeDecorations } from "../show-themes/EditableThemeDecorations"
import { themeSlotForStageScene } from "../show-themes/scene"
import { isOriginalThemeId } from "../../core/show-themes/original-theme-families"
import {
  OriginalThemeAtmosphere,
  OriginalThemeScene,
} from "../original-themes/OriginalThemeScene"
import {
  CANONICAL_STAGE_LAYOUT,
  NativeStageCapabilityProvider,
  NativeStageLayoutProvider,
  resolveNativeStageLayout,
  supportsNativeStagePortrait,
  type NativeStageCapability,
  type RegisterNativeStageCapability,
} from "./native-stage-layout"
import { CatalogueArt } from "./CatalogueStageArt"
import nativePortraitCss from "./native-portrait.css?inline"
import big12SceneCss from "../celebrations/big12-scene.css?inline"
import big12RedesignCss from "../celebrations/big12-redesign.css?inline"
import "./full-show.css"
import "../legacy-effects.css"
import { TadazzV4Motion } from "./motion"
import {
  pausedCountdownRemainingMsFor,
  scenePlaybackFor,
  resultElapsedMsToReconcile,
  readLiveResultElapsedMs,
  shouldSettleLockedResultTransition,
} from "./live-playback"
import { observeQuestionPresentation } from "../question-lead-in"
import "./source-layout.css"
import "./tadazz-v4.css"
import "./full-card-result.css"
import { isPerfectPairTheme } from "../../core/show-themes/perfect-pair-theme"
import "../perfect-pair-instructions/perfect-pair-scenes.css"
import celebrationStageCss from "./celebration-stage.css?inline"
import occasionGameplayCss from "../celebrations/occasion-gameplay.css?inline"
import throughYearsCss from "../celebrations/through-the-years.css?inline"
import aroundTheWorldCss from "../celebrations/around-the-world.css?inline"
import { isAroundTheWorldTheme } from "../../core/show-themes/around-the-world"
import "../celebrations/around-the-world-fonts.css"
import "../celebrations/through-the-years-fonts.css"
import "../perfect-pair-instructions/perfect-pair-fonts.css"
import { isThroughTheYearsTheme } from "../../core/show-themes/through-the-years"
import originalThemeCss from "../original-themes/original-themes.css?inline"
import familyMixupCss from "../family-mixup/family-mixup.css?inline"
import {
  continuesQuestionStage,
  normalizeData,
  TADAZZ_V4_ASSET_BASE,
  TADAZZ_V4_SHOW_SCENES,
  type TadazzV4Data,
  type TadazzV4Scene,
  type TadazzV4StageHandle,
  type TadazzV4StageProps,
} from "./types"
interface CurrentScene {
  scene: TadazzV4Scene
  data: TadazzV4Data
  revision: number
  contentRevision: number
}

/**
 * Pure React stage compositions + precise WAAPI choreography.
 * No embedded HTML, no demo toolbar, no upstream Razzia mutation.
 * The host owns game logic, data, scene scheduling and network transport.
 */
export const TadazzV4Stage = forwardRef<
  TadazzV4StageHandle,
  TadazzV4StageProps
>(function TadazzV4Stage(
  {
    initialScene,
    direction,
    themeSlot,
    initialData = {},
    assetBase = TADAZZ_V4_ASSET_BASE,
    motionScale = 1,
    showPercentages = true,
    reducedMotion = false,
    livePlayback,
    fitRevision = 0,
    className,
    underlay,
    overlay,
    customScreen,
    customScreenActive = Boolean(customScreen),
    onCue,
    onComplete,
    onQuestionPresented,
  },
  ref,
) {
  const theme = useOptionalShowTheme()
  const answerEntrance = theme?.answerEntrance
  const originalFamily =
    theme?.definition.rendererId === "tadazz-original-stage" &&
    isOriginalThemeId(theme.definition.id)
      ? theme.definition.id
      : undefined
  const paletteTheme =
    theme?.definition.kind === "declarative" &&
    theme.definition.rendererId === "tadazz-classic-stage"
      ? theme
      : null
  const viewportRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<TadazzV4Motion | null>(null)
  const pausedCountdownRemainingMsRef = useRef<number | undefined>(undefined)
  const livePlaybackRef = useRef(livePlayback)
  livePlaybackRef.current = livePlayback
  const [view, setView] = useState<CurrentScene | null>(
    initialScene
      ? {
          scene: initialScene,
          data: normalizeData(initialData),
          revision: 0,
          contentRevision: 0,
        }
      : null,
  )
  const scene = view?.scene ?? "interlude"
  const data = view?.data ?? initialData
  const visualSlot = themeSlot ?? themeSlotForStageScene(scene)
  const [nativeLayout, setNativeLayout] = useState(CANONICAL_STAGE_LAYOUT)
  const [contentCapabilities, setContentCapabilities] = useState(
    () => new Map<string, NativeStageCapability>(),
  )
  const registerNativeCapability = useCallback<RegisterNativeStageCapability>(
    (instanceId, capability) => {
      setContentCapabilities((current) => {
        const next = new Map(current)
        next.set(instanceId, capability)

        return next
      })

      return () => {
        setContentCapabilities((current) => {
          if (!current.has(instanceId)) {
            return current
          }

          const next = new Map(current)
          next.delete(instanceId)

          return next
        })
      }
    },
    [],
  )
  const nativeQuestion =
    [
      "question",
      "picture-answers",
      "voting-open",
      "countdown",
      "vote-locked",
      "chosen",
      "survey-results",
    ].includes(scene) &&
    !data.photoLayout &&
    !customScreenActive
  const story =
    theme?.definition.id === "story-builder" &&
    ["1.2.0", "1.3.0"].includes(theme.definition.version) &&
    !customScreenActive &&
    (!data.backgroundUrl ||
      theme.definition.assets.some(
        (asset) => asset.url === data.backgroundUrl,
      )) &&
    !data.backgroundFill &&
    !data.eventArtworkUrl &&
    !theme.requested.overrides.slots?.[visualSlot] &&
    !theme.scopeOverrides.slots?.[visualSlot] &&
    storyScreen(scene, data)
  const isBook = Boolean(story)
  const photoEdition = isBook && theme?.definition.version === "1.3.0"
  useEffect(() => {
    if (!isBook) {
      return
    }

    let stopped = false
    if (photoEdition) {
      const media = theme.definition.assets.filter(
        (a) => a.kind === "image" && a.url.includes("/story-20261219/"),
      )
      void media.reduce<Promise<void>>(
        (queue, asset) =>
          queue.then(() =>
            stopped ? undefined : prepareStoryImage(asset.url),
          ),
        Promise.resolve(),
      )
    }
    // Decode one image at a time to avoid competing with the active scene.
    const preload = (index: number) =>
      stopped ? undefined : prepareStoryImage(storyArt[index].url)
    void [1, 2, 4, 5, 6, 0, 9, 3, 7, 8].reduce<Promise<void>>(
      (queue, index) => queue.then(preload.bind(null, index)),
      Promise.resolve(),
    )

    return () => {
      stopped = true
    }
  }, [isBook, photoEdition, theme?.definition])
  // The shared join screen has an upright layout of its own in every theme.
  const themedLobby = [...contentCapabilities.values()].includes("themed-lobby")
  const nativePortraitSupported =
    themedLobby ||
    (!story &&
      supportsNativeStagePortrait(theme, visualSlot, {
        data,
        assetBaseUrl:
          typeof document === "undefined" ? undefined : document.baseURI,
      }) &&
      (nativeQuestion || contentCapabilities.size > 0))
  const viewRef = useRef(view)
  viewRef.current = view
  const [overridePercentages, setOverridePercentages] = useState<
    boolean | null
  >(null)
  const sequence = useRef(0)
  const resolutions = useRef(new Map<number, (completed: boolean) => void>())
  const callbackRef = useRef({
    onCue,
    onComplete,
    onQuestionPresented,
  })
  callbackRef.current = {
    onCue,
    onComplete,
    onQuestionPresented,
  }
  const motionScaleRef = useRef(motionScale)
  motionScaleRef.current = motionScale
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion
  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion)
  }, [reducedMotion])
  useLayoutEffect(() => {
    const element = stageRef.current
    const viewport = viewportRef.current

    if (!viewport || !element) {
      return
    }

    const fit = () => {
      // Fit in local CSS layout space. Bounding rectangles already include
      // an enclosing editor/preview transform and would apply its scale twice.
      const vw = Math.max(1, viewport.clientWidth)
      const vh = Math.max(1, viewport.clientHeight)
      const schoolPortrait =
        originalFamily === "school-files" &&
        !themedLobby &&
        viewport.clientWidth > 0 &&
        viewport.clientHeight >= viewport.clientWidth
      const layout = resolveNativeStageLayout(
        viewport.clientWidth,
        viewport.clientHeight,
        nativePortraitSupported &&
          !viewport.closest('[data-native-layout-host="fixed"]'),
      )
      const stageHeight = schoolPortrait ? (1920 * vh) / vw : layout.height
      element.style.setProperty("--native-stage-width", `${layout.width}px`)
      element.style.setProperty("--native-stage-height", `${stageHeight}px`)

      // The original School portrait composition follows its local surface.
      if (originalFamily === "school-files") {
        element.style.setProperty("--school-native-height", `${stageHeight}px`)
      } else {
        element.style.removeProperty("--school-native-height")
      }

      const scale = Math.min(vw / layout.width, vh / stageHeight)
      element.style.setProperty("--scale", String(scale > 0 ? scale : 0.0001))

      if (nativePortraitSupported) {
        setNativeLayout((current) =>
          current.portrait === layout.portrait &&
          current.width === layout.width &&
          current.height === stageHeight &&
          current.scale === scale
            ? current
            : { ...layout, height: stageHeight, scale },
        )
      } else {
        // Legacy scenes retain the existing imperative resize path; they do
        // not acquire React renders or restart child effects on every resize.
        setNativeLayout(CANONICAL_STAGE_LAYOUT)
      }
    }
    let frame = 0
    const scheduleFit = () => {
      if (frame !== 0) {
        return
      }

      frame = requestAnimationFrame(() => {
        frame = 0
        fit()
      })
    }
    fit()
    // Story Builder uses a fixed canvas. Fit it in the same resize delivery
    // so WebKit cannot paint the sidebar thumbnail scale in the full editor.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(story ? fit : scheduleFit)
    observer?.observe(viewport)
    window.addEventListener("resize", fit)

    return () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame)
      }

      observer?.disconnect()
      window.removeEventListener("resize", fit)
    }
  }, [fitRevision, originalFamily, nativePortraitSupported, story, themedLobby])
  const start = useCallback(
    (
      requestedScene: TadazzV4Scene,
      requestedData: TadazzV4Data,
    ): Promise<boolean> => {
      const revision = sequence.current + 1
      // Superseded play requests settle predictably, including pending React renders.
      sequence.current = revision
      for (const [key, resolve] of resolutions.current) {
        if (key !== revision) {
          resolve(false)
          resolutions.current.delete(key)
        }
      }
      engineRef.current?.stop()
      const remainingMs = pausedCountdownRemainingMsFor(
        livePlaybackRef.current,
        pausedCountdownRemainingMsRef.current,
      )
      const nextData =
        requestedScene === "countdown" && remainingMs !== undefined
          ? { ...requestedData, remainingSeconds: remainingMs / 1000 }
          : requestedData
      setView((previous) => ({
        scene: requestedScene,
        data: normalizeData(nextData),
        revision,
        contentRevision:
          previous &&
          continuesQuestionStage(previous, {
            scene: requestedScene,
            data: requestedData,
          })
            ? previous.contentRevision
            : revision,
      }))

      return new Promise<boolean>((resolve) => {
        resolutions.current.set(revision, resolve)
      })
    },
    [],
  )
  const clear = useCallback(() => {
    sequence.current += 1
    for (const [, resolve] of resolutions.current) {
      resolve(false)
    }
    resolutions.current.clear()
    engineRef.current?.stop()
    setView(null)
  }, [])

  // Overlay Z-wipe: plays the canonical z-wipe choreography ABOVE the current
  // scene so the host can swap the underlying content exactly at "wipe-covered".
  const wipeLayerRef = useRef<HTMLDivElement>(null)
  const wipeEngineRef = useRef<TadazzV4Motion | null>(null)
  const wipeCounter = useRef(0)
  const [wipeRev, setWipeRev] = useState(0)
  const wipeRequest = useRef<{
    rev: number
    onCovered?: () => void | Promise<void>
    resolve: (ok: boolean) => void
  } | null>(null)
  const previousLivePlayback = useRef<typeof livePlayback>(undefined)
  const liveResultElapsedMs = livePlayback?.resultElapsedMs
  const liveTransportKey = livePlayback?.transportKey
  const livePaused = livePlayback?.paused
  const liveCountdownRemainingMs = livePlayback?.countdownRemainingMs
  useLayoutEffect(() => {
    const previous = previousLivePlayback.current
    previousLivePlayback.current = livePlaybackRef.current

    if (livePaused === undefined) {
      return
    }

    // Reconcile only authority boundaries. Presence snapshots retain the running
    // choreography; delayed pause/reconnect restores the information embargo.
    const resultElapsedMs = resultElapsedMsToReconcile(
      previous,
      livePlaybackRef.current,
    )

    if (resultElapsedMs !== undefined) {
      const resultPlayback = livePlaybackRef.current
      const resultStartTime =
        resultPlayback?.readResultElapsedMs !== undefined &&
        !resultPlayback.paused
          ? performance.now() - resultElapsedMs
          : undefined
      engineRef.current?.syncResults(resultElapsedMs, resultStartTime)
    }

    const settleVoteLock = shouldSettleLockedResultTransition(
      viewRef.current?.scene,
      livePlaybackRef.current,
    )

    if (settleVoteLock) {
      engineRef.current?.finishAll()
    }

    if (livePaused) {
      if (!settleVoteLock) {
        engineRef.current?.pause(liveCountdownRemainingMs, resultElapsedMs)
      }

      wipeEngineRef.current?.pause()
    } else {
      engineRef.current?.resume()
      wipeEngineRef.current?.resume()
    }
  }, [
    livePaused,
    liveCountdownRemainingMs,
    liveResultElapsedMs,
    liveTransportKey,
  ])
  const wipe = useCallback(
    (onCovered?: () => void | Promise<void>): Promise<boolean> => {
      wipeEngineRef.current?.stop()
      wipeRequest.current?.resolve(false)
      const rev = wipeCounter.current + 1
      wipeCounter.current = rev

      return new Promise<boolean>((resolve) => {
        wipeRequest.current = {
          rev,
          onCovered,
          resolve,
        }
        setWipeRev(rev)
      })
    },
    [],
  )
  useLayoutEffect(() => {
    const layer = wipeLayerRef.current
    const req = wipeRequest.current

    if (!layer || !req || req.rev !== wipeRev) {
      return
    }

    let covered = false
    const fireCovered = () => {
      if (covered) {
        return
      }

      covered = true
      void Promise.resolve(req.onCovered?.()).catch(() => undefined)
    }
    const engine = new TadazzV4Motion(layer, {
      motionScale: motionScaleRef.current,
      reducedMotion:
        reducedMotionRef.current || livePlaybackRef.current?.paused === true,
      originalFamily,
      onCue: (cue) => {
        if (cue.name === "wipe-covered") {
          fireCovered()
        }

        callbackRef.current.onCue?.(cue)
      },
    })
    wipeEngineRef.current = engine
    let alive = true
    const playing = engine.play("z-wipe", {})

    if (livePlaybackRef.current?.paused) {
      engine.finishAll()
    }

    void playing.then((ok) => {
      if (!alive) {
        return
      }

      fireCovered()

      if (wipeRequest.current === req) {
        wipeRequest.current = null
      }

      req.resolve(ok)
      // Remove the blades: zero stuck blocking layers after the wipe.
      /* oxlint-disable max-nested-callbacks -- The stage callback structure follows the existing animation lifecycle and render tree. */
      setWipeRev((r) => (r === req.rev ? 0 : r))
      /* oxlint-enable max-nested-callbacks */
    })

    return () => {
      alive = false
      engine.dispose()

      if (wipeEngineRef.current === engine) {
        wipeEngineRef.current = null
      }
    }
  }, [wipeRev, originalFamily])
  const showPercentagesRef = useRef(showPercentages)
  showPercentagesRef.current = overridePercentages ?? showPercentages
  /* oxlint-disable require-await, typescript/require-await -- Retain promise-returning API and rejection semantics for synchronous implementations. */
  useImperativeHandle(
    ref,
    () => ({
      play: start,
      clear,
      wipe,
      patchData: (patch) => {
        const remainingMs = pausedCountdownRemainingMsFor(
          livePlaybackRef.current,
          pausedCountdownRemainingMsRef.current,
        )
        const nextPatch =
          remainingMs === undefined
            ? patch
            : { ...patch, remainingSeconds: remainingMs / 1000 }
        engineRef.current?.syncCountdown(nextPatch)
        setView((prev) =>
          prev
            ? {
                ...prev,
                data: normalizeData({
                  ...prev.data,
                  ...nextPatch,
                }),
              }
            : prev,
        )
      },
      replay: async () => {
        const { current } = viewRef

        return current
          ? start(current.scene, {
              ...current.data,
              questionAlreadyOnStage: false,
              cardsAlreadyOnStage: false,
            })
          : false
      },
      pause: (countdownRemainingMs) => {
        pausedCountdownRemainingMsRef.current = countdownRemainingMs
        engineRef.current?.pause(countdownRemainingMs)
        wipeEngineRef.current?.pause()
      },
      resume: () => {
        pausedCountdownRemainingMsRef.current = undefined
        engineRef.current?.resume()
        wipeEngineRef.current?.resume()
      },
      skipToEnd: () => {
        engineRef.current?.finishAll()
        wipeEngineRef.current?.finishAll()
      },
      stop: () => {
        engineRef.current?.stop()
        wipeEngineRef.current?.stop()
      },
      setPercentagesVisible: (value) => {
        setOverridePercentages(value)
        const { current } = viewRef

        if (current?.scene === "survey-results") {
          void start(current.scene, {
            ...current.data,
            showPercentages: value,
          })
        }
      },
    }),
    [start, clear, wipe],
  )
  /* oxlint-enable require-await, typescript/require-await */
  useLayoutEffect(() => {
    const el = stageRef.current

    if (!el || !view) {
      return
    }

    const cueHandler = (cue: { name: string; scene: TadazzV4Scene }) => {
      const taggedCue = {
        ...cue,
        questionKey: view.data.questionKey,
        questionNumber: view.data.number,
      }
      el.dispatchEvent(
        new CustomEvent("tadazz:cue", {
          detail: taggedCue,
          bubbles: false,
        }),
      )
      callbackRef.current.onCue?.(taggedCue)
    }
    const playback = scenePlaybackFor(view.scene, {
      reducedMotion: reducedMotionRef.current,
      livePlayback: livePlaybackRef.current,
      imperativeRemainingMs: pausedCountdownRemainingMsRef.current,
    })
    const engine = new TadazzV4Motion(el, {
      motionScale: motionScaleRef.current,
      reducedMotion:
        playback.reducedMotion ||
        (view.scene === "round-recap" &&
          ((view.data.page ?? 0) > 0 ||
            (view.data.recapPageDurationMs !== undefined &&
              view.data.recapPageDurationMs < 3000))),
      originalFamily,
      answerEntrance,
      onCue: cueHandler,
    })
    engineRef.current?.dispose()
    engineRef.current = engine
    let alive = true
    const resultPlayback =
      view.scene === "survey-results" ? livePlaybackRef.current : undefined
    const resultElapsedMs = readLiveResultElapsedMs(resultPlayback)
    const resultStartTime =
      resultPlayback?.readResultElapsedMs !== undefined &&
      !resultPlayback.paused &&
      resultElapsedMs !== undefined
        ? performance.now() - resultElapsedMs
        : undefined
    const ownsResultClock =
      resultPlayback?.readResultElapsedMs !== undefined ||
      resultPlayback?.resultElapsedMs !== undefined
    const playing = engine.play(
      view.scene,
      {
        ...view.data,
        ...(ownsResultClock ? { resultElapsedMs } : {}),
        showPercentages:
          view.data.showPercentages ?? showPercentagesRef.current,
      },
      resultStartTime,
    )

    // Decorative scenes may settle immediately. Countdown and result snapshots
    // retain the authoritative frozen time, without exposing future information.
    if (
      playback.settleScene ||
      shouldSettleLockedResultTransition(view.scene, livePlaybackRef.current)
    ) {
      engine.finishAll()
    } else if (playback.pauseAfterCommit) {
      engine.pause(playback.countdownRemainingMs, resultElapsedMs)
    }

    void playing.then((completed) => {
      if (!alive) {
        return
      }

      resolutions.current.get(view.revision)?.(completed)
      resolutions.current.delete(view.revision)

      if (completed) {
        el.dispatchEvent(
          new CustomEvent("tadazz:animation-complete", {
            detail: {
              scene: view.scene,
            },
          }),
        )
        callbackRef.current.onComplete?.(view.scene)
      }
    })

    return () => {
      alive = false
      resolutions.current.get(view.revision)?.(false)
      resolutions.current.delete(view.revision)
      engine.dispose()

      if (engineRef.current === engine) {
        engineRef.current = null
      }
    }
  }, [view?.revision, view?.scene, originalFamily, answerEntrance])
  useLayoutEffect(() => {
    const element = stageRef.current

    if (
      !element ||
      view?.scene !== "question" ||
      !view.data.questionKey ||
      !callbackRef.current.onQuestionPresented
    ) {
      return
    }

    const { questionKey } = view.data

    let disposed = false
    let disconnect: (() => void) | undefined = undefined
    const observe = () => {
      if (disposed) {
        return
      }

      disconnect = observeQuestionPresentation(element, () => {
        if (sequence.current === view.revision) {
          callbackRef.current.onQuestionPresented?.(questionKey)
        }
      })
    }

    if (story) {
      void prepareStoryImage(storyArt[story - 1].url).then(observe)
    } else {
      observe()
    }

    return () => {
      disposed = true
      disconnect?.()
    }
  }, [view?.revision, view?.scene])
  useEffect(
    () => () => {
      engineRef.current?.dispose()
      wipeEngineRef.current?.dispose()
      wipeRequest.current?.resolve(false)
      wipeRequest.current = null
      for (const resolve of resolutions.current.values()) {
        resolve(false)
      }
      resolutions.current.clear()
    },
    [],
  )
  const inheritance = theme?.slots[visualSlot].inheritance ?? "inherited"
  const isShow = view ? TADAZZ_V4_SHOW_SCENES.has(view.scene) : true
  const stageStyle: CSSProperties = {
    ...(paletteTheme ? showThemeStyle(paletteTheme) : {}),
    width: "var(--native-stage-width, 1920px)",
    height:
      originalFamily === "school-files"
        ? "var(--school-native-height, 1080px)"
        : "var(--native-stage-height, 1080px)",
  }
  let sceneContent: ReactNode = null

  if (view) {
    const sceneData = {
      ...data,
      ...(photoEdition && scene === "countdown" && livePlayback?.paused
        ? {
            scenePaused: true,
            remainingSeconds:
              livePlayback.countdownRemainingMs != null
                ? livePlayback.countdownRemainingMs / 1000
                : data.remainingSeconds,
          }
        : {}),
      ...(view.scene === "grand-opening" &&
      !data.eventArtworkUrl &&
      theme?.definition.id === "story-builder" &&
      theme.definition.version === "1.1.0"
        ? {
            eventArtworkUrl: theme.definition.assets.find(
              (a) => a.id === theme.definition.posterAssetId,
            )?.url,
          }
        : {}),
      showPercentages: data.showPercentages ?? showPercentagesRef.current,
    }

    if (story) {
      sceneContent = (
        <StoryBook
          photoEdition={photoEdition}
          scene={scene}
          screen={story}
          data={sceneData}
          motionOwned
        />
      )
    } else {
      sceneContent = originalFamily ? (
        <OriginalThemeScene
          family={originalFamily}
          scene={view.scene}
          data={sceneData}
          motionOwnsCountdownText
          motionOwnsResultVerdict={originalFamily === "school-files"}
        />
      ) : (
        <StageSceneV4
          scene={view.scene}
          data={sceneData}
          motionOwnsCountdownText
        />
      )
    }
  }

  if (originalFamily === "school-files") {
    sceneContent = (
      <SchoolFilesPlaybackProvider
        value={{ paused: Boolean(livePlayback?.paused), reducedMotion }}
      >
        {sceneContent}
      </SchoolFilesPlaybackProvider>
    )
  }

  function renderAtmosphere() {
    if (originalFamily) {
      return <OriginalThemeAtmosphere family={originalFamily} />
    }

    if (inheritance !== "independent") {
      return <StageAmbientV4 />
    }

    return null
  }

  return (
    <div
      ref={viewportRef}
      className={`tz-viewport tzv4-viewport${className ? ` ${className}` : ""}`}
      data-testid="tadazz-stage-viewport"
      data-native-responsive={nativePortraitSupported ? "portrait" : undefined}
    >
      <ThemeVisualSlotProvider value={visualSlot}>
        <div
          ref={stageRef}
          dir={direction}
          className={["tzv4-stage", isShow && "stage-show"]
            .filter(Boolean)
            .join(" ")}
          data-book-stage={story ? "true" : undefined}
          data-theme-palette={paletteTheme?.definition.id}
          data-through-the-years={
            isThroughTheYearsTheme(paletteTheme?.definition) ? "" : undefined
          }
          data-around-the-world={
            isAroundTheWorldTheme(paletteTheme?.definition) ? "" : undefined
          }
          data-perfect-pair-theme={
            isPerfectPairTheme(paletteTheme?.definition) ? "" : undefined
          }
          data-theme-inheritance={inheritance}
          data-theme-slot={visualSlot}
          data-original-family={originalFamily}
          data-original-theme={originalFamily}
          data-original-version={
            originalFamily ? theme?.definition.version : undefined
          }
          data-native-layout={nativeLayout.portrait ? "portrait" : undefined}
          data-v4-scene={view?.scene ?? "idle"}
          data-stage-mode={view?.scene ?? (customScreen ? "custom" : "idle")}
          data-question-key={data.questionKey ?? ""}
          data-reduced-motion={reducedMotion ? "true" : "false"}
          data-scene-paused={
            (livePlayback?.paused ?? data.scenePaused) ? "true" : "false"
          }
          style={stageStyle}
          data-testid="tadazz-stage"
        >
          {[
            "perfect-pair",
            "birthday-spotlight",
            "through-the-years",
            "the-big-12",
          ].includes(paletteTheme?.definition.id ?? "") && (
            <style data-celebration-stage-styles>{celebrationStageCss}</style>
          )}
          {(isPerfectPairTheme(paletteTheme?.definition) ||
            paletteTheme?.definition.id === "birthday-spotlight") && (
            <style data-occasion-gameplay-styles>{occasionGameplayCss}</style>
          )}
          <style data-big12-scene-styles>{big12SceneCss}</style>
          {paletteTheme?.definition.id === "the-big-12" && (
            <style data-big12-redesign-styles>{big12RedesignCss}</style>
          )}
          {nativePortraitSupported && (
            <style data-native-portrait-styles>{nativePortraitCss}</style>
          )}
          {isThroughTheYearsTheme(paletteTheme?.definition) && (
            <style data-through-years-styles>{throughYearsCss}</style>
          )}
          {isAroundTheWorldTheme(paletteTheme?.definition) && (
            <style data-around-the-world-styles>{aroundTheWorldCss}</style>
          )}
          {originalFamily ? (
            <style data-original-theme-styles>
              {originalThemeCss}
              {familyMixupCss}
            </style>
          ) : null}
          <StageBackdropV4
            scene={scene}
            data={data}
            assetBase={assetBase}
            reducedMotion={reducedMotion}
          />
          {inheritance !== "independent" && <div className="veil" />}
          {(paletteTheme?.definition.id === "number-quest" ||
            paletteTheme?.definition.id === "staff-party") &&
            !data.eventArtworkUrl && (
              <CatalogueArt
                theme={paletteTheme.definition.id}
                slot={visualSlot}
                scene={scene}
              />
            )}
          {underlay as ReactNode}
          {renderAtmosphere()}
          {view &&
            data.eventArtworkUrl &&
            ![
              "company-opening",
              "grand-opening",
              "grand-finale",
              "story-assembly",
              "story-live",
            ].includes(view.scene) && (
              <img
                className="stage-teaser"
                src={data.eventArtworkUrl}
                alt={data.photoAlt || ""}
              />
            )}
          <NativeStageCapabilityProvider value={registerNativeCapability}>
            <NativeStageLayoutProvider value={nativeLayout}>
              <div className="tzv4-scene-root" key={view?.contentRevision}>
                {sceneContent ??
                  (story && !view ? (
                    <StoryBook scene="interlude" screen={6} data={data} />
                  ) : null)}
              </div>
              {customScreen ? (
                <div className="tzv4-custom-root">
                  {customScreen as ReactNode}
                </div>
              ) : null}
            </NativeStageLayoutProvider>
          </NativeStageCapabilityProvider>
          <div
            className="tzv4-decorations-root"
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 7,
              pointerEvents: "none",
            }}
          >
            <EditableThemeDecorations slot={visualSlot} />
          </div>
          {story && view ? (
            <StoryTurn
              screen={story}
              scene={scene}
              number={data.number}
              reduced={reducedMotion}
              paused={Boolean(livePlayback?.paused ?? data.scenePaused)}
            />
          ) : null}
          {overlay as ReactNode}
          <div className="tzv4-fx-root" aria-hidden="true" />
          <div className="tzv4-screen-flash" aria-hidden="true" />
          {wipeRev > 0 && (
            <div
              ref={wipeLayerRef}
              className="tzv4-wipe-layer"
              aria-hidden="true"
              data-testid="tadazz-v4-wipe-layer"
            >
              <ZWipeV4 />
              <div className="tzv4-fx-root" />
              <div className="tzv4-screen-flash" />
            </div>
          )}
        </div>
      </ThemeVisualSlotProvider>
    </div>
  )
})
