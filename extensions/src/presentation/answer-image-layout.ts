import { useState } from "react"
import type { TadazzV4Answer } from "./tadazz-v4/types"

/** Keep each authored image visible beside text-only or failed-image answers. */
export function useAnswerImageLayout(answers: readonly TadazzV4Answer[]) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const hasImage = (answer: TadazzV4Answer) =>
    answer.display !== "text" &&
    Boolean(answer.imageUrl && !failed.has(answer.imageUrl))
  const allImages = answers.length > 0 && answers.every(hasImage)
  const hasImages = answers.some(hasImage)
  const fail = (url?: string | null) => {
    if (url) {
      setFailed((current) =>
        current.has(url) ? current : new Set([...current, url]),
      )
    }
  }

  return { allImages, hasImages, hasImage, fail }
}
