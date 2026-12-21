import { useEffect, useState } from "react"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"
import { resultRevealReady } from "./result-playback-clock"
import { useServerClockOffset } from "./use-server-clock-offset"

/** No local timeout can release correctness while the server result clock is paused. */
export function useResultRevealReady(
  state: ExtensionStateEnvelope | null | undefined,
  active = true,
  knownServerOffset?: number,
) {
  const sampledOffset = useServerClockOffset(knownServerOffset === undefined)
  const offset = knownServerOffset ?? sampledOffset
  const [, render] = useState(0)
  useEffect(() => {
    if (!active || resultRevealReady(state, offset) || state?.pause?.paused) {
      return
    }

    let raf = 0
    const tick = () => {
      render((revision) => revision + 1)

      if (!resultRevealReady(state, offset)) {
        raf = requestAnimationFrame(tick)
      }
    }
    raf = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(raf)
  }, [state, active, offset])
  // Read the current snapshot during render as well: a new question must never
  // paint the preceding question's ready state before an effect has reset it.

  return active && resultRevealReady(state, offset)
}
