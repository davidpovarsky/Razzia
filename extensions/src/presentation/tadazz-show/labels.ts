import { normalizePresentationLocale } from "../../core/presentation-language"
import type { ShowThemeDefinition } from "../../core/show-themes/definition"
import { TADAZZ_V4_LABELS, type TadazzV4Labels } from "../tadazz-v4/types"

/**
 * User-facing stage strings. English defaults are the exact strings of the
 * canonical TADAZZ Motion Kit; the game shell supplies i18next translations
 * (9 project locales) through `labels` overrides.
 */
export interface TadazzStageLabels {
  questionReady: string
  votingOpen: string
  votesLocked: string
  audienceResults: string
  audienceFavourite: string
  jointAudienceFavourite: string
  correctAnswer: string
  footer: string
  leaderboardEyebrow: string
  leaderboardTitlePrefix: string
  leaderboardTitleAccent: string
  champion: string
  finaleNoWinner: string
  introCaption: string
  answerChoices: string
  answerOption: string
  streak: string
  points: (score: number) => string
  roundLabel: (q: {
    round?: number | null
    number: number
    totalQuestions: number | null
  }) => string
}

const pad2 = (n: number) => String(n).padStart(2, "0")

export const DEFAULT_TADAZZ_STAGE_LABELS: TadazzStageLabels = {
  questionReady: "QUESTION READY",
  votingOpen: "VOTING OPEN",
  votesLocked: "VOTES LOCKED · AWAIT REVEAL",
  audienceResults: "AUDIENCE RESULTS",
  audienceFavourite: "Audience favourite",
  jointAudienceFavourite: "Joint audience favourite",
  correctAnswer: "Correct answer",
  footer: "TADAZZ · THE AUDIENCE DECIDES",
  leaderboardEyebrow: "THE AUDIENCE HAS SPOKEN",
  leaderboardTitlePrefix: "THE ",
  leaderboardTitleAccent: "LEADERBOARD",
  champion: "THE CHAMPION",
  finaleNoWinner: "THANK YOU FOR PLAYING",
  introCaption: "THE AUDIENCE DECIDES",
  answerChoices: "Answer choices",
  answerOption: "Answer option",
  streak: "Streak",
  points: (score) => `${score.toLocaleString("en-US")} POINTS`,
  roundLabel: ({ round, number, totalQuestions }) => {
    const question = `QUESTION ${pad2(number || 1)}${totalQuestions ? ` / ${totalQuestions}` : ""}`

    return round ? `ROUND ${pad2(round)} · ${question}` : question
  },
}

type StageTranslator = (
  key: string,
  fallback: string,
  vars?: Record<string, unknown>,
) => string

const STAGE_TEXT_KEYS = [
  "questionReady",
  "votingOpen",
  "votesLocked",
  "audienceResults",
  "audienceFavourite",
  "jointAudienceFavourite",
  "correctAnswer",
  "footer",
  "leaderboardEyebrow",
  "leaderboardTitlePrefix",
  "leaderboardTitleAccent",
  "champion",
  "finaleNoWinner",
  "introCaption",
  "answerChoices",
  "answerOption",
] as const
const SHARED_V4_KEYS = new Set<keyof TadazzV4Labels>([
  "audienceResults",
  "audienceFavourite",
  "jointAudienceFavourite",
  "correctAnswer",
  "votingOpen",
])

// Only static show copy is theme-overridable. Operator actions, data, and
// interpolation-bearing counters always remain under the engine's translator.
function staticStageText(
  {
    theme,
    locale,
    translate,
  }: {
    theme?: ShowThemeDefinition
    locale: string
    translate: StageTranslator
  },
  key: string,
  fallback: string,
): string {
  const language = normalizePresentationLocale(locale)
  const labels = language ? theme?.localizations?.[language] : undefined
  const manifestKey = `tadazzShow.${key}`
  const override =
    labels && Object.hasOwn(labels, manifestKey)
      ? labels[manifestKey]
      : undefined

  // Missing overrides inherit the current language, never another language's
  // theme-specific copy. Reject placeholder-bearing static overrides.
  return override?.trim() && !/\{\{|\}\}/u.test(override)
    ? override
    : translate(`extensions:${manifestKey}`, fallback)
}

export function createLocalizedStageLabels(
  locale: string,
  translate: StageTranslator,
  theme?: ShowThemeDefinition,
): TadazzStageLabels {
  const d = DEFAULT_TADAZZ_STAGE_LABELS
  const staticLabels = Object.fromEntries(
    STAGE_TEXT_KEYS.map((key) => [
      key,
      staticStageText({ theme, locale, translate }, key, d[key]),
    ]),
  ) as Pick<TadazzStageLabels, (typeof STAGE_TEXT_KEYS)[number]>

  return {
    ...staticLabels,
    streak: translate("game:streak", d.streak),
    points: (score) =>
      translate("extensions:tadazzShow.points", "{{score}} POINTS", {
        score: score.toLocaleString(locale),
      }),
    roundLabel: ({ round, number, totalQuestions }) => {
      const n = String(number || 1).padStart(2, "0")
      const question = totalQuestions
        ? translate(
            "extensions:tadazzShow.questionOfTotal",
            "QUESTION {{n}} / {{total}}",
            { n, total: totalQuestions },
          )
        : translate("extensions:tadazzShow.questionNumber", "QUESTION {{n}}", {
            n,
          })

      return round
        ? translate(
            "extensions:tadazzShow.roundPrefix",
            "ROUND {{round}} · {{question}}",
            { round: String(round).padStart(2, "0"), question },
          )
        : question
    },
  }
}

export function createLocalizedV4Labels(
  locale: string,
  translate: StageTranslator,
  theme?: ShowThemeDefinition,
): TadazzV4Labels {
  return Object.fromEntries(
    (Object.keys(TADAZZ_V4_LABELS) as Array<keyof TadazzV4Labels>).map(
      (key) => [
        key,
        staticStageText(
          { theme, locale, translate },
          SHARED_V4_KEYS.has(key) ? key : `v4.${key}`,
          TADAZZ_V4_LABELS[key],
        ),
      ],
    ),
  ) as unknown as TadazzV4Labels
}
