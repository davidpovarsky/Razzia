/** A display-only clock: authored scene duration and winner order remain authoritative. */
export interface RecapPlayback {
  key: string
  durationMs: number
  startedAt?: number
  elapsedMs?: number
  paused?: boolean
  repeat?: boolean
}

export interface RecapPager {
  readonly key: string
  readonly page: number
  update(playback: RecapPlayback): void
  pause(): void
  resume(): void
  dispose(): void
}

export function recapElapsedMs(playback: RecapPlayback, now = Date.now()) {
  return Math.max(
    0,
    playback.paused || playback.startedAt === undefined
      ? (playback.elapsedMs ?? 0)
      : now - playback.startedAt,
  )
}

interface RecapPageOptions {
  durationMs: number
  repeat?: boolean
}

export function recapPageAt(
  elapsedMs: number,
  pages: number,
  { durationMs, repeat = false }: RecapPageOptions,
) {
  const count = Math.max(1, Math.floor(pages))
  const page = Math.floor(
    Math.max(0, elapsedMs) / (Math.max(1, durationMs) / count),
  )

  return repeat ? page % count : Math.min(count - 1, page)
}

/**
 * Page boundaries divide the existing scene lifetime, so the caller cannot
 * auto-advance before later pages are shown. No score or scene transition is
 * emitted here. Re-anchoring, pausing and disposal invalidate the old timeout.
 */
export function createRecapPager(
  initial: RecapPlayback,
  pages: number,
  onPage: (page: number) => void,
): RecapPager {
  let playback = initial
  let anchor = Date.now()
  let elapsed = recapElapsedMs(initial, anchor)
  let paused = initial.paused === true
  let active = true
  let page = recapPageAt(elapsed, pages, {
    durationMs: initial.durationMs,
    repeat: initial.repeat,
  })
  let timer: ReturnType<typeof setTimeout> | undefined = undefined
  const cancel = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }
  const currentElapsed = () => elapsed + (paused ? 0 : Date.now() - anchor)
  const schedule = () => {
    cancel()

    if (!active) {
      return
    }

    const current = currentElapsed()
    const nextPage = recapPageAt(current, pages, {
      durationMs: playback.durationMs,
      repeat: playback.repeat,
    })

    if (page !== nextPage) {
      page = nextPage
      onPage(page)
    }

    if (paused || pages <= 1 || (!playback.repeat && page === pages - 1)) {
      return
    }

    const pageMs = Math.max(1, playback.durationMs) / Math.max(1, pages)
    timer = setTimeout(schedule, Math.max(1, pageMs - (current % pageMs)))
  }
  schedule()

  return {
    get key() {
      return initial.key
    },
    get page() {
      return page
    },
    update(next) {
      if (!active || next.key !== initial.key) {
        return
      }

      playback = next
      anchor = Date.now()
      elapsed = recapElapsedMs(next, anchor)
      paused = next.paused === true
      schedule()
    },
    pause() {
      if (!active || paused) {
        return
      }

      elapsed = currentElapsed()
      paused = true
      schedule()
    },
    resume() {
      if (!active || !paused) {
        return
      }

      anchor = Date.now()
      paused = false
      schedule()
    },
    dispose() {
      active = false
      cancel()
    },
  }
}
