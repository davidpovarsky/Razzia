import { STUDIO_HELP_TARGETS, type StudioHelpTarget } from "./studio-help-model"
import { HELP_TOPIC_IDS } from "./studio-help-content"
import type { StudioTab } from "./studio-editor-context"

export interface StudioSupportTarget extends Partial<StudioHelpTarget> {
  tab?: StudioTab
  /** Only these semantic UI actions may be invoked, never a game edit. */
  action?: "open-question-library"
}

const extra = {
  "preview-tab": { tab: "preview" },
  "launch-tab": {
    tab: "launch",
    selector: '[data-testid="studio-launch-btn"]',
  },
  "settings-tab": {
    tab: "settings",
    selector: '[data-studio-help="settings-page"]',
  },
  "import-dialog": {
    tab: "questions",
    panel: "timeline",
    selector: '[data-testid="studio-question-import-button"]',
  },
  "sound-pack": {
    tab: "settings",
    selector: '[data-testid="studio-sound-packs"]',
  },
  "theme-settings": {
    tab: "design",
    selector: '[data-testid="show-theme-settings"]',
  },
  "element-inspector": {
    tab: "questions",
    panel: "edit",
    selector: '[data-testid="studio-element-inspector"]',
  },
  "timeline-panel": {
    tab: "questions",
    panel: "timeline",
    selector: '[data-studio-help="timeline"]',
  },
  "shuffle-dialog": {
    tab: "questions",
    panel: "timeline",
    selector:
      '[data-testid="studio-question-shuffle-button"], [data-testid="studio-question-more-actions"]',
  },
  "question-library": {
    tab: "questions",
    panel: "timeline",
    selector: '[data-testid="studio-question-library-button"]',
    action: "open-question-library",
  },
} as const satisfies Record<string, StudioSupportTarget>

export function getStudioSupportTarget(
  id: string | null,
): StudioSupportTarget | null {
  if (!id?.startsWith("editor.")) {
    return null
  }

  const key = id.slice(7)
  const topic = HELP_TOPIC_IDS.find((t) => t === key)

  if (topic) {
    return STUDIO_HELP_TARGETS[topic]
  }

  return Object.hasOwn(extra, key) ? extra[key as keyof typeof extra] : null
}
