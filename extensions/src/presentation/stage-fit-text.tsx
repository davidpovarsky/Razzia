import { useLayoutEffect, useRef, type CSSProperties } from "react"
import { registerSharedAnswerFont } from "./shared-answer-font"

function readSlot(box: HTMLElement) {
  const css = getComputedStyle(box)

  return {
    max: parseFloat(css.fontSize),
    width:
      box.clientWidth -
      parseFloat(css.paddingLeft) -
      parseFloat(css.paddingRight),
    height:
      box.clientHeight -
      parseFloat(css.paddingTop) -
      parseFloat(css.paddingBottom),
  }
}

/** Empty while the slot has no usable size. */
function slotSignature(box: HTMLElement) {
  const { max, width, height } = readSlot(box)

  return width > 0 && height > 0 && max > 0
    ? `${Math.round(width * 10)}x${Math.round(height * 10)}@${max}`
    : ""
}

/** Set the largest size that fits the slot; returns whether it still overflows. */
export function fitStageText(
  box: HTMLElement,
  child: HTMLElement,
  minFontSize: number,
): boolean {
  const { max } = readSlot(box)
  // Measure at the theme size, never at the size an earlier fit chose. A frame
  // that follows its text would otherwise give a smaller slot on every pass,
  // and the text would keep shrinking on screen.
  child.style.fontSize = `${max}px`
  const { width, height } = readSlot(box)
  const fits = () =>
    child.scrollHeight <= height + 1 && child.scrollWidth <= width + 1

  // Whole words first; a cut word never overflows and so looked like a fit.
  child.style.overflowWrap = "normal"
  child.style.wordBreak = "normal"

  if (fits()) {
    return false
  }

  child.style.fontSize = `${Math.min(minFontSize, max)}px`

  if (child.scrollWidth > width + 1) {
    // Not even the smallest size holds this string in one piece.
    child.style.overflowWrap = "anywhere"
    child.style.fontSize = `${max}px`

    if (fits()) {
      return false
    }
  }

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

  return !fits()
}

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

      const before = slotSignature(box)

      if (!before || (!force && before === lastSignature)) {
        return
      }

      const overflows = fitStageText(box, child, minFontSize)
      // Remember the settled slot, which a frame that follows its text only
      // reaches after the fit.
      lastSignature = slotSignature(box)
      box.dataset.fitOverflow = String(overflows)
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
