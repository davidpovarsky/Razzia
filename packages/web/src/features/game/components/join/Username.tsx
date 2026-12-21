import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { STATUS } from "@razzia/common/types/game/status"
import { joinGame } from "@razzia/web/features/game/queries"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { createStatus } from "@razzia/web/features/game/utils/createStatus"
import { ApiError } from "@razzia/web/lib/api"
import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { StatusCodes } from "http-status-codes"
import { ArrowRight } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const CARD_BG =
  "radial-gradient(circle at top right, rgba(56, 27, 101, 0.86) 0%, rgba(33, 16, 56, 0.9) 45%, rgba(26, 16, 45, 0.92) 100%)"

const Username = () => {
  const { inviteCode, generatedUsernames, updatePlayer } = usePlayerStore()
  const navigate = useNavigate()
  const [username, setUsername] = useState("")
  const { t } = useTranslation()

  const { mutate: join, isPending } = useMutation({
    mutationFn: joinGame,
    onSuccess: ({ gameId, ticket, username: name }) => {
      localStorage.setItem("game_id", gameId)

      if (inviteCode) {
        localStorage.setItem("game_pin", inviteCode)
      }

      updatePlayer({
        gameId,
        joinTicket: ticket,
        player: name ? { username: name, points: 0 } : null,
        status: createStatus(STATUS.WAIT, { text: "game:waitingForPlayers" }),
      })
      navigate({ to: "/party/$gameId", params: { gameId } })
    },
    onError: (error) => {
      toast.error(
        t(error instanceof ApiError ? error.key : "errors:route.description"),
      )

      if (error instanceof ApiError && error.status === StatusCodes.NOT_FOUND) {
        updatePlayer({ inviteCode: null, generatedUsernames: false })
      }
    },
  })

  const handleLogin = () => {
    if (!inviteCode) {
      return
    }

    join({
      inviteCode,
      username: generatedUsernames ? undefined : username,
    })
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      handleLogin()
    }
  }

  if (generatedUsernames) {
    return (
      <section
        className="w-full max-w-[520px] rounded-[28px] border border-[#b57ff2]/40 p-6 shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-md sm:p-11"
        style={{ background: CARD_BG }}
      >
        <p className="mb-6 text-center text-lg font-semibold text-white">
          {t("game:generatedUsernameNotice")}
        </p>
        <TadazzButton
          variant="unstyled"
          classNameContent="contents"
          type="button"
          onClick={handleLogin}
          disabled={isPending}
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#e7ff37] px-6 text-base font-extrabold text-[#10091e] shadow-[0_10px_28px_rgba(231,255,55,0.2)] transition hover:bg-[#f1ff6e] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#e7ff37] disabled:cursor-wait disabled:opacity-60"
        >
          <span>{t("common:submit")}</span>
          <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
        </TadazzButton>
      </section>
    )
  }

  return (
    <section
      className="w-full max-w-[520px] rounded-[28px] border border-[#b57ff2]/40 p-6 shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-md sm:p-11"
      style={{ background: CARD_BG }}
    >
      <h1 className="text-[clamp(28px,5vw,40px)] leading-[1.1] font-black tracking-[-0.025em] text-white">
        {t("Join a game", { ns: "tadazzSite", defaultValue: "Join a game" })}
      </h1>
      <input
        type="text"
        value={username}
        className="mt-6 h-13 w-full rounded-xl border-2 border-[#b57ff2]/35 bg-[#120a24]/90 px-4 text-center text-lg font-semibold text-white transition outline-none placeholder:text-[#ab9abf] focus:border-[#e7ff37] focus:ring-2 focus:ring-[#e7ff37]/30"
        onChange={(e) => setUsername(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t("game:usernamePlaceholder")}
      />
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        type="button"
        className="mt-5 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#e7ff37] px-6 text-base font-extrabold text-[#10091e] shadow-[0_10px_28px_rgba(231,255,55,0.2)] transition hover:bg-[#f1ff6e] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#e7ff37] disabled:cursor-wait disabled:opacity-60"
        onClick={handleLogin}
        disabled={isPending}
      >
        <span>{t("common:submit")}</span>
        <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
      </TadazzButton>
    </section>
  )
}

export default Username
