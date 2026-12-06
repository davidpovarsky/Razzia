import type { TadaShowV1 } from "../show-authoring-schema"
import content from "./celebration-game-content.json" with { type: "json" }
import { poll, quiz } from "./public-demo-authoring"

export const celebrationGames = content

const examplePhotoQuestion: Record<string, number> = {
  "perfect-pair": 1,
  "through-the-years": 2,
}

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
    {
      ...pause,
      key: "how-to-play",
      kind: "transition",
      title: "How to play",
      description:
        "Read the question on the shared screen. On the call, press the number of your answer. Correct quiz answers earn points. Opinion polls are just for fun.",
    },
  ]

  game.rounds.forEach(([title, description], round) => {
    cards.push({
      ...pause,
      key: `round-${round + 1}`,
      kind: "transition",
      title,
      description,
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
      const examplePictures = examplePhotoQuestion[game.id] === number
      cards.push({
        ...card,
        category: title,
        ...(examplePictures
          ? {
              answers: card.answers.map((answer, index) => ({
                ...answer,
                display: "image" as const,
                alt: `Example photo ${index + 1} · replace with an approved family image`,
                imageUrl: `/tadazz-show/gallery/${game.id}-example-${index + 1}.webp`,
              })),
            }
          : {}),
        ...(editable && !isPoll && knownAnswer === undefined
          ? {
              note: [
                "Replace example choices and confirm the correct answer before hosting.",
                game.photos.includes(number)
                  ? "Add approved images or rewrite this as a text question."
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
    posterUrl: `/tadazz-show/gallery/${game.id}-backdrop.png`,
    baseGameMode: "quiz",
    defaults: { showTheme: { id: game.id, version: "1.0.0", overrides: {} } },
    settings: [],
    cards,
    ...(editable
      ? {
          note: "An editable celebration template. Personalise names and milestones, verify every scored answer, and add approved photos where the question calls for them.",
        }
      : {}),
  }
}
