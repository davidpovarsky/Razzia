import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import PinInput from "@razzia/web/components/PinInput"
import { checkInviteCode } from "@razzia/web/features/game/queries"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { ApiError } from "@razzia/web/lib/api"
import { useMutation } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { ArrowRight } from "lucide-react"
import { type SubmitEvent, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const CARD_BG =
  "radial-gradient(circle at top right, rgba(56, 27, 101, 0.86) 0%, rgba(33, 16, 56, 0.9) 45%, rgba(26, 16, 45, 0.92) 100%)"

const Room = () => {
  const { updatePlayer } = usePlayerStore()
  const [invitation, setInvitation] = useState("")
  const { pin } = useSearch({ from: "/(auth)" })
  const hasCheckedRef = useRef(false)
  const { t } = useTranslation()

  const { mutate: check, isPending } = useMutation({
    mutationFn: checkInviteCode,
    onSuccess: ({ generatedUsernames }, code) => {
      updatePlayer({ inviteCode: code, generatedUsernames })
    },
    onError: (error) => {
      toast.error(
        t(error instanceof ApiError ? error.key : "errors:route.description"),
      )
    },
  })

  const handleJoin = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    check(invitation.replace(/\s/gu, ""))
  }

  useEffect(() => {
    if (!pin || hasCheckedRef.current) {
      return
    }

    hasCheckedRef.current = true
    check(pin)
  }, [pin, check])

  return (
    <section
      className="w-full max-w-[520px] rounded-[28px] border border-[#b57ff2]/40 p-6 shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-md sm:p-11"
      style={{ background: CARD_BG }}
    >
      <form onSubmit={handleJoin} className="flex flex-col">
        <h1 className="text-[clamp(30px,5vw,44px)] leading-[1.1] font-black tracking-[-0.025em] text-white">
          {t("Join a game", { ns: "tadazzSite", defaultValue: "Join a game" })}
        </h1>
        <p className="mt-5 mb-3 text-sm font-semibold text-[#cfc1db]">
          {t("game:pinLabel")}
        </p>
        <PinInput
          value={invitation}
          onChange={setInvitation}
          className="gap-2 sm:gap-2.5"
          inputClassName="h-14 w-auto min-w-0 rounded-xl border-2 border-[#b57ff2]/35 bg-[#120a24]/90 p-0 text-center text-2xl font-extrabold text-white transition focus:border-[#e7ff37] focus:ring-2 focus:ring-[#e7ff37]/30 sm:h-16"
        />
        <TadazzButton
          variant="unstyled"
          classNameContent="contents"
          type="submit"
          disabled={isPending}
          className="mt-6 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#e7ff37] px-6 text-base font-extrabold text-[#10091e] shadow-[0_10px_28px_rgba(231,255,55,0.2)] transition hover:bg-[#f1ff6e] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#e7ff37] disabled:cursor-wait disabled:opacity-60"
        >
          <span>
            {t("Join game", { ns: "tadazzSite", defaultValue: "Join game" })}
          </span>
          <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
        </TadazzButton>
      </form>
    </section>
  )
}

export default Room
