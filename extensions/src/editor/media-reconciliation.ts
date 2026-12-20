// oxlint-disable typescript/no-unnecessary-condition -- Preserve historical sidecar cleanup semantics.
import type { UploadedMedia } from "@razzia/common/types/game"
import { detachThemeExtrasMedia } from "../core/show-themes/media"
import { isQuizExtrasV2, type AnyQuizExtras } from "../core/index"

/** Preserve the editor's established cleanup semantics after an authorized delete. */
export function reconcileDeletedEditorMedia(
  sourceExtras: AnyQuizExtras | null,
  item: UploadedMedia,
): AnyQuizExtras | null {
  const extras = sourceExtras
    ? detachThemeExtrasMedia(sourceExtras, item.url)
    : null

  if (extras) {
    let hasChanges = false
    const updatedPerQuestion = { ...extras.perQuestion }

    for (const [qId, qItem] of Object.entries(updatedPerQuestion)) {
      const updatedItem = { ...qItem }
      let itemChanged = false

      if (updatedItem.answerVisuals?.some((v) => v.url === item.url)) {
        itemChanged = true
        updatedItem.answerVisuals = updatedItem.answerVisuals.map((v) =>
          v.url === item.url
            ? { ...v, url: undefined, display: "text" as const }
            : v,
        )
      }

      if (updatedItem.interlude?.url === item.url) {
        itemChanged = true
        updatedItem.interlude = {
          ...updatedItem.interlude,
          url: undefined,
        }
      }

      if (updatedItem.interlude?.song?.url === item.url) {
        itemChanged = true
        updatedItem.interlude = { ...updatedItem.interlude, song: undefined }
      }

      if (updatedItem.background?.url === item.url) {
        itemChanged = true
        delete updatedItem.background
      }

      if (updatedItem.audioCues) {
        const nextCues = { ...updatedItem.audioCues }

        for (const key of [
          "showQuestion",
          "answersMusic",
          "revealResults",
        ] as const) {
          if (nextCues[key]?.url === item.url) {
            itemChanged = true
            nextCues[key] = {
              mode: "inherit",
              volume: nextCues[key]?.volume ?? 0.8,
            }
          }
        }

        if (nextCues.effects) {
          nextCues.effects = { ...nextCues.effects }
          for (const [id, effect] of Object.entries(nextCues.effects)) {
            if (effect.url === item.url) {
              nextCues.effects[id as keyof typeof nextCues.effects] = {
                mode: "mute",
                volume: 0,
              }
              itemChanged = true
            }
          }
        }

        updatedItem.audioCues = nextCues
      }

      if (itemChanged) {
        hasChanges = true
        updatedPerQuestion[qId] = updatedItem
      }
    }

    const updatedAudio = { ...extras.audio }
    let audioChanged = false

    for (const [cueId, cueSetting] of Object.entries(updatedAudio.cues)) {
      if (cueSetting.url === item.url) {
        audioChanged = true
        updatedAudio.cues = {
          ...updatedAudio.cues,
          [cueId as keyof typeof updatedAudio.cues]: {
            ...cueSetting,
            source: "default",
            url: undefined,
          },
        }
      }
    }

    const updatedScenes = isQuizExtrasV2(extras)
      ? { ...extras.scenes }
      : undefined
    let scenesChanged = false

    if (updatedScenes) {
      for (const [sId, scene] of Object.entries(updatedScenes)) {
        const nextScene = { ...scene }
        let sChanged = false

        if (
          nextScene.kind === "transition" &&
          nextScene.birthday?.kind === "tribute" &&
          nextScene.birthday.imageUrl === item.url
        ) {
          nextScene.birthday = { ...nextScene.birthday, imageUrl: undefined }
          sChanged = true
        }

        if ("mediaUrl" in nextScene && nextScene.mediaUrl === item.url) {
          if (nextScene.kind === "media") {
            nextScene.mediaUrl = ""
          } else {
            delete (nextScene as { mediaUrl?: string }).mediaUrl
          }

          sChanged = true
        }

        if (nextScene.background?.url === item.url) {
          delete nextScene.background
          sChanged = true
        }

        if (nextScene.audio?.url === item.url) {
          nextScene.audio = {
            mode: "inherit",
            volume: 0.8,
            loop: false,
            effects: nextScene.audio.effects,
          }
          sChanged = true
        }

        if (nextScene.audio?.effects) {
          const effects = { ...nextScene.audio.effects }
          for (const [id, effect] of Object.entries(effects)) {
            if (effect.url === item.url) {
              effects[id as keyof typeof effects] = { mode: "mute", volume: 0 }
              sChanged = true
            }
          }
          nextScene.audio = { ...nextScene.audio, effects }
        }

        if (sChanged) {
          scenesChanged = true
          updatedScenes[sId] = nextScene
        }
      }
    }

    const updatedCatalog = extras.mediaCatalog?.filter(
      (c) => c.url !== item.url && c.name !== item.name,
    )
    const catalogChanged =
      (updatedCatalog?.length ?? 0) !== (extras.mediaCatalog?.length ?? 0)

    if (hasChanges || audioChanged || scenesChanged || catalogChanged) {
      return {
        ...extras,
        perQuestion: updatedPerQuestion,
        audio: updatedAudio,
        ...(isQuizExtrasV2(extras) && updatedScenes
          ? { scenes: updatedScenes }
          : {}),
        ...(updatedCatalog ? { mediaCatalog: updatedCatalog } : {}),
      }
    }
  }

  return extras
}
