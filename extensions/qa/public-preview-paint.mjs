/** Read-only first-authored-question readiness for the original public previews. */
export const PAINT_SCHEMA = "tadazz.public-preview-first-question-paint.v1"

export const READINESS_MS = 15000

export const OPACITY_FLOOR = 0.01

const themes = Object.freeze({
  "great-guessoff": "tadazz-classic",
  story: "story-builder",
  "family-mixup": "family-mixup",
  "perfect-pair": "perfect-pair",
  "birthday-spotlight": "birthday-spotlight",
  "through-the-years": "through-the-years",
  "the-big-12": "the-big-12",
  classroom: "school-files",
  "number-quest": "number-quest",
  "time-travellers": "time-travellers",
  "around-the-world": "around-the-world",
})

// These exact cover revisions retain the classic native question/answers/timer.
// Their definitions clone the registered 1.0 revisions without changing rendererId.
const classicCoverRevisions = Object.freeze({
  "perfect-pair": "1.1.0",
  "birthday-spotlight": "1.1.0",
  "through-the-years": "1.1.0",
  "the-big-12": "1.1.0",
  "number-quest": "1.1.0",
})

// New native layouts are qualified only for these authored first questions.
const nativeQuestions = new Map([
  ["story", ["1.2.0", "hero", "Our story needs a hero. Who will it be?"]],
  ["number-quest", ["1.1.1", "number-quest-addition", "What is 48 + 27?"]],
  [
    "time-travellers",
    [
      "1.1.0",
      "movable-type",
      "Who developed a movable-type printing press in 15th-century Europe?",
    ],
  ],
  ["around-the-world", ["1.2.0", "continent", "On which continent is Kenya?"]],
])

const normalize = (value) => value.replace(/\s+/gu, " ").trim()

function requireCondition(value, message) {
  if (!value) {
    throw new Error(message)
  }
}

export function authoredPaintExpectation(id, card, theme) {
  requireCondition(Object.hasOwn(themes, id), "Unknown original public preview")
  requireCondition(theme?.id === themes[id], "Original public theme changed")
  // School1.1's reviewed composition supplies the same native Question/Answers/Clock.
  // Its previous1.0 revision remains the distinct classic contract.
  const originalFamily =
    id === "family-mixup" || (id === "classroom" && theme.version === "1.1.0")
  const revision = nativeQuestions.get(id)
  const matchesNative =
    revision !== undefined &&
    theme.version === revision[0] &&
    card?.key === revision[1] &&
    card.question === revision[2] &&
    card.answers?.length === 4 &&
    card.timeSeconds === 25
  requireCondition(
    matchesNative ||
      theme.version === "1.0.0" ||
      (["family-mixup", "classroom"].includes(id) &&
        theme.version === "1.1.0") ||
      (Object.hasOwn(classicCoverRevisions, id) &&
        theme.version === classicCoverRevisions[id]),
    "Public theme revision has no reviewed native paint contract",
  )
  requireCondition(
    ["quiz", "survey"].includes(card?.kind) &&
      card.questionType === "single" &&
      typeof card.key === "string" &&
      card.key.length > 0 &&
      typeof card.question === "string" &&
      normalize(card.question).length > 0 &&
      Array.isArray(card.answers) &&
      card.answers.length > 0 &&
      card.answers.length <= 64 &&
      typeof card.timeSeconds === "number" &&
      Number.isFinite(card.timeSeconds) &&
      card.timeSeconds >= 0,
    "First authored question has no reviewed native paint contract",
  )

  return {
    cardKey: card.key,
    question: normalize(card.question),
    answerCount: card.answers.length,
    timerRequiredInVoting: card.timeSeconds > 0,
    themeId: theme.id,
    themeVersion: theme.version,
    engine: originalFamily ? "tadazz-original-stage" : "tadazz-classic-stage",
    originalFamily: originalFamily ? theme.id : null,
    opacityFloor: OPACITY_FLOOR,
  }
}

/** This function is serialized by Playwright; all DOM helpers stay in its body. */
export function samplePublicPreviewPaint(root, expected) {
  const view = root.ownerDocument.defaultView

  if (!view) {
    throw new Error("Original document has no defaultView")
  }

  const normalizeText = (value) => value.replace(/\s+/gu, " ").trim()
  const inspect = (element) => {
    const bounds = element.getBoundingClientRect()
    const intersection = {
      width: Math.max(
        0,
        Math.min(bounds.right, view.innerWidth) - Math.max(bounds.left, 0),
      ),
      height: Math.max(
        0,
        Math.min(bounds.bottom, view.innerHeight) - Math.max(bounds.top, 0),
      ),
    }
    const ancestry = []
    let node = element
    let opacityProduct = 1
    let chainComplete = false
    let presented =
      element.isConnected &&
      bounds.width > 0 &&
      bounds.height > 0 &&
      intersection.width > 0 &&
      intersection.height > 0

    while (node) {
      if (ancestry.length >= 64) {
        throw new Error("Composed paint ancestry exceeded64")
      }

      const style = view.getComputedStyle(node)
      const opacity = Number(style.opacity)
      opacityProduct *= opacity
      const parentRoot = node.getRootNode()
      ancestry.push({
        tag: node.tagName,
        display: style.display,
        visibility: style.visibility,
        opacity,
        shadowHostBoundary:
          !node.parentElement && parentRoot instanceof view.ShadowRoot,
      })

      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        !Number.isFinite(opacity) ||
        opacity <= expected.opacityFloor
      ) {
        presented = false
      }

      chainComplete = node === element.ownerDocument.documentElement
      node =
        node.parentElement ??
        (parentRoot instanceof view.ShadowRoot ? parentRoot.host : null)
    }

    presented =
      presented &&
      chainComplete &&
      Number.isFinite(opacityProduct) &&
      opacityProduct > expected.opacityFloor

    return {
      connected: element.isConnected,
      bounds: {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
      },
      viewportIntersection: intersection,
      opacityProduct,
      ancestry,
      chainComplete,
      presented,
    }
  }
  const native = [...root.querySelectorAll('[data-testid="tadazz-stage"]')]
  const headingSelector =
    expected.themeId === "story-builder" && expected.themeVersion === "1.2.0"
      ? '.sb-book[data-story-screen="2"] [data-testid="tadazz-question-panel"] .sb-copy'
      : '[data-testid="tadazz-question-panel"] .q-text'
  const headings = [...root.querySelectorAll(headingSelector)]
  const cards = [...root.querySelectorAll("[data-v4-choice]")]
  const frames = [...root.querySelectorAll('[data-v4="countdown-floater"]')]
  const digits = [...root.querySelectorAll('[data-testid="tadazz-timer"]')]
  const wrapper = root.closest("[data-preview-engine]")
  const phase = root.getAttribute("data-preview-phase")
  const animations = root.getAnimations({ subtree: true })

  return {
    sampledAt: Date.now(),
    visibilityState: root.ownerDocument.visibilityState,
    ready: root.getAttribute("data-preview-ready"),
    phase,
    chapter: root.getAttribute("data-preview-chapter-index"),
    themeId: wrapper?.getAttribute("data-preview-theme") ?? null,
    engine: wrapper?.getAttribute("data-preview-engine") ?? null,
    root: inspect(root),
    nativeCount: native.length,
    nativeQuestionKey:
      native.length === 1 ? native[0].getAttribute("data-question-key") : null,
    nativeFamily:
      native.length === 1
        ? native[0].getAttribute("data-original-family")
        : null,
    nativeVersion:
      native.length === 1
        ? native[0].getAttribute("data-original-version")
        : null,
    nativeScene:
      native.length === 1 ? native[0].getAttribute("data-v4-scene") : null,
    heading: headings.map((element) => ({
      text: normalizeText(element.textContent ?? ""),
      ...inspect(element),
    })),
    choices: cards.map((element) => ({
      index: element.getAttribute("data-v4-choice"),
      ...inspect(element),
    })),
    timerFrames: frames.map(inspect),
    timerDigits: digits.map((element) => ({
      text: normalizeText(element.textContent ?? ""),
      ...inspect(element),
    })),
    timerDigitsOwnedByFrame:
      frames.length === 1 &&
      digits.length === 1 &&
      frames[0].contains(digits[0]),
    animationCount: animations.length,
    animations: animations.slice(0, 32).map((animation) => ({
      playState: animation.playState,
      currentTime:
        typeof animation.currentTime === "number"
          ? animation.currentTime
          : null,
    })),
  }
}

export function sameAuthoredCheckpoint(initial, current, expected) {
  const initialNativeMatches =
    (initial.nativeCount === 0 && initial.nativeQuestionKey === null) ||
    (initial.nativeCount === 1 &&
      initial.nativeQuestionKey === expected.cardKey)

  return (
    typeof initial.chapter === "string" &&
    /^\d+$/u.test(initial.chapter) &&
    initialNativeMatches &&
    current.chapter === initial.chapter &&
    current.nativeQuestionKey === expected.cardKey &&
    (current.phase === initial.phase ||
      (initial.phase === "question" && current.phase === "voting"))
  )
}

export function firstQuestionIsPresented(initial, current, expected) {
  const voting = current.phase === "voting"
  const timerRequired = voting && expected.timerRequiredInVoting

  return (
    current.ready === "true" &&
    current.visibilityState === "visible" &&
    current.themeId === expected.themeId &&
    current.engine === expected.engine &&
    current.nativeFamily === expected.originalFamily &&
    current.nativeVersion ===
      (expected.originalFamily ? expected.themeVersion : null) &&
    current.nativeCount === 1 &&
    current.root.presented &&
    sameAuthoredCheckpoint(initial, current, expected) &&
    (current.phase === "question" || voting) &&
    current.heading.length === 1 &&
    current.heading[0].text === expected.question &&
    current.heading[0].presented &&
    (!voting ||
      (current.choices.length === expected.answerCount &&
        current.choices.every(
          (choice, index) => choice.index === String(index) && choice.presented,
        ))) &&
    (!timerRequired ||
      (current.timerFrames.length === 1 &&
        current.timerDigits.length === 1 &&
        current.timerDigitsOwnedByFrame &&
        current.timerFrames[0].presented &&
        current.timerDigits[0].presented &&
        current.timerDigits[0].text.length > 0))
  )
}

export async function beginFirstQuestionPaint(
  stage,
  { firstQuestion, theme, id },
) {
  const expected = authoredPaintExpectation(id, firstQuestion, theme)
  const startedAt = Date.now()
  const initial = await stage.evaluate(samplePublicPreviewPaint, expected)

  return {
    schema: PAINT_SCHEMA,
    id,
    status: "OBSERVING",
    expected,
    readinessMs: READINESS_MS,
    startedAt,
    deadlineAt: startedAt + READINESS_MS,
    initial,
    final: null,
    sampleCount: 0,
    nativeClockMutated: false,
    animationSeekOrFinish: false,
    actualRasterPaintClaim: false,
    votingPaint: "NOT_RUN",
  }
}

export function remainingFirstQuestionBudget(
  observation,
  assertionMaxMs = READINESS_MS,
) {
  requireCondition(
    Number.isFinite(assertionMaxMs) &&
      assertionMaxMs > 0 &&
      assertionMaxMs <= READINESS_MS,
    "Original assertion timeout is outside the shared readiness bound",
  )
  const remaining = observation.deadlineAt - Date.now()
  requireCondition(
    remaining > 0,
    "Original15s first-question readiness budget exhausted",
  )

  return Math.min(assertionMaxMs, remaining)
}

export async function requireFirstQuestionPaint(stage, observation, expect) {
  try {
    await expect
      .poll(
        async () => {
          requireCondition(
            observation.sampleCount < 160,
            "Native paint sample bound exceeded",
          )
          observation.final = await stage.evaluate(
            samplePublicPreviewPaint,
            observation.expected,
          )
          observation.sampleCount += 1

          return (
            observation.final.sampledAt <= observation.deadlineAt &&
            firstQuestionIsPresented(
              observation.initial,
              observation.final,
              observation.expected,
            )
          )
        },
        {
          timeout: remainingFirstQuestionBudget(observation),
          intervals: [50, 100, 200],
        },
      )
      .toBe(true)
    observation.status = "COMPOSED_FOREGROUND_READY"

    if (observation.final.phase === "voting") {
      observation.votingPaint = "COMPOSED_FOREGROUND_READY"
    }
  } catch (error) {
    observation.status = "COMPOSED_FOREGROUND_NOT_READY"
    observation.error = String(error).slice(0, 4096)
    throw new Error(
      "First authored question did not become painted within its original15s budget",
    )
  } finally {
    observation.finishedAt = Date.now()
    observation.elapsedMs = observation.finishedAt - observation.startedAt
  }
}
