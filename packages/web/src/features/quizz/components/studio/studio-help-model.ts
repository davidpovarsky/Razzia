import type { StudioHelpTopicId } from "./studio-help-content"
import type { StudioTab } from "./studio-editor-context"

export interface StudioHelpTarget {
  selector: string
  tab?: StudioTab
  panel?: "timeline" | "edit"
  inspectorTab?: "content" | "design"
}

/** Public semantic anchors: independent of labels, locale and DOM ordering. */
export const STUDIO_HELP_TARGETS: Record<StudioHelpTopicId, StudioHelpTarget> =
  {
    title: { selector: '[data-studio-help="title"]' },
    timeline: {
      selector: '[data-studio-help="timeline"]',
      tab: "questions",
      panel: "timeline",
    },
    add: {
      selector: '[data-studio-help="add"]',
      tab: "questions",
      panel: "timeline",
    },
    canvas: { selector: '[data-studio-help="canvas"]', tab: "questions" },
    question: {
      selector:
        '[data-studio-edit-target="title"], [data-studio-help="question"]',
      tab: "questions",
      panel: "edit",
    },
    answers: {
      selector: '[data-studio-edit-target="answers"]',
      tab: "questions",
      panel: "edit",
    },
    timer: {
      selector: '[data-studio-edit-target="timer"]',
      tab: "questions",
      panel: "edit",
    },
    media: {
      selector: '[data-studio-edit-target="media"]',
      tab: "questions",
      panel: "edit",
    },
    appearance: {
      selector: '[data-studio-help="appearance"]',
      tab: "questions",
      panel: "edit",
      inspectorTab: "design",
    },
    layers: {
      selector: '[data-studio-help="layers"]',
      tab: "questions",
      panel: "edit",
    },
    design: { selector: '[data-studio-help="design-page"]', tab: "design" },
    audio: { selector: '[data-studio-help="audio"]', tab: "settings" },
    settings: {
      selector: '[data-studio-help="settings-page"]',
      tab: "settings",
    },
    participants: {
      selector: '[data-studio-help="participants-page"]',
      tab: "participants",
    },
    save: { selector: '[data-studio-help="save"]' },
    preview: { selector: '[data-studio-help="preview"]' },
    launch: { selector: '[data-studio-help="launch"]' },
    history: { selector: '[data-studio-help="history"]' },
  }

export const STUDIO_HELP_TOUR: readonly StudioHelpTopicId[] = [
  "title",
  "timeline",
  "add",
  "canvas",
  "question",
  "answers",
  "timer",
  "media",
  "design",
  "audio",
  "participants",
  "save",
  "preview",
  "launch",
]

export interface HelpRect {
  left: number
  top: number
  width: number
  height: number
}

export function clipStudioHelpTarget(
  rect: HelpRect,
  viewport: HelpRect,
): HelpRect | null {
  const left = Math.max(viewport.left + 4, rect.left - 5)
  const top = Math.max(viewport.top + 4, rect.top - 5)
  const right = Math.min(
    viewport.left + viewport.width - 4,
    rect.left + rect.width + 5,
  )
  const bottom = Math.min(
    viewport.top + viewport.height - 4,
    rect.top + rect.height + 5,
  )

  if (right <= left || bottom <= top || rect.width <= 0 || rect.height <= 0) {
    return null
  }

  return { left, top, width: right - left, height: bottom - top }
}

/** Keep the actual measured card on screen, including iPad split view/keyboard. */
export function placeStudioHelpCard(
  viewport: HelpRect,
  target: HelpRect | null,
  { cardHeight, menu = false }: { cardHeight: number; menu?: boolean },
): HelpRect {
  const margin = 12
  const width = Math.max(
    1,
    Math.min(menu ? 560 : 360, viewport.width - margin * 2),
  )
  const height = Math.max(1, Math.min(cardHeight, viewport.height - margin * 2))
  const minX = viewport.left + margin
  const minY = viewport.top + margin
  const maxX = viewport.left + viewport.width - margin - width
  const maxY = viewport.top + viewport.height - margin - height
  const clampX = (value: number) => Math.max(minX, Math.min(value, maxX))
  const clampY = (value: number) => Math.max(minY, Math.min(value, maxY))

  if (!target || menu) {
    return {
      left: clampX(viewport.left + (viewport.width - width) / 2),
      top: clampY(viewport.top + (viewport.height - height) / 2),
      width,
      height,
    }
  }

  const centeredX = target.left + (target.width - width) / 2
  const centeredY = target.top + (target.height - height) / 2
  const candidates = [
    { left: target.left + target.width + margin, top: centeredY },
    { left: target.left - width - margin, top: centeredY },
    { left: centeredX, top: target.top + target.height + margin },
    { left: centeredX, top: target.top - height - margin },
  ].map((value) => ({
    left: clampX(value.left),
    top: clampY(value.top),
    width,
    height,
  }))
  const overlap = (r: HelpRect) =>
    Math.max(
      0,
      Math.min(r.left + r.width, target.left + target.width) -
        Math.max(r.left, target.left),
    ) *
    Math.max(
      0,
      Math.min(r.top + r.height, target.top + target.height) -
        Math.max(r.top, target.top),
    )
  candidates.sort((a, b) => overlap(a) - overlap(b))

  return candidates[0]
}

export function helpTopicFromSemanticElement(value: string): StudioHelpTopicId {
  if (value.startsWith("answer")) {
    return "answers"
  }

  if (value === "timer") {
    return "timer"
  }

  if (value === "media") {
    return "media"
  }

  if (value === "title" || value === "subtitle" || value === "description") {
    return "question"
  }

  return "canvas"
}
