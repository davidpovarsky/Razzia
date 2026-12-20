import { big12Art } from "../../core/big12-scene"

export function Big12ChoiceMark({ digit }: { digit: number }) {
  const src = big12Art.balloons[(digit - 1) % big12Art.balloons.length]

  return (
    <span className="big12-choice-mark" dir="ltr">
      <span className="big12-balloon">
        <img src={src} alt="" draggable={false} />
        <span>{digit}</span>
      </span>
      <span className="big12-rosette" aria-hidden="true">
        <img src={big12Art.rosette} alt="" draggable={false} />
        <span>{digit}</span>
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="m5 12 4.5 4.5L19 7" />
        </svg>
      </span>
    </span>
  )
}
