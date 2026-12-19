import { ANSWER_TIMER_SECONDS } from "@razzia/common/constants"
import { Button } from "@razzia/extensions/platform-ui"
import Input from "@razzia/web/components/Input"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useHostGameCommand } from "../use-host-game-command"
import SettingRow from "./SettingRow"

export function parseTimerSeconds(value: string, minimum: number) {
  const seconds = Number(value)
  return Number.isInteger(seconds) &&
    seconds >= minimum &&
    seconds <= ANSWER_TIMER_SECONDS.MAX
    ? seconds
    : undefined
}

export function CurrentQuestionTimer({
  gameId,
  epoch,
  questionIndex,
}: {
  gameId: string
  epoch: number
  questionIndex: number
}) {
  const { t } = useTranslation()
  const commands = useHostGameCommand(gameId)
  const [draft, setDraft] = useState("")
  const [applied, setApplied] = useState(false)
  const remainingSeconds = parseTimerSeconds(
    draft,
    ANSWER_TIMER_SECONDS.MIN_REMAINING,
  )
  const enabled = commands.isConnected && !commands.isPending
  const applyCurrent = () => {
    if (!enabled || remainingSeconds === undefined) {
      return
    }
    if (
      commands.sendCommand({
        action: "ADJUST_ANSWER_TIMER",
        payload: { epoch, questionIndex, remainingSeconds },
      })
    ) {
      setApplied(true)
    }
  }
  const feedback =
    applied && commands.error
      ? commands.error === "timeout"
        ? "extensions:host.commandTimeout"
        : commands.error === "disconnected"
          ? "extensions:host.commandDisconnected"
          : "extensions:host.commandRejected"
      : null

  return (
    <>
      <SettingRow label="extensions:answerTimer.currentSeconds">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Input
            type="number"
            variant="sm"
            inputMode="numeric"
            min={ANSWER_TIMER_SECONDS.MIN_REMAINING}
            max={ANSWER_TIMER_SECONDS.MAX}
            step={1}
            value={draft}
            aria-label={t("extensions:answerTimer.currentSeconds")}
            aria-invalid={
              (draft !== "" && remainingSeconds === undefined) || undefined
            }
            className="w-24"
            data-testid="host-current-answer-timer"
            onChange={(event) => {
              setDraft(event.currentTarget.value)
              setApplied(false)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                applyCurrent()
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={!enabled || remainingSeconds === undefined}
            data-testid="host-apply-current-answer-timer"
            onClick={applyCurrent}
          >
            {t("extensions:answerTimer.applyCurrent")}
          </Button>
        </div>
      </SettingRow>
      {feedback && (
        <p role="status" className="text-destructive mt-2 text-sm">
          {t(feedback)}
        </p>
      )}
    </>
  )
}
