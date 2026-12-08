import type { QuestionDecoration } from "../../core/card-appearance"
import type { RuntimeSnapshot } from "../../core/packages/protocol"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type { ShowScene } from "../tadazz-show/presentation-scene"

export function packageDecorationKey(scene: ShowScene): string {
  return `${("question" in scene ? scene.question.key : scene.key).slice(
    0,
    970,
  )}:question-decoration`
}

/** Every descriptor names an already admitted native source; no URL comes from the frame. */
export function packageMediaSlots(input: {
  theme: ResolvedShowTheme
  scene: ShowScene
  questionDecoration?: QuestionDecoration
}): NonNullable<RuntimeSnapshot["mediaSlots"]> {
  const slots: NonNullable<RuntimeSnapshot["mediaSlots"]> = []
  const { theme, scene, questionDecoration } = input

  if (
    (scene.kind === "question" || scene.kind === "voting") &&
    questionDecoration?.enabled &&
    questionDecoration.preset === "lottie" &&
    questionDecoration.lottieUrl
  ) {
    slots.push({
      key: packageDecorationKey(scene),
      type: "lottie",
      fit: "contain",
    })
  }

  for (const asset of theme.definition.assets) {
    // Audio follows the platform's event mixer; picture/video/Lottie surfaces use native layers.
    if (asset.kind !== "audio") {
      slots.push({
        key: `theme-media:${asset.id}`,
        assetId: asset.id,
        type: asset.kind,
        fit: "contain",
      })
    }
  }

  return slots
}
