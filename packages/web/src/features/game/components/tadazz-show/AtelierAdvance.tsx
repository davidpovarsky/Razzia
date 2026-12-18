// A presentation-only layer. Keep the authenticated frame and media alive
// during a short gap between the host gesture and coherent question content.
export function AtelierAdvance({
  active,
  reducedMotion,
}: {
  active: boolean
  reducedMotion: boolean
}) {
  let transition = "none"

  if (!reducedMotion) {
    transition = active
      ? "mask-position 155ms ease-out, opacity 55ms linear"
      : "opacity 115ms ease-out 32ms, mask-position 0s 150ms"
  }

  return (
    <div
      aria-hidden="true"
      data-atelier-advance={active ? "leaving" : "clear"}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 4,
        opacity: active ? 1 : 0,
        background:
          "radial-gradient(ellipse at 50% 0%,#fff4c6aa,transparent 48%),repeating-linear-gradient(174deg,#fff9eb38 0 1px,transparent 2px 6px),linear-gradient(155deg,#bf8874,#f8d7b5 18%,#fff1dd 44%,#fae3c6 70%,#d29c82)",
        maskImage:
          "linear-gradient(98deg,black 39%,rgba(0,0,0,.95) 42%,rgba(0,0,0,.45) 50%,transparent 60%)",
        maskSize: "250% 100%",
        maskPosition: active ? "0% 0%" : "100% 0%",
        transition,
      }}
    />
  )
}
