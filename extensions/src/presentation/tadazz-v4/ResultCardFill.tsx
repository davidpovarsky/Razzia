/** Full-card, non-interactive result layer. The native result clock owns
 * the transform and verdict classes no second animation or timer lives here.
 * Keep the existing hooks for the editor, preview and authoritative reveal. */
export function ResultCardFill({
  result,
  percentage,
}: {
  result: boolean
  percentage: number
}) {
  const progress = result ? Math.max(0, Math.min(100, percentage)) / 100 : 0

  return (
    <span
      className="result-track tz-result-track"
      data-full-card-result-fill=""
      aria-hidden="true"
      style={{ opacity: result ? 1 : 0 }}
    >
      <span
        className="result-track-fill tz-result-fill"
        style={{
          transform: `scaleX(${progress})`,
          transformOrigin: "left center",
        }}
      />
    </span>
  )
}
