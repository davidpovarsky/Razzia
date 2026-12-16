import type { Page, Locator } from "@playwright/test"

// Serialized unchanged into the actual page. Read-only DOM/native-WAAPI
// observation: no seek, finish, rate, clock, event, answer or result mutation.
export function inspectSchoolSurface(
  target?: Element | { questionKey: string } | { frameWaitMs: number },
  request?: SchoolObservationRequest,
) {
  function paint(element: Element | null) {
    if (!element?.isConnected) {
      return {
        presented: false,
        opacity: 0,
        width: 0,
        height: 0,
        reason: "missing-or-disconnected",
      }
    }

    const doc = element.ownerDocument
    const view = doc.defaultView
    const box = element.getBoundingClientRect()
    const geometry = { width: box.width, height: box.height }

    if (
      !view ||
      doc.visibilityState !== "visible" ||
      ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
      box.width <= 0 ||
      box.height <= 0 ||
      box.right <= 0 ||
      box.bottom <= 0 ||
      box.left >= view.innerWidth ||
      box.top >= view.innerHeight
    ) {
      return {
        presented: false,
        opacity: 0,
        ...geometry,
        reason: "no-visible-bounds",
      }
    }

    let opacity = 1
    let node: Element | null = element

    for (let depth = 0; node && depth < 64; depth += 1) {
      const style = view.getComputedStyle(node)
      const ownOpacity = Number(style.opacity)
      opacity *= ownOpacity

      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        !Number.isFinite(ownOpacity) ||
        !Number.isFinite(opacity) ||
        ownOpacity <= 0.01 ||
        opacity <= 0.01
      ) {
        return {
          presented: false,
          opacity,
          ...geometry,
          reason: "ancestor-not-painted",
        }
      }

      if (node === doc.documentElement) {
        return {
          presented: true,
          opacity,
          ...geometry,
          reason: "composed-to-document",
        }
      }

      const root: Node = node.getRootNode()
      node =
        node.parentElement ??
        (root.nodeType === 11 && "host" in root
          ? (root as ShadowRoot).host
          : null)
    }

    return {
      presented: false,
      opacity,
      ...geometry,
      reason: "incomplete-composed-chain",
    }
  }

  function readFrame() {
    const show = document.querySelector('[data-testid="tadazz-show"]')
    const stage = show?.querySelector('[data-testid="tadazz-stage"]') ?? null
    const heading =
      stage?.querySelector('[data-testid="tadazz-question-panel"] .q-text') ??
      null
    const school =
      stage?.querySelector(".bms-quiz")?.closest(".sf-original.bms-stage") ??
      null
    const cards = Array.from(
      stage?.querySelectorAll('[data-v4="answer-cards"] [data-v4-choice]') ??
        [],
    ).map((card) => {
      const layer = card.querySelector("[data-full-card-result-fill]")
      const fill = layer?.querySelector(".result-track-fill") ?? null
      const label = card.querySelector(".tz-result-number")
      const badge = card.querySelector(".answer-result-badge")
      const view = card.ownerDocument.defaultView
      const transform =
        fill && view ? view.getComputedStyle(fill).transform : null
      let scaleX: number | null = null

      if (transform && view) {
        scaleX = new view.DOMMatrixReadOnly(transform).a
      }

      return {
        index: card.getAttribute("data-index"),
        text: card.querySelector(".answer-title")?.textContent.trim() ?? null,
        classes: Array.from(card.classList),
        percentage: label?.textContent.trim() ?? null,
        target: label?.getAttribute("data-target-percentage") ?? null,
        scaleX,
        badge: {
          text: badge?.textContent.trim() ?? null,
          hidden: badge?.getAttribute("aria-hidden") ?? null,
          paint: paint(badge),
        },
        paint: {
          card: paint(card),
          layer: paint(layer),
          fill: paint(fill),
          label: paint(label),
        },
      }
    })
    const timerFrames = Array.from(
      stage?.querySelectorAll('[data-v4="countdown-floater"]') ?? [],
    )
    const timerDigits = Array.from(
      stage?.querySelectorAll(".countdown-value") ?? [],
    )
    const clocks = (show?.getAnimations({ subtree: true }) ?? [])
      .filter((animation) => animation.id === "tadazz-result-clock")
      .map((animation) => ({
        playState: animation.playState,
        currentTime:
          typeof animation.currentTime === "number"
            ? animation.currentTime
            : null,
      }))
    const screens = Array.from(
      show?.querySelectorAll(
        '[data-testid="tadazz-intro-screen"].is-visible, [data-testid="tadazz-finale-screen"].is-visible, [data-testid="tadazz-leaderboard-screen"], [data-testid="tadazz-screen-interlude"]',
      ) ?? [],
    ).map((screen) => ({
      id: screen.getAttribute("data-testid"),
      opening: {
        count: screen.querySelectorAll(".bms-opening").length,
        folderCount: screen.querySelectorAll(".bms-folder-stamp").length,
        headingCount: screen.querySelectorAll(".bms-opening h1").length,
        subtitleCount: screen.querySelectorAll(".bms-opening-sub").length,
        ariaLabel:
          screen.querySelector(".bms-opening")?.getAttribute("aria-label") ??
          null,
        folder:
          screen.querySelector(".bms-folder-stamp")?.textContent.trim() ?? null,
        heading:
          screen.querySelector(".bms-opening h1")?.textContent.trim() ?? null,
        subtitle:
          screen.querySelector(".bms-opening-sub")?.textContent.trim() ?? null,
        subtitlePaint: paint(screen.querySelector(".bms-opening-sub")),
      },
      text: screen.textContent.trim(),
      paint: paint(screen),
      headingPaint: paint(screen.querySelector("h1, h2")),
      folderPaint: paint(screen.querySelector(".bms-folder-stamp")),
      winnerPaint: paint(
        screen.querySelector('[data-testid="tadazz-winner-name"]'),
      ),
      scorePaint: paint(
        screen.querySelector('[data-testid="school-files-winner-score"]'),
      ),
    }))

    return {
      observedAt: Date.now(),
      documentVisibility: document.visibilityState,
      theme: show?.getAttribute("data-show-theme") ?? null,
      version: show?.getAttribute("data-show-theme-version") ?? null,
      role: show?.getAttribute("data-role") ?? null,
      mode: show?.getAttribute("data-show-scene") ?? null,
      paused: show?.getAttribute("data-game-paused") ?? null,
      scene: stage?.getAttribute("data-v4-scene") ?? null,
      nativeQuestionKey: stage?.getAttribute("data-question-key") ?? null,
      schoolLayout: school?.getAttribute("data-original-layout") ?? null,
      schoolPaused: school?.getAttribute("data-paused") ?? null,
      question: heading?.textContent.trim() ?? null,
      stagePaint: paint(stage),
      headingPaint: paint(heading),
      cards,
      clocks,
      screens,
      timer: {
        frames: timerFrames.length,
        digits: timerDigits.length,
        contained:
          timerFrames.length === 1 &&
          timerDigits.length === 1 &&
          timerFrames[0].contains(timerDigits[0]),
        text: timerDigits[0]?.textContent.trim() ?? null,
        format: timerFrames[0]?.getAttribute("data-clock-format") ?? null,
        framePaint: paint(timerFrames[0] ?? null),
        digitsPaint: paint(timerDigits[0] ?? null),
      },
    }
  }

  if (target && "frameWaitMs" in target) {
    const { frameWaitMs } = target

    return new Promise<ReturnType<typeof readFrame>>((resolve, reject) => {
      const timeout = new Error(
        "The real School result observation exceeded its bounded evidence window",
      )

      if (
        !Number.isFinite(frameWaitMs) ||
        frameWaitMs <= 0 ||
        frameWaitMs > 20_000
      ) {
        reject(timeout)

        return
      }

      const expiresAt = performance.now() + frameWaitMs
      let scheduled: number | undefined = undefined
      const deadline = setTimeout(() => {
        if (scheduled !== undefined) {
          cancelAnimationFrame(scheduled)
        }

        reject(timeout)
      }, frameWaitMs)

      try {
        // Let the renderer's already queued callback paint the labels before
        // pairing them with the browser's native clock from the same frame.
        scheduled = requestAnimationFrame(() => {
          clearTimeout(deadline)

          try {
            if (performance.now() >= expiresAt) {
              throw timeout
            }

            const observed = readFrame()

            if (performance.now() >= expiresAt) {
              throw timeout
            }

            resolve(observed)
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)))
          }
        })
      } catch (error) {
        clearTimeout(deadline)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  const frame = readFrame()

  if (!target) {
    return frame
  }

  if ("questionKey" in target) {
    // Keep the exact painted frame. A second trip to the browser can
    // already see the next phase on slower WebKit displays.
    return frame.nativeQuestionKey === target.questionKey &&
      frame.scene === "question" &&
      frame.cards.length === 0 &&
      frame.headingPaint.presented
      ? frame
      : false
  }

  const startButton = target

  if (!request) {
    throw new Error("A finite School phase needs an explicit request")
  }

  if (
    startButton.tagName !== "BUTTON" ||
    !startButton.isConnected ||
    !paint(startButton).presented
  ) {
    throw new Error(
      "School observer requires the actual painted original button",
    )
  }

  const owner = window as SchoolObservationWindow

  if (owner.__schoolFinitePhaseObservation) {
    throw new Error("A School finite-phase observation is already owned")
  }

  if (
    request.kind === "intro" &&
    frame.screens.some((screen) => screen.id === "tadazz-intro-screen")
  ) {
    throw new Error(
      "School intro was already active before the genuine Start click",
    )
  }

  if (
    request.kind === "partial-reveal" &&
    (frame.nativeQuestionKey !== request.expectedKey ||
      frame.scene !== "countdown" ||
      !Number.isInteger(request.targetIndex) ||
      request.targetIndex < 0 ||
      request.targetIndex >= 4 ||
      !Number.isInteger(request.maximum) ||
      request.maximum <= 0 ||
      request.maximum > 100)
  ) {
    throw new Error(
      "School reveal observation was not armed on the original voting card",
    )
  }

  const record: SchoolObservationRecord = {
    kind: request.kind,
    armedAt: Date.now(),
    trustedClickAt: null,
    startedMonotonic: null,
    completedAt: null,
    disposedAt: null,
    samples: 0,
    first: null,
    completed: null,
    last: frame,
    error: null,
  }
  let scheduled: number | undefined = undefined
  let deadline: ReturnType<typeof setTimeout> | undefined = undefined
  function dispose() {
    if (scheduled !== undefined) {
      cancelAnimationFrame(scheduled)
    }

    if (deadline !== undefined) {
      clearTimeout(deadline)
    }

    startButton.removeEventListener("click", onClick, true)
    record.disposedAt ??= Date.now()
  }
  function fail(message: string) {
    record.error = message
    dispose()
  }
  function sample() {
    try {
      if (record.disposedAt !== null || record.completed) {
        return
      }

      if (
        record.startedMonotonic === null ||
        performance.now() - record.startedMonotonic >= 20_000 ||
        record.samples >= 1250
      ) {
        fail(
          "Original School finite-phase observation exceeded 20000ms/1250 frames",
        )

        return
      }
      // Before the native results commit, only inspect its original phase/key.
      // No animation, game, answer, clock, pointer or result state is changed.

      if (request?.kind === "partial-reveal") {
        const native = document.querySelector(
          '[data-testid="tadazz-show"] [data-testid="tadazz-stage"]',
        )

        if (native?.getAttribute("data-question-key") !== request.expectedKey) {
          fail(
            "School authored card changed before its partial-reveal observation",
          )

          return
        }

        if (native.getAttribute("data-v4-scene") !== "survey-results") {
          record.samples += 1
          scheduled = requestAnimationFrame(sample)

          return
        }
      }

      const candidate = readFrame()
      record.samples += 1
      record.last = candidate
      const originalScope =
        candidate.theme === "school-files" &&
        candidate.version === "1.1.0" &&
        candidate.role === "manager" &&
        candidate.documentVisibility === "visible"

      if (request?.kind === "intro") {
        const intros = candidate.screens.filter(
          (screen) => screen.id === "tadazz-intro-screen",
        )
        const [intro] = intros

        if (
          originalScope &&
          intros.length === 1 &&
          intro.opening.count === 1 &&
          intro.opening.folderCount === 1 &&
          intro.opening.headingCount === 1 &&
          intro.opening.subtitleCount === 1 &&
          intro.opening.folder === "Class Files" &&
          intro.opening.ariaLabel === "Class Files" &&
          /^THE MOST\s*QUIZZICAL\s*QUIZ\s*EVER!$/u.test(
            intro.opening.heading ?? "",
          ) &&
          intro.opening.subtitle === "Choose your answer. Share the moment." &&
          intro.paint.presented &&
          intro.headingPaint.presented &&
          intro.folderPaint.presented &&
          intro.opening.subtitlePaint.presented
        ) {
          record.first = candidate
          record.completed = candidate
          record.completedAt = Date.now()
          dispose()

          return
        }
      } else if (request?.kind === "partial-reveal") {
        const clock =
          candidate.clocks.length === 1 ? candidate.clocks[0] : undefined
        const clockTime = clock?.currentTime ?? null
        const value = candidate.cards[request.targetIndex]?.percentage ?? ""
        const integer = /^\d+%$/u.test(value)
          ? Number(value.slice(0, -1))
          : null

        if (clockTime !== null && clockTime >= 3000) {
          fail(
            "Two visibly changing partial School frames were not observed before the real 3000ms embargo ended",
          )

          return
        }

        const presented =
          originalScope &&
          candidate.mode === "results" &&
          candidate.nativeQuestionKey === request.expectedKey &&
          candidate.headingPaint.presented &&
          candidate.cards.length === 4 &&
          candidate.cards.every(
            (card) =>
              card.paint.card.presented &&
              card.paint.layer.presented &&
              card.paint.label.presented,
          ) &&
          clock?.playState === "running" &&
          clockTime !== null &&
          clockTime >= 400 &&
          integer !== null &&
          integer > 0 &&
          integer < request.maximum

        if (presented && !record.first) {
          record.first = candidate
        } else if (presented && record.first) {
          const previousClock = record.first.clocks[0].currentTime
          const previousInteger = Number(
            record.first.cards[request.targetIndex].percentage?.replace(
              "%",
              "",
            ),
          )

          if (
            previousClock !== null &&
            clockTime > previousClock &&
            Number.isFinite(previousInteger) &&
            integer > previousInteger
          ) {
            record.completed = candidate
            record.completedAt = Date.now()
            dispose()

            return
          }
        }
      }

      scheduled = requestAnimationFrame(sample)
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }
  function onClick(event: Event) {
    if (!event.isTrusted) {
      fail("School finite-phase observation refuses an untrusted UI event")

      return
    }

    if (record.trustedClickAt !== null) {
      fail(
        "School finite-phase observation received a duplicate Start/End action",
      )

      return
    }

    record.trustedClickAt = Date.now()
    record.startedMonotonic = performance.now()
    deadline = setTimeout(
      () => fail("Original School finite-phase observation exceeded 20000ms"),
      20_000,
    )
    scheduled = requestAnimationFrame(sample)
  }
  owner.__schoolFinitePhaseObservation = { record, dispose }
  startButton.addEventListener("click", onClick, {
    capture: true,
    passive: true,
  })

  return frame
}

export type SchoolFrame = Exclude<
  Awaited<ReturnType<typeof inspectSchoolSurface>>,
  false
>

export async function schoolFrame(page: Page) {
  const frame = await page.evaluate(inspectSchoolSurface, undefined)

  if (!frame) {
    throw new Error("School frame unavailable")
  }

  return frame
}

export async function schoolQuestionFrame(page: Page, questionKey: string) {
  const handle = await page.waitForFunction(
    inspectSchoolSurface,
    { questionKey },
    { polling: "raf", timeout: 20_000 },
  )

  try {
    const frame = await handle.jsonValue()

    if (!frame) {
      throw new Error("No painted School question before voting")
    }

    return frame
  } finally {
    await handle.dispose()
  }
}

// Observe painted frames during the existing result interval. Fifty-millisecond
// read-only polls neither seek nor control the page's native animations.
export async function observeReveal(
  page: Page,
  expectedKey: string,
  completeAtMs: 3000 | 5000,
) {
  const samples: SchoolFrame[] = []
  const start = Date.now()

  async function sampleUntilFinal(): Promise<void> {
    const frame = await page.evaluate(inspectSchoolSurface, {
      frameWaitMs: 20_000 - (Date.now() - start),
    })

    if (!frame) {
      throw new Error("School result frame unavailable")
    }

    samples.push(frame)
    const clock = frame.clocks.at(0)

    if (samples.length >= 400 || Date.now() - start > 20_000) {
      throw new Error(
        "The real School result observation exceeded its bounded evidence window",
      )
    }

    if (frame.nativeQuestionKey !== expectedKey || frame.mode !== "results") {
      throw new Error(
        "The current authored School result changed during observation",
      )
    }

    if (
      frame.clocks.length === 1 &&
      clock?.currentTime !== null &&
      clock?.currentTime !== undefined &&
      clock.currentTime >= completeAtMs &&
      frame.cards.length === 4 &&
      frame.cards.every((card) => card.percentage === `${card.target}%`)
    ) {
      return
    }

    await page.waitForTimeout(50)
    await sampleUntilFinal()
  }

  await sampleUntilFinal()

  return samples
}

export type SchoolObservationRequest =
  | { kind: "intro" }
  | {
      kind: "partial-reveal"
      expectedKey: string
      targetIndex: number
      maximum: number
    }

export interface SchoolObservationRecord {
  kind: SchoolObservationRequest["kind"]
  armedAt: number
  trustedClickAt: number | null
  startedMonotonic: number | null
  completedAt: number | null
  disposedAt: number | null
  samples: number
  first: SchoolFrame | null
  completed: SchoolFrame | null
  last: SchoolFrame | null
  error: string | null
}

type SchoolObservationWindow = Window & {
  __schoolFinitePhaseObservation?: {
    record: SchoolObservationRecord
    dispose: () => void
  }
}

/** Arm against the actual original UI button; only its trusted click starts observation. */
export async function armSchoolObservation(
  page: Page,
  button: Locator,
  request: SchoolObservationRequest,
) {
  await button.evaluate(inspectSchoolSurface, request)

  return {
    async result() {
      const state = await page.evaluate(() => {
        const record = (window as SchoolObservationWindow)
          .__schoolFinitePhaseObservation?.record

        if (!record) {
          throw new Error("Missing armed School phase observation")
        }

        return {
          state: record,
          remaining:
            record.startedMonotonic === null
              ? 0
              : 20_000 - (performance.now() - record.startedMonotonic),
        }
      })

      if (state.state.error) {
        throw new Error(state.state.error)
      }

      if (!state.state.completed) {
        if (state.remaining <= 0) {
          throw new Error("Original School phase observation exhausted 20000ms")
        }

        await page.waitForFunction(
          () => {
            const record = (window as SchoolObservationWindow)
              .__schoolFinitePhaseObservation?.record

            if (!record) {
              throw new Error("Missing armed School phase observation")
            }

            if (record.error) {
              throw new Error(record.error)
            }

            return Boolean(record.completed)
          },
          undefined,
          { timeout: Math.min(20_000, state.remaining) },
        )
      }

      return page.evaluate(() => {
        const record = (window as SchoolObservationWindow)
          .__schoolFinitePhaseObservation?.record

        if (!record?.completed || !record.first || record.error) {
          throw new Error("School phase observation did not complete")
        }

        return record
      })
    },
    async dispose() {
      return page.evaluate(() => {
        const owner = window as SchoolObservationWindow
        const observer = owner.__schoolFinitePhaseObservation

        if (!observer) {
          throw new Error("School phase observation missing at cleanup")
        }

        observer.dispose()
        const state = observer.record
        delete owner.__schoolFinitePhaseObservation

        return state
      })
    },
  }
}
