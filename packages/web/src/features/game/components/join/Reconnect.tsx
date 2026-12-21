import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { inviteCodeQuery } from "@razzia/web/features/game/queries"
import { ApiError } from "@razzia/web/lib/api"
import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { StatusCodes } from "http-status-codes"
import { X } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

const clearSavedGame = () => {
  localStorage.removeItem("game_pin")
  localStorage.removeItem("game_id")
}

const Reconnect = () => {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [saved, setSaved] = useState(() => ({
    pin: localStorage.getItem("game_pin"),
    gameId: localStorage.getItem("game_id"),
  }))

  const { data, error, isPending } = useQuery({
    ...inviteCodeQuery(saved.pin ?? ""),
    enabled: Boolean(saved.pin && saved.gameId),
  })

  const errorStatus = error instanceof ApiError ? error.status : null
  // A locked game still exists: a player already seated in it can come back
  const gameExists = Boolean(data) || errorStatus === StatusCodes.FORBIDDEN

  useEffect(() => {
    if (errorStatus === StatusCodes.NOT_FOUND) {
      clearSavedGame()
    }
  }, [errorStatus])

  const handleReconnect = () => {
    if (saved.gameId) {
      navigate({ to: "/party/$gameId", params: { gameId: saved.gameId } })
    }
  }

  const handleDismiss = () => {
    clearSavedGame()
    setSaved({ pin: null, gameId: null })
  }

  if (!saved.pin || !saved.gameId || isPending || !gameExists) {
    return null
  }

  return (
    <section className="relative mt-4 flex w-full max-w-[520px] flex-col gap-3 rounded-[22px] border border-[#b57ff2]/35 bg-[#1a102d]/95 p-5 shadow-[0_16px_45px_rgba(0,0,0,0.35)] sm:p-6">
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        type="button"
        aria-label={t("common:close", { defaultValue: "Close" })}
        className="absolute end-4 top-4 cursor-pointer rounded-full p-1 text-[#cfc1db] transition hover:text-[#e7ff37]"
        onClick={handleDismiss}
      >
        <X className="size-5" />
      </TadazzButton>
      <p className="pe-8 text-base font-semibold text-white">
        {t("game:reconnectTitle")}
      </p>
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        type="button"
        onClick={handleReconnect}
        className="inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full border border-[#e7ff37]/60 bg-transparent px-5 text-sm font-bold text-[#e7ff37] transition hover:bg-[#e7ff37]/10 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#e7ff37]"
      >
        {t("game:reconnect")}
      </TadazzButton>
    </section>
  )
}

export default Reconnect
