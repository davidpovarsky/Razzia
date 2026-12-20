import { createContext, useId, useLayoutEffect, useRef } from "react"
import screens from "../../core/show-themes/story-screens.json" with { type: "json" }
import { StageFitText } from "../stage-fit-text"
import type { FullShowInput } from "./FullShowScenes"

export const StoryPreviewClock = createContext<
  { elapsedMs: number; paused: boolean } | undefined
>(undefined)

/** The approved blank Creating Worlds cover keeps event copy fully editable. */
export function StoryOpening({ data }: { data: FullShowInput }) {
  const ribbon = useRef<SVGTextElement>(null)
  const id = useId().replaceAll(":", "")
  const subtitle = data.subtitle ?? "Let the story begin"
  useLayoutEffect(() => {
    const el = ribbon.current
    if (!el) {
      return
    }
    el.style.fontSize = "58px"
    const length = el.getComputedTextLength()
    if (length > 646) el.style.fontSize = String((58 * 646) / length) + "px"
  }, [subtitle])
  return (
    <>
      <img className="sb-art" alt="" src={screens[0].url} />
      <div
        data-studio-element="title"
        dir="auto"
        style={{
          position: "absolute",
          left: 565,
          top: 377,
          width: 790,
          height: 180,
        }}
      >
        <StageFitText
          className="sb-copy"
          minFontSize={16}
          style={{
            fontSize: 128,
            color: "#fff2c5",
            textShadow: "0 5px 6px #031332",
            textWrap: "balance",
          }}
          text={data.title ?? "Story Builder"}
        />
      </div>
      {subtitle && (
        <svg
          viewBox="0 0 1920 1080"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
        >
          <defs>
            <path id={id} d="M -340 32 Q 0 -34 340 32" />
          </defs>
          <g transform="translate(960 681)">
            <text
              data-studio-element="subtitle"
              ref={ribbon}
              fill="#102445"
              textAnchor="middle"
              style={{ unicodeBidi: "plaintext" }}
            >
              <textPath href={"#" + id} startOffset="50%">
                {subtitle}
              </textPath>
            </text>
          </g>
        </svg>
      )}
    </>
  )
}
