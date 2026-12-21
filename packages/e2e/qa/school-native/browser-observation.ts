import type { Page } from "@playwright/test"

// Serialized unchanged into the actual page. Read-only DOM/native-WAAPI
// observation: no seek, finish, rate, clock, event, answer or result mutation.
export function inspectSchoolSurface() {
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

  const show = document.querySelector('[data-testid="tadazz-show"]')
  const stage = show?.querySelector('[data-testid="tadazz-stage"]') ?? null
  const heading =
    stage?.querySelector('[data-testid="tadazz-question-panel"] .q-text') ??
    null
  const school =
    stage?.querySelector(".bms-quiz")?.closest(".sf-original.bms-stage") ?? null
  const cards = Array.from(
    stage?.querySelectorAll('[data-v4="answer-cards"] [data-v4-choice]') ?? [],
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

export type SchoolFrame = ReturnType<typeof inspectSchoolSurface>

export const schoolFrame = (page: Page) => page.evaluate(inspectSchoolSurface)

// Observe real frames during the existing result interval. Fifty-millisecond
// read-only polls neither seek nor control the page's native animations.
export async function observeReveal(
  page: Page,
  expectedKey: string,
  completeAtMs: 3000 | 5000,
) {
  const samples: SchoolFrame[] = []
  const start = Date.now()

  async function sampleUntilFinal(): Promise<void> {
    const frame = await schoolFrame(page)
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
