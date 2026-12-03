import AnswerNote from "@razzia/web/features/game/components/AnswerNote"
import { useTadazzShellText } from "./useTadazzLabels"

export function TadazzEstimationResultScreen({
  question,
  estimation,
  note,
  isManager,
}: {
  question: string
  note?: string
  isManager?: boolean
  estimation?: {
    target: number
    closestGuess?: number
    median?: number
    guessesCount: number
  }
}) {
  const tx = useTadazzShellText()

  return (
    <div className="tz-x-center" data-testid="tadazz-screen-estimation">
      <div className="tz-x-sub">{question}</div>
      {estimation ? (
        <>
          <div className="tz-x-big">{estimation.target}</div>
          <div style={{ display: "flex", gap: 24 }}>
            {estimation.closestGuess !== undefined && (
              <div className="hover:bg-accent font-display bg-white text-black">
                {tx("closestGuess", "Closest: {{v}}", {
                  v: estimation.closestGuess,
                })}
              </div>
            )}
            {estimation.median !== undefined && (
              <div className="hover:bg-accent font-display bg-white text-black">
                {tx("median", "Median: {{v}}", { v: estimation.median })}
              </div>
            )}
            <div className="hover:bg-accent font-display bg-white text-black">
              {tx("guesses", "{{n}} guesses", { n: estimation.guessesCount })}
            </div>
          </div>
        </>
      ) : (
        <div className="tz-x-headline">
          {tx("noResponses", "No responses recorded yet.")}
        </div>
      )}
      <AnswerNote note={note} isManager={isManager} />
    </div>
  )
}
