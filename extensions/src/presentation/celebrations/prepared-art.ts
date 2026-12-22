import { useEffect } from "react"
import { prepareStoryImage } from "../tadazz-v4/StoryTurn"

/** Fetches upcoming question art while an opening or round scene is showing.
 * These PNG sets total several megabytes; loading them only when a question
 * arrives painted the page and cards in strips. One file loads at a time so
 * the scene on screen keeps its bandwidth. */
export function usePreparedArt(urls: readonly string[], enabled = true) {
  useEffect(() => {
    if (!enabled) {
      return
    }

    let stopped = false
    void urls.reduce<Promise<void>>(
      (queue, url) =>
        queue.then(() => (stopped ? undefined : prepareStoryImage(url))),
      Promise.resolve(),
    )

    return () => {
      stopped = true
    }
  }, [enabled, urls])
}
