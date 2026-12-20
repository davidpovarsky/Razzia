import type { UploadedMedia } from "@razzia/common/types/game"
import { detachMediaFromShowData } from "../core/card-media-references"
import { ownedMediaPath } from "../core/owned-media-reference"
import { isQuizExtrasV2, type AnyQuizExtras } from "../core/index"

export function reconcileDeletedEditorMedia(
  sourceExtras: AnyQuizExtras | null,
  item: UploadedMedia,
): AnyQuizExtras | null {
  if (!sourceExtras) {
    return null
  }

  // Questions live in the form. Reconcile only the sidecar, preserving the
  // current revision and base digest until the next composite save.
  const { extras, modified } = detachMediaFromShowData(
    item.name,
    {},
    sourceExtras,
  )

  if (!modified || !extras) {
    return sourceExtras
  }

  // The form keeps answer slots and requires a string on empty media scenes.
  for (const [id, question] of Object.entries(extras.perQuestion)) {
    const originals = sourceExtras.perQuestion[id]?.answerVisuals

    if (originals && originals.length !== question.answerVisuals?.length) {
      question.answerVisuals = originals.map((visual) =>
        visual.url && (ownedMediaPath(visual.url) ?? visual.url) === item.url
          ? { ...visual, display: "text" as const, url: undefined }
          : visual,
      )
    }
  }

  if (isQuizExtrasV2(extras)) {
    for (const scene of Object.values(extras.scenes)) {
      if (scene.kind === "media" && !Object.hasOwn(scene, "mediaUrl")) {
        scene.mediaUrl = ""
      }
    }
  }

  return extras
}
