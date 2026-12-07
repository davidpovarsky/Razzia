import type { BrowserContext, TestInfo } from "@playwright/test"

type FocusKind =
  | "raf"
  | "focus"
  | "blur"
  | "visibility"
  | "pointerdown"
  | "pointerup"
  | "click"

interface FocusSample {
  kind: FocusKind
  utcMs: number
  monotonicMs: number
  hasFocus: boolean
  visibility: "visible" | "hidden" | "unknown"
  scene: string
  paused: boolean | null
  rafDeltaMs: number | null
  trusted: boolean | null
}

interface FocusSnapshot {
  schema: "tadazz-full-show-focus-raf-v1"
  complete: boolean
  reason:
    | "target_phase_not_seen"
    | "pause_input_not_seen"
    | "record_limit"
    | "phase_observation_limit"
    | "paused_frame_not_seen"
    | "observed"
  phaseSeen: boolean
  trustedPauseClickSeen: boolean
  pausedFrameSeen: boolean
  droppedPreSamples: number
  recordLimit: number
  samples: FocusSample[]
}

interface FocusCollectionEntry {
  pageIndex: number
  status: "read" | "evaluation_failed" | "collection_timeout"
  snapshot: FocusSnapshot | null
}

interface FocusWindow extends Window {
  __tqlFullShowFocusSnapshot?: () => FocusSnapshot
}

// Installed only in the fixture-owned manager context, before the test body.
// This observer reads no input values, URLs, identities, styles or geometry.
// RAF sampling can affect scheduling; this is a diagnostic, not a latency gate.
export const installFullShowFocusObserver = (context: BrowserContext) =>
  context.addInitScript(() => {
    if (window !== window.top) {
      return
    }

    const preSamples: FocusSample[] = []
    const samples: FocusSample[] = []
    const recordLimit = 2048
    const preLimit = 128
    const phaseLimitMs = 15_000
    const sceneNames = new Set([
      "intro",
      "lobby",
      "question",
      "voting",
      "vote-locked",
      "scene",
      "responses",
      "results",
      "summary",
      "leaderboard",
      "finale",
    ])
    let stage: Element | null = null
    let previousRaf: number | null = null
    let sawVoting = false
    let phaseSeen = false
    let phaseStartedAt = 0
    let trustedPauseClickSeen = false
    let pausedFrameSeen = false
    let droppedPreSamples = 0
    let stopped = false
    let stopReason: FocusSnapshot["reason"] = "target_phase_not_seen"

    const normalizedVisibility = (value: unknown): FocusSample["visibility"] =>
      value === "visible" || value === "hidden" ? value : "unknown"

    const read = (
      kind: FocusKind,
      rafDeltaMs: number | null = null,
      trusted: boolean | null = null,
    ) => {
      if (stopped) {
        return
      }

      if (!stage?.isConnected) {
        stage = document.querySelector(
          '[data-testid="tadazz-show"][data-role="manager"]',
        )
      }

      if (!stage) {
        return
      }

      const rawScene = stage.getAttribute("data-show-scene") ?? ""
      const rawPaused = stage.getAttribute("data-game-paused")
      const visibility = normalizedVisibility(document.visibilityState)
      let paused: boolean | null = null

      if (rawPaused === "true") {
        paused = true
      } else if (rawPaused === "false") {
        paused = false
      }

      const sample: FocusSample = {
        kind,
        utcMs: Date.now(),
        monotonicMs: performance.now(),
        hasFocus: document.hasFocus(),
        visibility,
        scene: sceneNames.has(rawScene) ? rawScene : "other",
        paused,
        rafDeltaMs,
        trusted,
      }
      sawVoting ||= sample.scene === "voting" || sample.scene === "question"

      if (!phaseSeen && sawVoting && sample.scene === "scene") {
        phaseSeen = true
        phaseStartedAt = sample.monotonicMs
        samples.push(...preSamples)
        preSamples.length = 0
        stopReason = "pause_input_not_seen"
      }

      if (!phaseSeen) {
        preSamples.push(sample)

        if (preSamples.length > preLimit) {
          preSamples.shift()
          droppedPreSamples += 1
        }

        return
      }

      if (samples.length >= recordLimit) {
        stopped = true
        stopReason = "record_limit"

        return
      }

      samples.push(sample)

      if (sample.monotonicMs - phaseStartedAt > phaseLimitMs) {
        stopped = true
        stopReason = "phase_observation_limit"

        return
      }

      if (kind === "click" && trusted === true && sample.scene === "scene") {
        trustedPauseClickSeen = true
        stopReason = "paused_frame_not_seen"
      }

      if (
        kind === "raf" &&
        trustedPauseClickSeen &&
        sample.scene === "scene" &&
        sample.paused === true
      ) {
        pausedFrameSeen = true
        stopped = true
        stopReason = "observed"
      }
    }

    const onFocus = () => read("focus")
    const onBlur = () => read("blur")
    const onVisibility = () => read("visibility")
    const onPointer = (event: Event) => {
      const { target } = event

      if (
        target instanceof Element &&
        target.closest('[data-testid="host-pause-resume-btn"]') &&
        (event.type === "pointerdown" ||
          event.type === "pointerup" ||
          event.type === "click")
      ) {
        read(event.type, null, event.isTrusted)
      }
    }
    const stopListeners = () => {
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("blur", onBlur)
      document.removeEventListener("visibilitychange", onVisibility)
      for (const kind of ["pointerdown", "pointerup", "click"]) {
        window.removeEventListener(kind, onPointer, true)
      }
    }
    const tick = (timestamp: number) => {
      const delta = previousRaf === null ? null : timestamp - previousRaf
      previousRaf = timestamp
      read("raf", delta)

      if (stopped) {
        stopListeners()
      } else {
        requestAnimationFrame(tick)
      }
    }

    Object.defineProperty(window, "__tqlFullShowFocusSnapshot", {
      value: (): FocusSnapshot => ({
        schema: "tadazz-full-show-focus-raf-v1",
        complete: phaseSeen && trustedPauseClickSeen && pausedFrameSeen,
        reason: stopReason,
        phaseSeen,
        trustedPauseClickSeen,
        pausedFrameSeen,
        droppedPreSamples,
        recordLimit,
        samples: [...(phaseSeen ? samples : preSamples)],
      }),
      writable: false,
      configurable: false,
    })
    window.addEventListener("focus", onFocus, { passive: true })
    window.addEventListener("blur", onBlur, { passive: true })
    document.addEventListener("visibilitychange", onVisibility, {
      passive: true,
    })
    for (const kind of ["pointerdown", "pointerup", "click"]) {
      window.addEventListener(kind, onPointer, { capture: true, passive: true })
    }
    requestAnimationFrame(tick)
  })

// Read only after the original test body. This one-second diagnostic collection
// bound changes no case/action deadline; an unavailable observer stays incomplete.
export const collectFullShowFocusObserver = async (
  context: BrowserContext,
  testInfo: TestInfo,
) => {
  const pages: FocusCollectionEntry[] = []
  for (const [pageIndex, page] of context.pages().entries()) {
    let timer: ReturnType<typeof setTimeout> | undefined = undefined
    const evaluation = page
      .evaluate(() => {
        const observer = (window as FocusWindow).__tqlFullShowFocusSnapshot

        return observer?.() ?? null
      })
      .then(
        (snapshot) => ({ status: "read" as const, snapshot }),
        () => ({ status: "evaluation_failed" as const, snapshot: null }),
      )

    try {
      const result = await Promise.race([
        evaluation,
        new Promise<{ status: "collection_timeout"; snapshot: null }>(
          (resolve) => {
            timer = setTimeout(
              () => resolve({ status: "collection_timeout", snapshot: null }),
              1000,
            )
          },
        ),
      ])
      pages.push({ pageIndex, ...result })
    } finally {
      clearTimeout(timer)
    }
  }

  await testInfo.attach("full-show-focus-raf-observation", {
    body: JSON.stringify({
      schema: "tadazz-full-show-focus-raf-collection-v1",
      scope: "fixture-owned-manager-context",
      complete:
        pages.length === 1 &&
        pages[0].status === "read" &&
        pages[0].snapshot?.complete === true,
      outcomeIsProductAcceptance: false,
      caseBodyUnchanged: true,
      collectionAfterCaseBody: true,
      pages,
    }),
    contentType: "application/json",
  })
}
