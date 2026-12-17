import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { getClientId } from "@razzia/web/lib/session"
import { nativeSupportEnd, nativeSupportOwner } from "./native-support-client"
import { useRouterState } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useSiteText } from "../../locales"
import { MessageCircle, X } from "lucide-react"
import { isManagedClientMode } from "@razzia/web/lib/managed-client-session"
import { allowSupportChat, crispChatUrl } from "./support-chat-policy"
import "./support-chat.css"
import { SupportAccess } from "./SupportAccess"

declare global {
  interface ImportMetaEnv {
    readonly VITE_TADAZZ_CRISP_WEBSITE_ID?: string
    readonly VITE_TADAZZ_SUPPORT_CHAT_ENABLED?: string
  }
}

// The Website ID is a public client identifier supplied by the Tadazz owner.
const productionSite = ["tadazz.com", "www.tadazz.com"].includes(
  window.location.hostname,
)
const websiteId =
  import.meta.env.VITE_TADAZZ_CRISP_WEBSITE_ID ??
  (productionSite ? "1fd2a6d8-82de-4d91-a0aa-8fe14d51a81d" : undefined)
const setting = import.meta.env.VITE_TADAZZ_SUPPORT_CHAT_ENABLED
const enabled = setting === undefined ? productionSite : setting === "true"

const NativeSupportChat = lazy(() => import("./NativeSupportChat"))
const nativeEnabled =
  import.meta.env.VITE_TADAZZ_AI_SUPPORT_ENABLED === "true" &&
  import.meta.env.VITE_TADAZZ_NATIVE_SUPPORT_ENABLED === "true"

function SupportPanel({
  url,
  docked,
}: {
  url: string | null
  docked: boolean
}) {
  const t = useSiteText()
  const [open, setOpen] = useState(false)
  const [nativeGame, setNativeGame] = useState<string | null>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const close = () => {
    setOpen(false)
    launcher.current?.focus()
  }

  useEffect(() => {
    if (!open) {
      return
    }

    closeButton.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
        launcher.current?.focus()
      }
    }
    document.addEventListener("keydown", onKeyDown)

    return () => document.removeEventListener("keydown", onKeyDown)
  }, [open])

  const renderConversation = () => {
    if (nativeEnabled && nativeGame) {
      return (
        <Suspense fallback={<p role="status">{t("Tadazz Support")}</p>}>
          <NativeSupportChat
            key={`${getClientId()}:${nativeGame}`}
            gameId={nativeGame}
            onHuman={() => setNativeGame(null)}
          />
        </Suspense>
      )
    }

    return url ? (
      <iframe
        src={url}
        title={t("Live support chat")}
        allow="microphone 'none'; camera 'none'; geolocation 'none'"
        referrerPolicy="no-referrer"
      />
    ) : null
  }

  return (
    <aside
      className="tadazz-support"
      data-docked={docked && !open ? "" : undefined}
      aria-label={t("Tadazz Support")}
    >
      {open && (
        <section
          className="tadazz-support-panel"
          id="tadazz-support-panel"
          role="region"
          aria-label={t("Live support chat")}
        >
          <header className="tadazz-support-header">
            <strong>{t("Tadazz Support")}</strong>
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              ref={closeButton}
              type="button"
              onClick={close}
              aria-label={t("Close support chat")}
            >
              <X size={20} aria-hidden="true" />
            </TadazzButton>
          </header>
          <SupportAccess
            onNativeGame={nativeEnabled ? setNativeGame : undefined}
            onGameChange={async () => {
              if (nativeGame) {
                await nativeSupportEnd(
                  nativeGame,
                  AbortSignal.timeout(10000),
                  nativeSupportOwner(),
                )
              }

              setNativeGame(null)
            }}
          />
          {renderConversation()}
          <footer className="tadazz-support-footer">
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {t("Open chat separately")}
              </a>
            )}
            <a href="mailto:hello@tadazz.com">{t("Email us")}</a>
          </footer>
        </section>
      )}
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        ref={launcher}
        className="tadazz-support-launcher"
        type="button"
        aria-label={t(open ? "Close support chat" : "Open live support chat")}
        aria-expanded={open}
        aria-controls={open ? "tadazz-support-panel" : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? (
          <X size={24} aria-hidden="true" />
        ) : (
          <MessageCircle size={24} aria-hidden="true" />
        )}
        {!docked && <span>{t("Support")}</span>}
      </TadazzButton>
    </aside>
  )
}

/** The provider is isolated in a cross-origin iframe, mounted only on a click. */
export function SupportChat() {
  const location = useRouterState({ select: (state) => state.location })
  const { i18n } = useTranslation("tadazzSite")
  const [fullscreen, setFullscreen] = useState(() =>
    Boolean(document.fullscreenElement),
  )
  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", update)

    return () => document.removeEventListener("fullscreenchange", update)
  }, [])

  if (
    !enabled ||
    !allowSupportChat({
      pathname: location.pathname,
      search: location.searchStr,
      embedded: window.self !== window.top,
      managedClient: isManagedClientMode(),
      fullscreen,
    })
  ) {
    return null
  }

  const url = crispChatUrl(websiteId, i18n.resolvedLanguage ?? i18n.language)

  const docked =
    /^\/(?:studio\/(?:prepare|create)|manager\/quizz|party\/manager)(?:\/|$)/u.test(
      location.pathname,
    )

  return url || nativeEnabled ? (
    <SupportPanel
      key={location.pathname + location.searchStr}
      url={url}
      docked={docked}
    />
  ) : null
}
