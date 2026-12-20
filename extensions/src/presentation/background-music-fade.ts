interface BackgroundBed {
  url: string
  loop: boolean
  startOffsetSeconds: number
  maxDurationMs?: number
  sceneOwned?: boolean
  timed?: boolean
}

/** A looping bed can cross a screen boundary without restarting the recording. */
export function canContinueBackgroundBed(
  current: BackgroundBed,
  next: BackgroundBed,
): boolean {
  return (
    current.url === next.url &&
    current.loop &&
    next.loop &&
    current.startOffsetSeconds === next.startOffsetSeconds &&
    current.maxDurationMs === undefined &&
    next.maxDurationMs === undefined &&
    !current.sceneOwned &&
    !next.sceneOwned &&
    !current.timed &&
    !next.timed
  )
}

/** Apply a clock-based envelope that can be refreshed when the master mix changes. */
export function beginBackgroundFade(
  durationMs: number,
  mix: (progress: number) => void,
  finish: () => void,
) {
  const started = performance.now()
  let active = true
  const cancel = () => {
    active = false
    clearInterval(timer)
  }
  const refresh = () => {
    if (!active) {
      return
    }

    const progress = Math.min(1, (performance.now() - started) / durationMs)
    mix(progress)

    if (progress === 1) {
      cancel()
      finish()
    }
  }
  const timer = setInterval(refresh, 25)

  return { cancel, refresh }
}
