import type { Question } from "@razzia/common/types/game"
import { collectQuizMediaReferences } from "../core/card-media-references"
import { ownedMediaPath } from "../core/owned-media-reference"
import { collectThemeExtrasMedia } from "../core/show-themes/media"
import type { AnyQuizExtras } from "../core/index"

export function collectEditorMediaUrls(
  questions: ReadonlyArray<Pick<Question, "media">>,
  extras: AnyQuizExtras | null,
): Set<string> {
  const references = collectQuizMediaReferences({
    id: extras?.quizId ?? "",
    quizz: { questions: [...questions] },
    extras,
  })
  // Theme history remains selectable in the editor, including archived overrides.
  const urls = new Set(extras ? collectThemeExtrasMedia(extras) : [])
  for (const reference of references) {
    urls.add(reference.url)
  }
  for (const url of urls) {
    const asset = ownedMediaPath(url)

    if (asset) {
      urls.add(asset)
    }
  }

  return urls
}
