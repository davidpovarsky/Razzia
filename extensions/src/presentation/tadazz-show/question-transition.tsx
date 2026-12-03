import type { CSSProperties } from "react"
import "./question-transition.css"

export function TadazzQuestionTransition({
  label,
  paused,
  backdrop,
}: {
  label: string
  paused?: boolean
  backdrop?: { url?: string; fit?: string; position?: string }
}) {
  const style: CSSProperties | undefined = backdrop?.url
    ? {
        backgroundImage: 'url("' + backdrop.url.replaceAll('"', "%22") + '")',
        backgroundSize: backdrop.fit ?? "cover",
        backgroundPosition: backdrop.position ?? "center",
      }
    : undefined

  return (
    <div
      className="tdz-question-transition"
      data-testid="tadazz-screen-prepared"
      data-paused={paused || undefined}
      style={style}
    >
      <div className="tdz-question-transition-title">{label}</div>
    </div>
  )
}
