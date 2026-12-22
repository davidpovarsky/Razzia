import type { CSSProperties } from "react"
import type { CardBackgroundOverride } from "../../core/card-appearance"
import {
  isAroundTheWorldTheme,
  sentenceCase,
} from "../../core/show-themes/around-the-world"
import { BackgroundTreatmentLayers } from "../background/BackgroundTreatmentLayers"
import { useOptionalShowTheme } from "../show-themes/context"
import "./question-transition.css"

export function TadazzQuestionTransition({
  label,
  paused,
  backdrop,
}: {
  label: string
  paused?: boolean
  backdrop?: Partial<CardBackgroundOverride>
}) {
  const world = isAroundTheWorldTheme(useOptionalShowTheme()?.definition)
  const hasLayers = Boolean(backdrop?.fill ?? backdrop?.treatment)
  const image = backdrop?.url
    ? `url(${JSON.stringify(backdrop.url)})`
    : undefined
  const style: CSSProperties | undefined =
    backdrop?.url || hasLayers
      ? {
          backgroundImage: hasLayers ? "none" : image,
          backgroundSize: backdrop?.fit ?? "cover",
          backgroundPosition: backdrop?.position ?? "center",
          ...(hasLayers ? { overflow: "hidden" } : {}),
        }
      : undefined

  return (
    <div
      className="tdz-question-transition"
      data-testid="tadazz-screen-prepared"
      data-paused={paused || undefined}
      data-world-transition={world || undefined}
      style={style}
    >
      {hasLayers && (
        <BackgroundTreatmentLayers
          url={backdrop?.url}
          fill={backdrop?.fill}
          fit={backdrop?.fit}
          position={backdrop?.position}
          overlayOpacity={backdrop?.overlayOpacity}
          treatment={backdrop?.treatment}
          reducedMotion={paused}
        />
      )}
      <div
        className="tdz-question-transition-title"
        style={hasLayers ? { position: "relative" } : undefined}
      >
        {world ? sentenceCase(label) : label}
      </div>
    </div>
  )
}
