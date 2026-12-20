import { MIN_ANSWERS } from "@razzia/common/constants"
import {
  isQuizExtrasV2,
  allowedThemeElementStyle,
  showThemeRegistry,
  type ShowThemeRegistry,
  type ThemeEditableElement,
  defaultEditableElements,
  resolveQuestionPlayMode,
  isSafeThemeAssetUrl,
  savedThemeScope,
  updateScopedTheme,
  createDefaultShowTheme,
  resolveSequenceTheme,
  type ThemeElementStyle,
  type SceneConfig,
  type QuizExtrasV2,
  type SceneConfig,
} from "@razzia/extensions/core"
import type { StudioSnapshot } from "./studio-snapshot"

// Imported scenes can omit optional text until its first edit.
export function supportsSceneSubtitle(
  scene: SceneConfig,
): scene is Extract<
  SceneConfig,
  { kind: "opening" | "closing" | "animation" | "media" | "answerRecap" }
> {
  return ["opening", "closing", "animation", "media", "answerRecap"].includes(
    scene.kind,
  )
}

export interface StudioElementField {
  type: "text" | "number" | "url"
  value: string | number
  min?: number
  max?: number
  step?: number
  maxLength?: number
}

export function isOfficeRoundTransition(scene: SceneConfig, themeId?: string) {
  return (
    themeId === "office-plot-twist-atelier" &&
    scene.kind === "transition" &&
    (scene.round !== undefined || /^round\s+[1-4]\b/iu.test(scene.title ?? ""))
  )
}

export function selectedStudioCard(snapshot: StudioSnapshot) {
  const extras = snapshot.extras as QuizExtrasV2
  const item =
    extras.timeline.find((entry) => entry.id === snapshot.selectedTimelineId) ??
    extras.timeline.at(0)
  const index =
    item?.kind === "question"
      ? snapshot.questionIds.indexOf(item.questionId)
      : -1

  return {
    extras,
    item,
    index,
    question: index >= 0 ? snapshot.values.questions.at(index) : undefined,
    scene:
      item && item.kind !== "question"
        ? extras.scenes[item.sceneId]
        : undefined,
  }
}

export function studioElementField(
  snapshot: StudioSnapshot,
  id: string,
): StudioElementField | null {
  const { question, scene } = selectedStudioCard(snapshot)

  if (question) {
    if (id === "title") {
      return { type: "text", value: question.question, maxLength: 2000 }
    }

    if (id === "timer") {
      return {
        type: "number",
        value: question.time,
        min: 5,
        max: 3600,
        step: 1,
      }
    }

    const answer = /^(?:answer|answer-badge):(\d+)$/u.exec(id)

    if (answer && Number(answer[1]) < question.answers.length) {
      return {
        type: "text",
        value: question.answers[Number(answer[1])],
        maxLength: 2000,
      }
    }

    if (id === "media" && question.media) {
      return { type: "url", value: question.media.url }
    }
  }

  if (scene) {
    if (id === "title") {
      return { type: "text", value: scene.title ?? "", maxLength: 120 }
    }

    if (id === "subtitle" && supportsSceneSubtitle(scene)) {
      return {
        type: "text",
        value: scene.subtitle ?? "",
        maxLength: scene.kind === "answerRecap" ? 300 : 200,
      }
    }

    if (id === "subtitle" && scene.kind === "transition") {
      return { type: "text", value: scene.description ?? "", maxLength: 500 }
    }

    if (id === "timer") {
      if (scene.kind === "countdown") {
        return {
          type: "number",
          value: scene.durationSeconds,
          min: 3,
          max: 120,
          step: 1,
        }
      }

      if ("durationMs" in scene) {
        const durationLimit = { media: 300, answerRecap: 120 }
        const max =
          scene.kind in durationLimit
            ? durationLimit[scene.kind as keyof typeof durationLimit]
            : 60

        return {
          type: "number",
          value: scene.durationMs / 1000,
          min: 0.5,
          max,
          step: 0.5,
        }
      }
    }

    if (id === "media" && "mediaUrl" in scene) {
      return { type: "url", value: scene.mediaUrl ?? "" }
    }
  }

  return null
}

/** One commit edits authored values, never live remaining-time or calculated scores. */
export function setStudioElementValue(
  snapshot: StudioSnapshot,
  id: string,
  value: string,
): boolean {
  const field = studioElementField(snapshot, id)

  if (!field) {
    return false
  }

  const { question, scene } = selectedStudioCard(snapshot)

  if (field.type === "number") {
    const number = Number(value)

    if (
      value.trim() === "" ||
      !Number.isFinite(number) ||
      number < (field.min ?? 0) ||
      number > (field.max ?? Infinity) ||
      Math.abs(
        number / (field.step ?? 1) - Math.round(number / (field.step ?? 1)),
      ) > 0.00001
    ) {
      return false
    }

    if (question && id === "timer") {
      question.time = number
    } else if (scene?.kind === "countdown") {
      scene.durationSeconds = number
    } else if (scene && "durationMs" in scene) {
      scene.durationMs = Math.round(number * 1000)
    }

    return true
  }

  if (field.maxLength && value.length > field.maxLength) {
    return false
  }

  if (field.type === "url") {
    if (value && !isSafeThemeAssetUrl(value)) {
      return false
    }

    if (question?.media) {
      question.media.url = value
    } else if (scene && "mediaUrl" in scene) {
      scene.mediaUrl = value
    }

    return true
  }

  if (question) {
    if (id === "title") {
      question.question = value
    } else {
      const answer = /^(?:answer|answer-badge):(\d+)$/u.exec(id)

      if (!answer) {
        return false
      }

      question.answers[Number(answer[1])] = value
    }
  } else if (scene) {
    if (id === "title") {
      scene.title = value
    } else if (id === "subtitle" && supportsSceneSubtitle(scene)) {
      scene.subtitle = value
    } else if (id === "subtitle" && scene.kind === "transition") {
      scene.description = value
    } else {
      return false
    }
  }

  return true
}

// Delete one authored answer atomically, including its local media and style
// overrides in every archived theme scope. Global per-slot theme defaults stay
// untouched. A deleted correct answer must be explicitly chosen again.
export function removeStudioAnswer(
  snapshot: StudioSnapshot,
  index: number,
): boolean {
  if (!isQuizExtrasV2(snapshot.extras)) {
    return false
  }

  const { question, item, extras } = selectedStudioCard(snapshot)

  if (
    !question ||
    item?.kind !== "question" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= question.answers.length ||
    question.answers.length <= MIN_ANSWERS
  ) {
    return false
  }

  const remap = (value: number) => (value > index ? value - 1 : value)
  question.answers = question.answers.filter((_, i) => i !== index)
  question.solutions =
    resolveQuestionPlayMode(question, snapshot.values.gameMode) === "survey"
      ? []
      : (question.solutions ?? []).filter((value) => value !== index).map(remap)
  const local = Object.hasOwn(extras.perQuestion, item.questionId)
    ? extras.perQuestion[item.questionId]
    : undefined

  if (local) {
    if (local.answerVisuals) {
      local.answerVisuals = local.answerVisuals
        .filter((visual) => visual.answerIndex !== index)
        .map((visual) => ({
          ...visual,
          answerIndex: remap(visual.answerIndex),
        }))
    }

    const scoped = local.themeOverrides

    if (scoped) {
      for (const entry of [scoped, ...(scoped.history ?? [])]) {
        const { elements } = entry.overrides

        if (!elements) {
          continue
        }

        const next: Record<string, ThemeElementStyle> = {}
        for (const [id, value] of Object.entries(elements)) {
          const match = /^(answer|answer-badge):(\d+)$/u.exec(id)

          if (!match) {
            next[id] = value
          } else if (Number(match[2]) !== index) {
            next[`${match[1]}:${remap(Number(match[2]))}`] = value
          }
        }
        entry.overrides.elements = next
      }
    }
  }

  return true
}

function selectedSequenceTheme(snapshot: StudioSnapshot) {
  const { extras, item } = selectedStudioCard(snapshot)

  return (
    resolveSequenceTheme(
      extras.defaults,
      extras.timeline,
      extras.timeline.findIndex((entry) => entry.id === item?.id),
    ) ?? createDefaultShowTheme()
  )
}

export function studioElementStyle(
  snapshot: StudioSnapshot,
  id: string,
  declaration?: ThemeEditableElement,
): ThemeElementStyle {
  const { extras, item } = selectedStudioCard(snapshot)
  const theme = selectedSequenceTheme(snapshot)
  let scope: Parameters<typeof savedThemeScope>[0] = undefined

  if (item?.kind === "question") {
    scope = extras.perQuestion[item.questionId]?.themeOverrides
  } else if (item) {
    scope = extras.scenes[item.sceneId]?.themeOverrides
  }

  const style = {
    ...theme.overrides.elements?.[id],
    ...savedThemeScope(scope, theme).elements?.[id],
  }

  if (!declaration) {
    return style
  }

  return {
    ...(declaration.defaultEffect ? { effect: declaration.defaultEffect } : {}),
    ...(declaration.defaultEffectDurationMs
      ? { effectDurationMs: declaration.defaultEffectDurationMs }
      : {}),
    ...allowedThemeElementStyle(id, style, declaration),
  }
}

interface StudioThemeElementOptions {
  registry: ShowThemeRegistry | undefined
  policy: readonly ThemeEditableElement[] | undefined
}

export function studioThemeElement(
  snapshot: StudioSnapshot,
  id: string,
  { registry = showThemeRegistry, policy }: StudioThemeElementOptions = {
    registry: undefined,
    policy: undefined,
  },
) {
  const theme = selectedSequenceTheme(snapshot)
  const definition = registry.get(theme.id, theme.version)

  return (
    policy ?? (definition ? defaultEditableElements(definition) : [])
  ).find((item) => item.id === id && !item.locked)
}

export type StudioStyleScope = "card" | "type" | "selected" | "game"

export function applyStudioElementStyle(
  snapshot: StudioSnapshot,
  {
    id,
    patch,
    scope,
    selectedIds = [],
    registry = showThemeRegistry,
    policy,
  }: {
    id: string
    patch: Partial<ThemeElementStyle> | null
    scope: StudioStyleScope
    selectedIds?: string[]
    registry?: ShowThemeRegistry
    policy?: readonly ThemeEditableElement[]
  },
) {
  if (!isQuizExtrasV2(snapshot.extras)) {
    return
  }

  const { extras, item } = selectedStudioCard(snapshot)
  const theme = selectedSequenceTheme(snapshot)
  const declaration = studioThemeElement(snapshot, id, { registry, policy })

  if (id.startsWith("theme:") && !declaration) {
    return
  }

  const validated =
    patch === null ? null : allowedThemeElementStyle(id, patch, declaration)

  if (validated && !Object.keys(validated).length) {
    return
  }

  const change = (elements: Record<string, ThemeElementStyle> = {}) => {
    const next = structuredClone(elements)

    if (validated === null && id.startsWith("theme:")) {
      Reflect.deleteProperty(next, id)
    } else if (validated === null) {
      const { width, offsetX, offsetY } = next[id] ?? {}
      Reflect.deleteProperty(next, id)

      if (
        width !== undefined ||
        offsetX !== undefined ||
        offsetY !== undefined
      ) {
        next[id] = { width, offsetX, offsetY }
      }
    } else {
      next[id] = { ...next[id], ...validated }
    }

    return next
  }

  const base = extras.defaults.showTheme ?? createDefaultShowTheme()

  if (
    scope === "game" &&
    base.id === theme.id &&
    base.version === theme.version
  ) {
    extras.defaults.showTheme = {
      ...theme,
      overrides: {
        ...theme.overrides,
        elements: change(theme.overrides.elements),
      },
    }

    return
  }

  const effectiveKind = (entry: QuizExtrasV2["timeline"][number]) =>
    entry.kind === "question"
      ? (snapshot.values.questions[
          snapshot.questionIds.indexOf(entry.questionId)
        ]?.playMode ?? snapshot.values.gameMode)
      : entry.kind
  for (const [index, entry] of extras.timeline.entries()) {
    const effective =
      resolveSequenceTheme(extras.defaults, extras.timeline, index) ??
      createDefaultShowTheme()

    if (effective.id !== theme.id || effective.version !== theme.version) {
      continue
    }

    if (scope === "card" && entry.id !== item?.id) {
      continue
    }

    if (scope === "selected" && !selectedIds.includes(entry.id)) {
      continue
    }

    if (
      scope === "type" &&
      (!item || effectiveKind(entry) !== effectiveKind(item))
    ) {
      continue
    }

    const current =
      entry.kind === "question"
        ? extras.perQuestion[entry.questionId]?.themeOverrides
        : extras.scenes[entry.sceneId]?.themeOverrides
    const overrides = savedThemeScope(current, theme)
    const next = updateScopedTheme(current, theme, {
      ...overrides,
      elements: change(overrides.elements),
    })

    if (entry.kind === "question") {
      extras.perQuestion[entry.questionId] = {
        ...extras.perQuestion[entry.questionId],
        themeOverrides: next,
      }
    } else {
      extras.scenes[entry.sceneId].themeOverrides = next
    }
  }
}

export function studioElementLabel(
  id: string,
  he = false,
  declaration?: ReturnType<typeof studioThemeElement>,
): string {
  if (declaration) {
    return (he && declaration.label.he) || declaration.label.en
  }

  const names: Record<string, [string, string]> = {
    title: ["כותרת", "Title"],
    subtitle: ["כותרת משנה", "Subtitle"],
    timer: ["טיימר", "Timer"],
    answers: ["תשובות", "Answers"],
    media: ["מדיה", "Media"],
    background: ["רקע הבמה", "Stage background"],
    results: ["תוצאות", "Results"],
    leaderboard: ["טבלת מובילים", "Leaderboard"],
    animation: ["אנימציה", "Animation"],
  }
  const answer = /^(answer|answer-badge):(\d+)$/u.exec(id)

  if (answer) {
    const answerLabel = he ? "תשובה" : "Answer"
    const badgeLabel = he ? "מספר תשובה" : "Answer number"

    return `${answer[1] === "answer" ? answerLabel : badgeLabel} ${Number(answer[2]) + 1}`
  }

  if (id.startsWith("overlay:")) {
    return he ? "שכבה גרפית" : "Graphic layer"
  }

  return names[id]?.[he ? 0 : 1] ?? id
}
