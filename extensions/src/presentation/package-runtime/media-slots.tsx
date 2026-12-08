import { packageDecorationKey } from "./media-descriptors"
import type { ReactNode } from "react"
import type { QuestionDecoration } from "../../core/card-appearance"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type { ShowScene } from "../tadazz-show/presentation-scene"
import { NativeQuestionMedia } from "../tadazz-show/native-question-media"
import { QuestionUnderline } from "../question-underline"
import { LottiePlayer } from "../lottie-player"

export { packageDecorationKey, packageMediaSlots } from "./media-descriptors"

export function packageMediaLayers(input: {
  theme: ResolvedShowTheme
  scene: ShowScene
  questionDecoration?: QuestionDecoration
  paused: boolean
  elapsedMs?: number
}): Record<string, ReactNode> {
  const { theme, scene, questionDecoration, paused, elapsedMs } = input
  const layers: Record<string, ReactNode> = {}

  if (
    (scene.kind === "question" || scene.kind === "voting") &&
    questionDecoration?.enabled &&
    questionDecoration.preset === "lottie" &&
    questionDecoration.lottieUrl
  ) {
    layers[packageDecorationKey(scene)] = (
      <QuestionUnderline
        decoration={questionDecoration}
        className="h-full w-full"
        playerClassName="h-full w-full"
        controlledPaused={paused}
        controlledTimeMs={elapsedMs}
      />
    )
  }

  for (const asset of theme.definition.assets) {
    if (asset.kind === "audio") {
      continue
    }

    const key = `theme-media:${asset.id}`
    layers[key] =
      asset.kind === "lottie" ? (
        <LottiePlayer
          src={asset.url}
          loop
          paused={paused}
          seekTimeMs={elapsedMs}
          className="h-full w-full"
        />
      ) : (
        <NativeQuestionMedia
          media={{ type: asset.kind, url: asset.url }}
          alt={asset.id}
          muted
          controls={false}
          controlledPaused={paused}
          controlledTimeMs={elapsedMs}
        />
      )
  }

  return layers
}
