import { useLayoutEffect, useRef } from "react"

// Render in the trusted media layer. The sandbox itself sits behind the video.
export function OfficeCanvas({
  title,
  subtitle,
  reverse,
  reducedMotion,
}: {
  title: string
  subtitle: string
  reverse: boolean
  reducedMotion: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = root.current
    const player = node?.parentElement?.querySelector("video")
    if (!node || !player) return
    const [heading, ribbon] = Array.from(node.querySelectorAll("span"))
    const resize = () => {
      const scale = Math.max(
        node.parentElement!.clientWidth / 1920,
        node.parentElement!.clientHeight / 1080,
      )
      node.style.transform = "translate(-50%,-50%) scale(" + scale + ")"
      for (const [label, max] of [
        [heading, 102],
        [ribbon, 42],
      ] as const) {
        label.style.fontSize = max + "px"
        if (label.scrollWidth > label.clientWidth) {
          label.style.fontSize =
            (max * label.clientWidth) / label.scrollWidth + "px"
        }
      }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(node.parentElement!)
    resize()
    let frame = 0
    const paint = () => {
      const t = reverse
        ? player.duration - player.currentTime
        : player.currentTime
      const elapsed = Number.isFinite(t) ? t : 0
      const progress = (start: number, duration: number) =>
        Math.max(0, Math.min(1, (elapsed - start) / duration))
      const amount = reducedMotion ? Number(elapsed >= 2) : progress(1.76, 0.76)
      const edge = amount * 112 - 6
      heading.style.clipPath =
        "polygon(-1% 0," +
        Array.from(
          { length: 25 },
          (_, i) =>
            edge +
            [0, 3, -1, 4, -3, 1, -2][i % 7] +
            "% " +
            (i * 100) / 24 +
            "%",
        ).join(",") +
        ",-1% 100%)"
      ribbon.style.opacity = String(
        reducedMotion ? Number(elapsed >= 2) : progress(2.12, 0.52),
      )
      frame = requestAnimationFrame(paint)
    }
    paint()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [title, subtitle, reverse, reducedMotion])
  return (
    <div
      ref={root}
      data-office-canvas=""
      style={{
        position: "absolute",
        left: "50%",
        top: "50%",
        width: 1920,
        height: 1080,
        transform: "translate(-50%,-50%) scale(0)",
        zIndex: 10,
        pointerEvents: "none",
        fontFamily: 'Georgia, "Times New Roman", serif',
        fontWeight: 700,
        whiteSpace: "nowrap",
        textAlign: "center",
        color: "#412637",
      }}
    >
      <span
        style={{
          position: "absolute",
          left: 280,
          top: 363,
          width: 1290,
          lineHeight: "211px",
        }}
      >
        {title}
      </span>
      <span
        style={{
          position: "absolute",
          left: 450,
          top: 710,
          width: 932,
          lineHeight: "110px",
        }}
      >
        {subtitle}
      </span>
    </div>
  )
}
