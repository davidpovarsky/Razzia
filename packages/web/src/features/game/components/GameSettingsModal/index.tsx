import {
  answerTimerSnapshotSchema,
  lobbyPresentationSchema,
  type LobbyPresentation,
} from "@razzia/extensions/core"
import { useExtensionState } from "@razzia/web/features/game/contexts/extension-state-context"
import LobbyPresentationSettings from "./LobbyPresentationSettings"
import { readPublicLobbyDirectory } from "../tadazz-show/lobby-directory"
import {
  EndOnAllAnsweredSetting,
  RosterGameSettings,
} from "./ExtensionSettings"
import { zodResolver } from "@hookform/resolvers/zod"
import { ANSWER_TIMER_SECONDS } from "@razzia/common/constants"
import type { GameSettings } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import { gameSettingsSchema } from "@razzia/common/validators/game"
import {
  AlertDialog,
  Button,
  DialogPortal,
  hostRules,
} from "@razzia/extensions/platform-ui"
import Input from "@razzia/web/components/Input"
import Tooltip from "@razzia/web/components/Tooltip"
import AutoAdvance from "@razzia/web/features/game/components/GameSettingsModal/AutoAdvance"
import GeneratedUsernames from "@razzia/web/features/game/components/GameSettingsModal/GeneratedUsernames"
import AnswersOnly from "@razzia/web/features/game/components/GameSettingsModal/AnswersOnly"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { updateGameSettings } from "@razzia/web/features/manager/queries"
import { ApiError } from "@razzia/web/lib/api"
import { useMutation } from "@tanstack/react-query"
import { Settings, X } from "lucide-react"
import { Dialog } from "radix-ui"
import { useRef, useState } from "react"
import { FormProvider, useForm } from "react-hook-form"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { CurrentQuestionTimer, parseTimerSeconds } from "./AnswerTimerSettings"
import SettingRow from "./SettingRow"

type SettingsUpdate = Parameters<typeof updateGameSettings>[0]

interface Props {
  onOpenRoster?: () => void
}

const GameSettingsModal = ({ onOpenRoster }: Props) => {
  const manager = useManagerStore()
  const { gameId, updateManager } = manager
  const settings = hostRules(manager)
  const [open, setOpen] = useState(false)
  const [lobbyDraft, setLobbyDraft] = useState<LobbyPresentation>()
  const [timerDraft, setTimerDraft] = useState("")
  const [pendingSettings, setPendingSettings] = useState<SettingsUpdate>()
  const saveButton = useRef<HTMLButtonElement>(null)
  const extensionState = useExtensionState()
  const answerTimer =
    manager.status?.name === STATUS.SELECT_ANSWER &&
    gameId &&
    extensionState?.gameId === gameId
      ? answerTimerSnapshotSchema.safeParse(extensionState.extras.answerTimer)
          .data
      : undefined
  const bulkTimer = parseTimerSeconds(
    timerDraft,
    ANSWER_TIMER_SECONDS.MIN_CONFIGURED,
  )
  const invalidBulkTimer = timerDraft !== "" && bulkTimer === undefined
  const lobbyPolicy = lobbyPresentationSchema.safeParse(
    extensionState?.extras.hostLobbyPresentation,
  ).data
  const lobbyDirectory = readPublicLobbyDirectory(
    extensionState?.extras.lobbyFullShow,
  )
  const { t } = useTranslation()

  const form = useForm<GameSettings>({
    resolver: zodResolver(gameSettingsSchema),
    values: settings,
    resetOptions: { keepDirtyValues: true },
  })

  const { mutate: save, isPending } = useMutation({
    mutationFn: updateGameSettings,
    onSuccess: ({ settings: saved }, request) => {
      if (useManagerStore.getState().gameId !== request.gameId) {
        return
      }
      updateManager({ settings: saved })
      form.reset(saved)
      setOpen(false)
    },
    onError: (error) =>
      toast.error(
        t(error instanceof ApiError ? error.key : "errors:route.description"),
      ),
  })

  const handleOpenChange = (next: boolean) => {
    if (next) {
      form.reset(settings)
      setLobbyDraft(lobbyPolicy)
      setTimerDraft(settings.answerTimerSeconds?.toString() ?? "")
    } else {
      setPendingSettings(undefined)
    }

    setOpen(next)
  }

  const onSubmit = (values: GameSettings) => {
    if (!gameId || invalidBulkTimer) {
      return
    }

    const changed: SettingsUpdate["json"] = Object.fromEntries(
      Object.entries(values).filter(
        ([key, value]) =>
          JSON.stringify(value) !==
          JSON.stringify(settings[key as keyof GameSettings]),
      ),
    )

    if (
      lobbyDraft &&
      JSON.stringify(lobbyDraft) !== JSON.stringify(lobbyPolicy)
    ) {
      const lobby = lobbyPresentationSchema.safeParse(lobbyDraft)

      if (!lobby.success) {
        toast.error(t("extensions:lobbyJoin.invalidPhone"))

        return
      }

      changed.lobbyPresentation = lobby.data
    }

    if (bulkTimer !== undefined && bulkTimer !== settings.answerTimerSeconds) {
      setPendingSettings({
        gameId,
        json: { ...changed, answerTimerSeconds: bulkTimer },
      })
      return
    }

    save({ gameId, json: changed })
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Tooltip content={t("game:settings.title")}>
        <Dialog.Trigger
          aria-label={t("game:settings.title")}
          data-testid="host-settings-open"
          className="flex items-center justify-center rounded-lg bg-black/40 px-2.5 text-white drop-shadow-md hover:bg-black/60"
        >
          <Settings className="size-5" />
        </Dialog.Trigger>
      </Tooltip>

      <DialogPortal legacy>
        <Dialog.Overlay className="data-[state=open]:animate-fade fixed inset-0 z-50 bg-black/40" />

        <Dialog.Content
          aria-describedby={undefined}
          className="bg-background data-[state=open]:animate-fade fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-full max-w-md -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl p-6 shadow-xl"
        >
          <Dialog.Close
            aria-label={t("common:close")}
            className="hover:bg-muted text-muted-foreground hover:text-foreground absolute top-5 right-5 rounded-md p-1"
          >
            <X className="size-5" />
          </Dialog.Close>

          <Dialog.Title className="text-foreground shrink-0 pr-8 text-lg font-semibold">
            {t("game:settings.title")}
          </Dialog.Title>

          <FormProvider {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 overflow-y-auto">
                <GeneratedUsernames />
                <AnswersOnly />
                <EndOnAllAnsweredSetting />
                <SettingRow label="extensions:answerTimer.bulkSeconds">
                  <Input
                    type="number"
                    variant="sm"
                    inputMode="numeric"
                    min={ANSWER_TIMER_SECONDS.MIN_CONFIGURED}
                    max={ANSWER_TIMER_SECONDS.MAX}
                    step={1}
                    value={timerDraft}
                    aria-label={t("extensions:answerTimer.bulkSeconds")}
                    aria-invalid={invalidBulkTimer || undefined}
                    className="w-24"
                    data-testid="host-bulk-answer-timer"
                    onChange={(event) => setTimerDraft(event.currentTarget.value)}
                  />
                </SettingRow>
                {gameId && extensionState && answerTimer && (
                  <CurrentQuestionTimer
                    key={`${gameId}:${extensionState.epoch}:${answerTimer.questionIndex}`}
                    gameId={gameId}
                    epoch={extensionState.epoch}
                    questionIndex={answerTimer.questionIndex}
                  />
                )}
                <AutoAdvance />
                {lobbyDraft && (
                  <LobbyPresentationSettings
                    value={lobbyDraft}
                    onChange={setLobbyDraft}
                    pinRequired={lobbyDirectory?.pinRequired}
                  />
                )}
                <RosterGameSettings
                  onOpenRoster={onOpenRoster}
                  onClose={() => setOpen(false)}
                />
              </div>

              <Button
                type="submit"
                ref={saveButton}
                className="mt-6 shrink-0"
                disabled={!gameId || isPending || invalidBulkTimer}
              >
                {t("common:save")}
              </Button>
            </form>
          </FormProvider>
          <AlertDialog
            open={Boolean(pendingSettings)}
            onOpenChange={(next) => {
              if (!next) setPendingSettings(undefined)
            }}
            title={t("extensions:answerTimer.bulkConfirmTitle")}
            description={t("extensions:answerTimer.bulkConfirmDescription", {
              seconds: pendingSettings?.json.answerTimerSeconds,
            })}
            confirmLabel={t("extensions:answerTimer.applyToAllQuestions")}
            confirmTestId="host-confirm-bulk-answer-timer"
            returnFocusRef={saveButton}
            onConfirm={() => {
              if (
                pendingSettings &&
                pendingSettings.gameId === useManagerStore.getState().gameId
              ) {
                save(pendingSettings)
              }
            }}
          />
        </Dialog.Content>
      </DialogPortal>
    </Dialog.Root>
  )
}

export default GameSettingsModal
