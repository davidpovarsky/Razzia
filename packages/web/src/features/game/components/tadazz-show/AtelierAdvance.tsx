// Signal Next with a narrow highlight over the still-visible outgoing art.
export function AtelierAdvance({
  active,
  reducedMotion,
}: {
  active: boolean
  reducedMotion: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-atelier-advance={active ? "leaving" : "clear"}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 4,
        opacity: active && !reducedMotion ? 1 : 0,
        background:
          "linear-gradient(105deg,transparent 44%,#ffd78b21 49%,#fff8c531 50%,transparent 56%)",
        backgroundSize: "250% 100%",
        backgroundPosition: active ? "0% 0%" : "100% 0%",
        transition:
          active && !reducedMotion
            ? "background-position 460ms ease-out"
            : "none",
      }}
    />
  )
}
