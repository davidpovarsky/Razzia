import {
  showThemeRegistry,
  tadaShowV1Schema,
  type ShowThemeDefinition,
  type TadaShowV1,
} from "../../../core"
import {
  getPublicDemo,
  publicDemoCatalogue,
} from "../../../core/show-library/public-demo-catalogue"
import { compileFullShowPreviewTimeline } from "../../../core/show-library/full-show-preview-timeline"
import { resolveSequenceTheme } from "../../../core/show-themes/sequence"

export const THEME_PREVIEW_PHASES = [
  "opening",
  "question",
  "results",
  "interlude",
  "leaderboard",
  "winner",
  "closing",
] as const

export type ThemePreviewPhase = (typeof THEME_PREVIEW_PHASES)[number]

export type ThemeSourceFilter = "all" | "included" | "installed"

export function isBundledTheme(definition: ShowThemeDefinition): boolean {
  return Boolean(showThemeRegistry.get(definition.id, definition.version))
}

/** Search the exact offered designs, without reading customer games. */
export function filterThemeDesigns(
  definitions: readonly ShowThemeDefinition[],
  { search, source }: { search: string; source: ThemeSourceFilter },
  labels: (definition: ShowThemeDefinition) => string,
): readonly ShowThemeDefinition[] {
  const query = search.trim().toLocaleLowerCase()

  return definitions.filter((definition) => {
    const bundled = isBundledTheme(definition)
    const brandAlias = definition.id === "school-files" ? "Class Files" : ""

    return (
      (source === "all" || (source === "included" ? bundled : !bundled)) &&
      (!query ||
        `${labels(definition)} ${definition.id} ${definition.version} ${brandAlias}`
          .toLocaleLowerCase()
          .includes(query))
    )
  })
}

/** Same-theme public examples, or neutral read-only content. Never a saved quiz. */
export function themePreviewModel(
  definition: ShowThemeDefinition,
  title: string,
  question: string,
) {
  const selection = {
    id: definition.id,
    version: definition.version,
    overrides: {},
  }
  const sampleTitle = title.slice(0, 120)
  const neutral: TadaShowV1 = {
    format: "tada-show",
    version: 1,
    title: sampleTitle,
    baseGameMode: "quiz",
    settings: [],
    defaults: { showTheme: selection },
    cards: [
      {
        key: "theme-opening",
        kind: "opening",
        title: sampleTitle,
        durationMs: 5000,
        advance: "manual",
      },
      {
        key: "theme-question",
        kind: "quiz",
        question,
        answers: ["A", "B", "C", "D"].map((text) => ({ text })),
        correctAnswers: [1],
        timeSeconds: 20,
      },
      {
        key: "theme-interlude",
        kind: "transition",
        title: sampleTitle,
        durationMs: 5000,
        advance: "manual",
      },
      {
        key: "theme-leaderboard",
        kind: "leaderboard",
        title: sampleTitle,
        durationMs: 5000,
        advance: "manual",
      },
      {
        key: "theme-closing",
        kind: "closing",
        title: sampleTitle,
        durationMs: 5000,
        advance: "manual",
      },
    ],
  }
  const metadata = isBundledTheme(definition)
    ? publicDemoCatalogue.find((demo) => demo.themeId === definition.id)
    : undefined
  const example = metadata ? getPublicDemo(metadata.id)?.show : undefined
  const exact =
    example?.defaults?.showTheme?.id === definition.id &&
    example.defaults.showTheme.version === definition.version
  const show = tadaShowV1Schema.parse(exact ? example : neutral)
  const fallback = tadaShowV1Schema.parse(neutral)
  const chapters = compileFullShowPreviewTimeline(show)
  const samples = compileFullShowPreviewTimeline(fallback)
  const cardAtIndex = (
    index: number,
  ): TadaShowV1["cards"][number] | undefined => show.cards[index]
  const exactCardTheme = (cardIndex: number) => {
    const effective = resolveSequenceTheme(show.defaults, show.cards, cardIndex)

    return (
      effective?.id === definition.id &&
      effective.version === definition.version
    )
  }
  const preferred: Record<ThemePreviewPhase, string[]> = {
    opening: ["opening"],
    question: ["answerCards", "voting", "question"],
    results: ["results"],
    interlude: ["transition", "interlude", "animation"],
    leaderboard: ["leaderboard", "interimResults"],
    winner: ["closing"],
    closing: ["closing"],
  }

  return {
    selection,
    forPhase(phase: ThemePreviewPhase) {
      let index = -1

      if (phase === "winner") {
        index = chapters.findLastIndex((chapter) => {
          const card = cardAtIndex(chapter.cardIndex)

          return (
            card?.kind === "animation" &&
            card.preset === "grand-finale" &&
            exactCardTheme(chapter.cardIndex)
          )
        })
      }

      for (const candidate of preferred[phase]) {
        if (index >= 0) {
          break
        }

        index = chapters.findIndex(
          (chapter) =>
            chapter.phase === candidate && exactCardTheme(chapter.cardIndex),
        )
      }

      if (index >= 0) {
        return {
          show,
          chapterIndex: index,
          source: exact ? "public-theme-example" : "readonly-theme-sample",
        }
      }

      const sampleIndex = samples.findIndex((chapter) =>
        preferred[phase].includes(chapter.phase),
      )

      return {
        show: fallback,
        chapterIndex: Math.max(0, sampleIndex),
        source: "readonly-theme-sample",
      }
    },
  }
}
