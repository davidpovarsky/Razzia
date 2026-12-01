import {
  TADAZZ_IMAGE_URL,
  TadazzAnimatedBackdrop,
} from "@razzia/extensions/presentation"
import { getBranding, imageFallback } from "@razzia/web/branding"
import LanguageSwitcher from "@razzia/web/components/LanguageSwitcher"
import ManagerAuthBackground from "@razzia/web/features/manager/components/ManagerAuthBackground"
import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { useTranslation } from "react-i18next"
import { z } from "zod"

const searchSchema = z.object({
  pin: z.coerce.string().optional(),
})

const marketingLogo = "/tadazz-design-reference/marketing-logo.webp"
const fallbackLogo = "/tadazz-show/v4/tadazz-brand-logo.png"

const JOIN_BACKDROP_STATE = {
  source: "tadazz" as const,
  url: TADAZZ_IMAGE_URL,
  animate: true,
  intensity: 1,
  fit: "cover" as const,
  position: "center" as const,
  overlayOpacity: 0,
}

const AuthLayout = () => {
  const { t } = useTranslation()
  const isManager = useRouterState({
    select: (state) => state.location.pathname.startsWith("/manager"),
  })

  if (isManager) {
    return (
      <ManagerAuthBackground>
        <Outlet />
      </ManagerAuthBackground>
    )
  }

  const branding = getBranding()
  const logo = branding?.logo ?? marketingLogo
  const appName = branding?.appName ?? "Tadazz"

  return (
    <div
      className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-[#10091e] text-white"
      data-testid="tadazz-player-join-shell"
    >
      <div className="pointer-events-none fixed inset-0 -z-20 overflow-hidden">
        <TadazzAnimatedBackdrop state={JOIN_BACKDROP_STATE} />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-[#10091e]/35"
      />

      <header className="relative z-10 mx-auto flex w-full max-w-[1240px] items-center justify-between gap-4 px-5 py-5 sm:px-[26px]">
        <a
          href="/"
          aria-label={t("Home", { ns: "tadazzSite", defaultValue: "Home" })}
          className="inline-flex items-center rounded-lg focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#e7ff37]"
        >
          <img
            src={logo}
            onError={imageFallback(fallbackLogo)}
            alt={appName}
            className="block h-auto w-[132px] max-w-[38vw] sm:w-[152px]"
          />
        </a>

        <div className="flex items-center gap-3 sm:gap-4">
          <a
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#ddd2ee] no-underline transition hover:text-[#e7ff37] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#e7ff37]"
          >
            <ArrowLeft
              size={16}
              className="rtl:rotate-180"
              aria-hidden="true"
            />
            <span className="hidden sm:inline">
              {t("Back to website", {
                ns: "tadazzSite",
                defaultValue: "Back to website",
              })}
            </span>
          </a>
          <LanguageSwitcher
            triggerClassName="rounded-full border-[#b57ff2]/35 bg-[#1b1031]/90 px-3 py-1.5 text-[#eee7f7] shadow-none hover:border-[#e7ff37]/60 hover:text-white"
            iconClassName="text-[#cfc1db]"
          />
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 pt-4 pb-16 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}

export const Route = createFileRoute("/(auth)")({
  component: AuthLayout,
  validateSearch: searchSchema,
})
