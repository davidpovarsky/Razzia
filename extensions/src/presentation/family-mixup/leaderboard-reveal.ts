function pageAtIndex<T>(pages: readonly T[], index: number): T | undefined {
  return pages[index]
}

/** Presentation-only choreography. Never changes a player's authoritative score. */
export function familyLeaderboardPages<T>(
  entries: readonly T[],
  page?: number,
) {
  const all = Array.from(
    { length: Math.ceil(entries.length / 4) },
    (_, index) => ({
      index,
      entries: entries.slice(index * 4, index * 4 + 4),
    }),
  )

  if (page === undefined) {
    return all
  }

  const selected = pageAtIndex(
    all,
    Math.max(0, Math.min(all.length - 1, Math.trunc(page))),
  )

  return selected ? [selected] : []
}

/** Fit the complete bottom-to-top reveal inside the seven-second Family card. */
export function familyLeaderboardReveal(rowCounts: readonly number[]) {
  const pageMs = Math.max(
    1,
    Math.min(2300, Math.floor(5600 / Math.max(1, rowCounts.length))),
  )
  const totalMs = pageMs * rowCounts.length
  const pages = rowCounts.map((count, index) => {
    const startMs = (rowCounts.length - 1 - index) * pageMs
    const entryMs = Math.max(1, Math.round(pageMs * 0.23))
    const rollMs = Math.max(1, Math.round(pageMs * 0.34))
    const staggerMs = Math.max(1, Math.round(pageMs * 0.16))
    const rows = Array.from({ length: count }, (_, row) => ({
      delayMs:
        startMs + Math.round(pageMs * 0.065) + (count - 1 - row) * staggerMs,
      entryMs,
      rollMs,
    }))

    return { index, startMs, endMs: startMs + pageMs, rows }
  })

  return { totalMs, pageMs, pages }
}

/** Use the WAAPI-owned clock, including pause/seek/replay, not a second timer. */
export function rollingLeaderboardScore(
  target: number,
  progress: number,
): number {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0

  if (p === 1) {
    return target
  }

  if (p === 0) {
    return 0
  }

  return Math.round(target * p)
}
