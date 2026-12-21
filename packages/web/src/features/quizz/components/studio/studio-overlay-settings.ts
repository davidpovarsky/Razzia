/** Convert the numeric percent field to the existing bounded opacity value. */
export function overlayOpacityFromPercent(percent: number): number {
  const value = Number.isFinite(percent) ? percent : 100
  const boundedPercent = Math.max(0, Math.min(100, value))

  return Number((boundedPercent / 100).toFixed(2))
}
