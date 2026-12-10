import type { TadaShowV1 } from "../show-authoring-schema"
import content from "./celebration-game-content.json" with { type: "json" }
import { poll, quiz } from "./public-demo-authoring"
import { celebrationMedia } from "./celebration-media"
import {
  PERFECT_PAIR_CHAPTER_VERSION,
  perfectPairChapterScope,
} from "../show-themes/perfect-pair-chapter-art"
import {
  CELEBRATION_COVER_VERSION,
  celebrationCover,
} from "../show-themes/celebration-cover-art"

export const celebrationGames = content

export function celebrationGame(id: string) {
  return celebrationGames.find((game) => game.id === id)
}

export function celebrationShow(
  game: (typeof celebrationGames)[number],
  { editable = false }: { editable?: boolean } = {},
): TadaShowV1 {
  const pause = { durationMs: 5000, advance: "manual" } as const
  const cards: TadaShowV1["cards"] = [
    {
      ...pause,
      key: "welcome",
      kind: "opening",
      title: game.title,
      subtitle: `${game.subtitle} · ${game.headline}`,
      logoPosition: "hidden",
    },
    game.id === "perfect-pair"
      ? {
          ...pause,
          key: "how-to-play",
          kind: "animation",
          preset: "phone-instructions",
          // An absent authored title uses the native localized heading.
          // A title added in the editor remains an explicit content override.
        }
      : {
          ...pause,
          key: "how-to-play",
          kind: "transition",
          title: "How to play",
          description:
            "Read the question on the shared screen. On the call, press the number of your answer. Correct quiz answers earn points. Opinion polls are just for fun.",
        },
  ]

  game.rounds.forEach(([title, description], round) => {
    const chapterScope =
      game.id === "perfect-pair"
        ? perfectPairChapterScope(round + 1)
        : undefined
    cards.push({
      ...pause,
      key: `round-${round + 1}`,
      kind: "transition",
      title,
      description,
      ...(chapterScope ? { themeOverrides: chapterScope } : {}),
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
      cards.push({
        ...card,
        ...(visual?.question
          ? { media: { type: "image" as const, url: visual.question } }
          : {}),
        ...(visual?.choices
          ? {
              answers: card.answers.map((answer, index) => ({
                ...answer,
                display: visual.imageOnly
                  ? ("image" as const)
                  : ("both" as const),
                imageUrl: visual.choices![index],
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
      title: game.tribute,
      description: game.wish,
    },
    {
      ...pause,
      key: "closing",
      kind: "closing",
      title: "Thanks for celebrating with Tadazz!",
    },
  )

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
        version:
          game.id === "perfect-pair"
            ? PERFECT_PAIR_CHAPTER_VERSION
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
