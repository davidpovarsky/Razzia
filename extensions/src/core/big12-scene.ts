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
  envelope: video("02-Round-Transition", 8000),
  winner: video("03-Winner", 4583, true),
  tribute: video("04-Mazal-Tov", 8000),
} as const

interface Big12Scene {
  kind: string
  key?: string
  round?: number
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
