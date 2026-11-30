import { useLayoutEffect, useRef, type CSSProperties } from "react"

/** Fit the text inside its reserved stage slot, independent of viewport scaling. */
export function StageFitText({
  as: Tag = "div",
  text,
  className,
  style,
  tabIndex,
}: {
  as?: "div" | "h2"
  text: string
  className: string
  style?: CSSProperties
  tabIndex?: number
}) {
  const frame = useRef<HTMLElement | null>(null)
  const content = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const box = frame.current,
      child = content.current
    if (!box || !child) return
    let stopped = false
    const fit = () => {
      if (stopped) return
      const css = getComputedStyle(box)
      const max = parseFloat(css.fontSize)
      const w =
        box.clientWidth -
        parseFloat(css.paddingLeft) -
        parseFloat(css.paddingRight)
      const h =
        box.clientHeight -
        parseFloat(css.paddingTop) -
        parseFloat(css.paddingBottom)
      if (!(w > 0 && h > 0 && max > 0)) return
      const fits = () =>
        child.scrollHeight <= h + 1 && child.scrollWidth <= w + 1
      child.style.fontSize = max + "px"
      if (!fits()) {
        let low = Math.min(24, max),
          high = max
        for (let i = 0; i < 9; i++) {
          const mid = (low + high) / 2
          child.style.fontSize = mid + "px"
          if (fits()) low = mid
          else high = mid
        }
        child.style.fontSize = low + "px"
      }
      box.dataset.fitOverflow = String(!fits())
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    void document.fonts.ready.then(fit)
    return () => {
      stopped = true
      observer.disconnect()
    }
  }, [text, className, style?.fontSize])
  return (
    <Tag
      ref={(node) => {
        frame.current = node
      }}
      className={className}
      dir="auto"
      style={style}
      tabIndex={tabIndex}
    >
      <span
        ref={content}
        className="stage-fit-text"
        style={{
          display: "block",
          width: "100%",
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
      >
        {text}
      </span>
    </Tag>
  )
}
