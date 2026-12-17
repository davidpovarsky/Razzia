import { StageFitText } from "../stage-fit-text"

/** The result marker animates independently of the card's answer and score. */
export function AnswerResultBadge({
  label,
  visible,
  retainLabel = false,
}: {
  label: string
  visible: boolean
  retainLabel?: boolean
}) {
  return (
    <span
      className="answer-result-badge"
      data-studio-element="results"
      aria-hidden={!visible}
      style={{
        visibility: visible ? "visible" : "hidden",
        opacity: visible ? 1 : 0,
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m5 12 4.5 4.5L19 7" />
      </svg>
      {(visible || retainLabel) && (
        <StageFitText
          as="span"
          className="answer-result-label"
          text={label}
          minFontSize={16}
        />
      )}
    </span>
  )
}
