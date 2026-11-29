import { useState } from "react"
import type { TadazzV4Answer } from "./tadazz-v4/types"

/** An image grid is valid only when every answer has a usable image. */
export function useAnswerImageLayout(answers: readonly TadazzV4Answer[]) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const allImages =
    answers.length > 0 &&
    answers.every((a) => a.imageUrl && !failed.has(a.imageUrl))
  const fail = (url?: string | null) => {
    if (url)
      setFailed((current) =>
        current.has(url) ? current : new Set([...current, url]),
      )
  }
  return { allImages, fail }
}
