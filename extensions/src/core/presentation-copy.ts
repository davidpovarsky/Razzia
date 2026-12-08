import { z } from "zod"
import { normalizePresentationLocale } from "./presentation-language"
import type { ShowThemeDefinition } from "./show-themes/definition"

/** Only public static presentation strings; never operator controls or dynamic counters. */
export const PRESENTATION_COPY_KEYS = [
  "tadazzShow.questionReady",
  "tadazzShow.votingOpen",
  "tadazzShow.votesLocked",
  "tadazzShow.audienceResults",
  "tadazzShow.audienceFavourite",
  "tadazzShow.jointAudienceFavourite",
  "tadazzShow.correctAnswer",
  "tadazzShow.footer",
  "tadazzShow.leaderboardEyebrow",
  "tadazzShow.leaderboardTitlePrefix",
  "tadazzShow.leaderboardTitleAccent",
  "tadazzShow.champion",
  "tadazzShow.finaleNoWinner",
  "tadazzShow.introCaption",
  "tadazzShow.answerChoices",
  "tadazzShow.answerOption",
  "tadazzShow.v4.storyBuild",
  "tadazzShow.v4.storyReady",
  "tadazzShow.v4.storyTime",
  "tadazzShow.v4.storyUnfolds",
  "tadazzShow.v4.storyNow",
  "tadazzShow.v4.storyTitle",
  "tadazzShow.v4.storyRound",
  "tadazzShow.v4.questionLabel",
  "tadazzShow.v4.choiceLabel",
  "tadazzShow.v4.nextQuestion",
  "tadazzShow.v4.focus",
  "tadazzShow.v4.chooseOne",
  "tadazzShow.v4.votesLocked",
  "tadazzShow.v4.choiceSelected",
  "tadazzShow.v4.timeLeft",
  "tadazzShow.v4.mostChosenAnswer",
  "tadazzShow.v4.liveStandings",
  "tadazzShow.v4.teamLeaderboard",
  "tadazzShow.v4.leaderboard",
  "tadazzShow.v4.roundRecap",
  "tadazzShow.v4.storyBegin",
  "tadazzShow.v4.upNext",
  "tadazzShow.v4.lookClosely",
  "tadazzShow.v4.noVotes",
  "tadazzShow.v4.points",
] as const

export type PresentationCopyKey = (typeof PRESENTATION_COPY_KEYS)[number]

const copyText = z
  .string()
  .min(1)
  .max(1000)
  .refine((value) => Boolean(value.trim()) && !/\{\{|\}\}/u.test(value))

export const presentationCopySchema = z.partialRecord(
  z.enum(PRESENTATION_COPY_KEYS),
  copyText,
)

export type PresentationCopy = z.infer<typeof presentationCopySchema>

type ThemeCopySource = Pick<ShowThemeDefinition, "localizations">

export function exactThemePresentationText(
  theme: ThemeCopySource | undefined,
  locale: string,
  key: string,
): string | undefined {
  if (!PRESENTATION_COPY_KEYS.some((candidate) => candidate === key)) {
    return undefined
  }

  const language = normalizePresentationLocale(locale)
  const labels = language ? theme?.localizations?.[language] : undefined
  const value = labels && Object.hasOwn(labels, key) ? labels[key] : undefined
  const parsed = copyText.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

/** No manifest metadata, arbitrary keys or other language strings leave the host. */
export function projectThemePresentationCopy(
  theme: ThemeCopySource | undefined,
  locale: string,
): PresentationCopy | undefined {
  const copy: PresentationCopy = {}

  for (const key of PRESENTATION_COPY_KEYS) {
    const value = exactThemePresentationText(theme, locale, key)

    if (value !== undefined) {
      copy[key] = value
    }
  }

  return Object.keys(copy).length ? copy : undefined
}
