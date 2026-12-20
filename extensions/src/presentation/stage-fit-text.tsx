import { useLayoutEffect, useRef, type CSSProperties } from "react"
import { registerSharedAnswerFont } from "./shared-answer-font"

/** Fit the text inside its reserved stage slot, independent of viewport scaling. */
export function StageFitText({
  as: Tag = "div",
  text,
  className,
  style,
  tabIndex,
  testId,
  minFontSize = 24,
  sharedAnswer,
}: {
  as?: "div" | "h2" | "span" | "p"
  text: string
  className: string
  style?: CSSProperties
  tabIndex?: number
  testId?: string
  /** Logical stage pixels; answer captions may use smaller sizes for long copy. */
  minFontSize?: number
  sharedAnswer?: true | "flow"
}) {
  const frame = useRef<HTMLElement | null>(null)
  const content = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const box = frame.current,
      child = content.current

    if (!box || !child) {
      return
    }

    const group =
      sharedAnswer && box.closest<HTMLElement>("[data-stage-answer-group]")
    if (group) {
      return registerSharedAnswerFont(group, {
        frame: box,
        content: child,
        flow: sharedAnswer === "flow",
      })
    }

    let stopped = false
    let rafId = 0
    let lastSignature = ""
    const fit = (force = false) => {
      if (stopped) {
        return
      }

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

      if (!(w > 0 && h > 0 && max > 0)) {
        return
      }

      const signature = `${Math.round(w * 10)}x${Math.round(h * 10)}@${max}`

      if (!force && signature === lastSignature) {
        return
      }

      lastSignature = signature
      const fits = () =>
        child.scrollHeight <= h + 1 && child.scrollWidth <= w + 1
      child.style.fontSize = `${max}px`

      if (!fits()) {
        let low = Math.min(minFontSize, max),
          high = max
        for (let i = 0; i < 9; i += 1) {
          const mid = (low + high) / 2
          child.style.fontSize = `${mid}px`

          if (fits()) {
            low = mid
          } else {
            high = mid
          }
        }
        child.style.fontSize = `${low}px`
      }

      box.dataset.fitOverflow = String(!fits())
    }
    const scheduleFit = () => {
      if (stopped || rafId) {
        return
      }

      rafId = requestAnimationFrame(() => {
        rafId = 0
        fit()
      })
    }
    const forceFit = () => fit(true)
    fit(true)
    const observer = new ResizeObserver(scheduleFit)
    observer.observe(box)
    void document.fonts.ready.then(forceFit)
    document.fonts.addEventListener("loadingdone", forceFit)

    return () => {
      stopped = true

      if (rafId) {
        cancelAnimationFrame(rafId)
      }

      observer.disconnect()
      document.fonts.removeEventListener("loadingdone", forceFit)
    }
  }, [text, className, style?.fontSize, minFontSize, sharedAnswer])

  return (
    <Tag
      ref={(node) => {
        frame.current = node
      }}
      className={className}
      dir="auto"
      style={style}
      tabIndex={tabIndex}
      data-testid={testId}
    >
      <span
        ref={content}
        className="stage-fit-text"
        data-stage-answer-copy={sharedAnswer ? "" : undefined}
        style={{
          display: "block",
          width: "100%",
          minWidth: 0,
          flexShrink: 0,
          // Tight theme line heights can leave font ascenders outside the line box.
          // Reserve their ink before measuring so a fitted label is never clipped.
          paddingBlock: "0.1em",
          boxSizing: "border-box",
          overflowWrap: "anywhere",
        }}
      >
        {text}
      </span>
    </Tag>
  )
}
