import { PERFECT_PAIR_THEME_VERSION } from "../show-themes/perfect-pair-theme"
import type { BirthdayTransition } from "../birthday-scene"
import { BIG12_DESIGN_ID } from "../big12-scene"
import type { TadaShowV1 } from "../show-authoring-schema"
import content from "./celebration-game-content.json" with { type: "json" }
import { poll, quiz } from "./public-demo-authoring"
import { celebrationMedia } from "./celebration-media"
import {
  CELEBRATION_COVER_VERSION,
  celebrationCover,
} from "../show-themes/celebration-cover-art"

type CelebrationShow = TadaShowV1 & {
  defaults: {
    showTheme: NonNullable<NonNullable<TadaShowV1["defaults"]>["showTheme"]>
  }
}

const birthdayRoundMotions = [
  "memory-album",
  "through-the-years",
  "personal-memories",
  "spotlight",
] as const satisfies readonly Extract<
  BirthdayTransition,
  { kind: "round" }
>["motion"][]

export const celebrationGames = content

export function celebrationGame(id: string) {
  return celebrationGames.find((game) => game.id === id)
}

export function celebrationShow(
  game: (typeof celebrationGames)[number],
  { editable = false }: { editable?: boolean } = {},
): CelebrationShow {
  const pause = { durationMs: 5000, advance: "manual" } as const
  const big12 = game.id === BIG12_DESIGN_ID
  const birthday = game.id === "birthday-spotlight"
  const perfectPair = game.id === "perfect-pair"
  const throughTheYears = game.id === "through-the-years"
  const cards: TadaShowV1["cards"] = [
    {
      ...pause,
      key: "welcome",
      kind: "opening",
      title: game.title,
      ...(!perfectPair && !big12
        ? {
            subtitle: birthday
              ? game.headline
              : `${game.subtitle} · ${game.headline}`,
          }
        : {}),
      ...(birthday ? { birthday: {} } : {}),
      logoPosition: "hidden",
    },
    {
      ...pause,
      key: "how-to-play",
      kind: "animation",
      preset: "phone-instructions",
      // Leave the heading localized unless the editor supplies a custom title.
    },
  ]

  game.rounds.forEach(([title, description], round) => {
    cards.push({
      ...pause,
      key: `round-${round + 1}`,
      kind: "transition",
      title,
      ...(big12 ? { round: round + 1 } : { description }),
      ...(throughTheYears ? { throughTheYears: "round" as const } : {}),
      ...(perfectPair
        ? { round: round + 1, perfectPair: { kind: "round", motion: "album" } }
        : {}),
      ...(birthday
        ? {
            birthday: {
              kind: "round",
              motion: birthdayRoundMotions.at(round) ?? "static",
            },
          }
        : {}),
    })

    const first = round * 5
    game.questions.slice(first, first + 5).forEach((question, offset) => {
      const number = first + offset + 1
      const key = `question-${number}`
      const answers = (game.choices as Record<string, string[]>)[number]
      const isPoll = game.polls.includes(number)

      if (number === 20 && !isPoll) {
        cards.push({
          ...pause,
          key: "one-last-question",
          kind: "transition",
          title: "One Last Question!",
        })
      }

      const knownAnswer =
        game.verifiedAnswers?.[
          String(number) as keyof typeof game.verifiedAnswers
        ]
      const card = isPoll
        ? poll(key, question, { answers })
        : quiz(key, question, { answers, correct: knownAnswer ?? 1 })
      const visual = celebrationMedia(game.id, number)
      const visualChoices = visual?.choices
      cards.push({
        ...card,
        ...(visual?.question
          ? { media: { type: "image" as const, url: visual.question } }
          : {}),
        ...(visual && visualChoices
          ? {
              answers: card.answers.map((answer, index) => ({
                ...answer,
                display: visual.imageOnly
                  ? ("image" as const)
                  : ("both" as const),
                imageUrl: visualChoices[index],
                alt: visual.imageOnly
                  ? `Example image ${index + 1}: ${answer.text}`
                  : answer.text,
              })),
            }
          : {}),
        category: title,
        ...(editable && !isPoll && knownAnswer === undefined
          ? {
              note: [
                "Replace example choices and confirm the correct answer before hosting.",
                game.photos.includes(number)
                  ? "Replace the supplied example images with approved event photos before hosting."
                  : "",
                game.privateKeys.includes(number)
                  ? "Ask the celebrant privately for the answer before the event."
                  : "",
              ]
                .filter(Boolean)
                .join(" "),
            }
          : {}),
      })
    })

    if (round < 3) {
      cards.push({
        ...pause,
        key: `round-${round + 1}-leaderboard`,
        kind: "leaderboard",
        title: `${game.scoreboard} · Round ${round + 1}`,
      })
    }
  })

  cards.push(
    {
      ...pause,
      key: "results-are-in",
      kind: "transition",
      title: "The Results Are In…",
    },
    {
      ...pause,
      key: "final-podium",
      kind: "leaderboard",
      title: "Final podium",
    },
    {
      ...pause,
      key: "celebration-finale",
      kind: "animation",
      preset: "grand-finale",
    },
    {
      ...pause,
      key: "tribute",
      kind: "transition",
      ...(birthday
        ? {
            title: "Happy Birthday!",
            birthday: { kind: "tribute", enabled: false },
          }
        : {
            title: big12 || perfectPair ? "Mazal Tov!" : game.tribute,
            description: game.wish,
            ...(throughTheYears ? { throughTheYears: "tribute" as const } : {}),
            ...(perfectPair
              ? { perfectPair: { kind: "tribute", enabled: true } }
              : {}),
          }),
    },
  )

  // The signature curtain follows the tribute; a second branded card would repeat it.
  if (!birthday && !perfectPair && !throughTheYears && !big12) {
    cards.push({
      ...pause,
      key: "closing",
      kind: "closing",
      title: "Thanks for celebrating with Tadazz!",
    })
  }

  return {
    format: "tada-show",
    version: 1,
    title: game.title,
    posterUrl:
      celebrationCover(game.id)?.url ??
      `/tadazz-show/gallery/${game.id}-backdrop.png`,
    baseGameMode: "quiz",
    defaults: {
      showTheme: {
        id: game.id,
        version: perfectPair
          ? PERFECT_PAIR_THEME_VERSION
          : CELEBRATION_COVER_VERSION,
        overrides: {},
      },
    },
    settings: [],
    cards,
    ...(editable
      ? {
          note: "An editable celebration template. Personalise names and milestones, verify every scored answer, and add approved photos where the question calls for them.",
        }
      : {}),
  }
}
