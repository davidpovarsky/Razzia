export const BIG12_DESIGN_ID = "the-big-12"

const root = "/tadazz-show/celebrations/the-big-12/1.4.0"
const art = (file: string) => `${root}/assets/${file}.png`
const round = (file: string) => `${root}/screens/${file}.png`

export const big12Art = {
  clock: art("10-Timer-Clock"),
  gameplayBackground: art("12-Gameplay-Background"),
  answerCard: art("16-Answer-Card"),
  rosette: art("correct-rosette"),
  rankStar: art("rank-star"),
  balloons: [
    art("balloon-pink"),
    art("balloon-lilac"),
    art("balloon-yellow"),
    art("balloon-vanilla"),
  ],
  props: {
    microphone: art("prop-microphone"),
    phone: art("prop-phone"),
    trophy: art("prop-trophy"),
  },
  rounds: [
    round("18-Mini-Me"),
    round("19-Thats-So-Her"),
    round("20-Small-Acts"),
    round("21-Best-Yet"),
  ],
} as const

function video(file: string, durationMs: number, loop = false) {
  return {
    src: `${root}/videos/${file}.mp4`,
    poster: `${root}/posters/${file}-first.jpg`,
    holdPoster: `${root}/posters/${file}-hold.jpg`,
    durationMs,
    loop,
  }
}

export const big12VideoScenes = {
  opening: video("01-Opening", 8000),
  envelope: video("02-Round-Transition", 8000, true),
  winner: video("03-Winner", 4583, true),
  tribute: video("04-Mazal-Tov", 8000),
} as const

interface Big12Scene {
  kind: string
  key?: string
  round?: number
  preset?: string
}

export function big12SceneRound(scene: Big12Scene): number | undefined {
  if (scene.kind !== "transition") {
    return undefined
  }

  // Earlier versions stored the round in the native template card key.
  const legacyRound = /^round-([1-4])$/.exec(scene.key ?? "")
  return scene.round ?? (legacyRound ? Number(legacyRound[1]) : undefined)
}

export function authoredBig12Round(
  scenes: Iterable<Big12Scene | undefined>,
): number | undefined {
  let round: number | undefined
  for (const scene of scenes) {
    if (scene) {
      round = big12SceneRound(scene) ?? round
    }
  }
  return round
}

export function big12TributeTitle(title: string | undefined) {
  return title === "Mazel Tov, [Name]!" ? "Mazal Tov!" : title
}

export type Big12TransitionRole =
  "round" | "envelope" | "last-question" | "tribute"

interface Big12TimelinePresentation {
  round?: number
  role?: Big12TransitionRole
}

function onlyTransition(
  scenes: readonly Big12Scene[],
  start: number,
  end: number,
): number | undefined {
  let transition: number | undefined
  for (let index = start; index < end; index += 1) {
    if (scenes[index]?.kind !== "transition") {
      continue
    }
    if (transition !== undefined) {
      return undefined
    }
    transition = index
  }
  return transition
}

/** Keep legacy cloned shows working after their authored keys become UUIDs. */
export function projectBig12Timeline(
  scenes: readonly Big12Scene[],
): Big12TimelinePresentation[] {
  let firstQuestion = -1
  let previousQuestion = -1
  let lastQuestion = -1
  scenes.forEach(({ kind }, index) => {
    if (kind !== "question") {
      return
    }
    if (firstQuestion < 0) {
      firstQuestion = index
    }
    previousQuestion = lastQuestion
    lastQuestion = index
  })
  const rounds = new Map<number, number>()
  const specials = new Map<number, Big12TransitionRole>()

  if (firstQuestion >= 0) {
    const starts = [onlyTransition(scenes, 0, firstQuestion)]
    scenes.forEach(({ kind }, index) => {
      if (
        kind !== "leaderboard" ||
        index <= firstQuestion ||
        index >= lastQuestion
      ) {
        return
      }
      const nextQuestion = scenes.findIndex(
        (scene, following) => following > index && scene.kind === "question",
      )
      starts.push(onlyTransition(scenes, index + 1, nextQuestion))
    })
    // The original template has a leaderboard between each of its four rounds.
    // A structurally ambiguous legacy transition keeps its standard presentation.
    if (starts.length === big12Art.rounds.length) {
      starts.forEach((start, index) => {
        if (start !== undefined) {
          rounds.set(start, index + 1)
        }
      })
    }

    if (previousQuestion >= 0) {
      const lastQuestionIntro = onlyTransition(
        scenes,
        previousQuestion + 1,
        lastQuestion,
      )
      if (lastQuestionIntro !== undefined) {
        specials.set(lastQuestionIntro, "last-question")
      }
    }
  }

  const finale = scenes.findIndex(
    ({ kind, preset }, index) =>
      index > lastQuestion && kind === "animation" && preset === "grand-finale",
  )
  if (finale >= 0) {
    const suspense = onlyTransition(scenes, lastQuestion + 1, finale)
    if (suspense !== undefined) {
      specials.set(suspense, "envelope")
    }
    const closing = scenes.findIndex(
      ({ kind }, index) => index > finale && kind === "closing",
    )
    const tribute = onlyTransition(
      scenes,
      finale + 1,
      closing < 0 ? scenes.length : closing,
    )
    if (tribute !== undefined) {
      specials.set(tribute, "tribute")
    }
  }

  let round: number | undefined
  return scenes.map((scene, index) => {
    const sceneRound = big12SceneRound(scene) ?? rounds.get(index)
    if (sceneRound !== undefined) {
      round = sceneRound
      return { round, role: "round" }
    }
    return { round, role: specials.get(index) }
  })
}
