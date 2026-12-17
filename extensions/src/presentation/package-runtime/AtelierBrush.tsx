// The theme draws the transparent bristles. Only shield an empty document
// during startup. A ready-to-ready scene change never adds a second wipe.
export function AtelierBrush({
  ready = false,
  reducedMotion = false,
}: {
  ready?: boolean
  reducedMotion?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-atelier-brush={ready ? "clear" : "hold"}
      data-atelier-canvas=""
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 3,
        background: "#f7f4ee",
        opacity: ready ? 0 : 1,
        transition:
          ready && !reducedMotion ? "opacity 260ms ease-out 65ms" : "none",
      }}
    />
  )
}
