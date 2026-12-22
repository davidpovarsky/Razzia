import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { useRouterState } from "@tanstack/react-router"
import { Button, Card, PlatformScope } from "@razzia/extensions/platform-ui"
import { FileText, ShieldCheck, X } from "lucide-react"
import {
  ACTIVITY_PREFERENCE_KEY,
  activityPageKey,
  activityPageIdentity,
  activityPageMetadata,
  browserActivity,
  observeActivity,
} from "./browser-telemetry"
import { useActivityText } from "./i18n"
import { browserErrorMetadata } from "./browser-error-metadata"
import { activityPrivacyNotice } from "../marketing/legal-policies.public"
import { SiteLink } from "../shared/SiteLink"
import styles from "./activity-privacy.css?inline"
import {
  ModalLayerPortal,
  type ModalLayerPortalHandle,
} from "../../components/ModalLayerPortal"
import {
  nativeModalLayerServerSnapshot,
  nativeModalLayerSnapshot,
  subscribeNativeModalLayer,
} from "../../components/native-modal-layer"
import { activityNoticeYieldsToPreview } from "./notice-visibility"

const EDITOR_IDLE_MS = 15 * 60_000

export function ActivityPrivacyPreference({
  className = "side-account",
}: { className?: string } = {}) {
  const controller = browserActivity()
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  )
  const state = useSyncExternalStore(subscribe, controller.snapshot)
  const { t } = useActivityText()

  if (!state.enabled && state.consent !== "granted") {
    return null
  }

  return (
    <Button
      variant="ghost"
      className={className}
      onClick={() => window.dispatchEvent(new Event("tadazz:privacy-open"))}
      aria-label={`${t("privacy")}: ${t(state.consent === "granted" ? "consentGranted" : "consentDenied")}`}
    >
      <ShieldCheck size={14} />
      {t("privacy")}
    </Button>
  )
}

/** First-party optional observations, without interference in a live show. */
export function ActivityPrivacy() {
  const controller = browserActivity()
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  )
  const state = useSyncExternalStore(subscribe, controller.snapshot)
  const { t, dir } = useActivityText()
  const noticeLanguage = dir === "rtl" ? "he" : "en"
  const notice = activityPrivacyNotice[noticeLanguage]
  const pathname = useRouterState({
    select: (routerState) => routerState.location.pathname,
  })
  const search = useRouterState({
    select: (routerState) => routerState.location.searchStr,
  })
  const [open, setOpen] = useState(false)
  const modalLayer = useSyncExternalStore(
    subscribeNativeModalLayer,
    nativeModalLayerSnapshot,
    nativeModalLayerServerSnapshot,
  )
  const privacyPortal = useRef<ModalLayerPortalHandle>(null)
  const lastPage = useRef<string | null>(null)
  const page = activityPageKey(pathname, search)
  const liveStage =
    /^\/(?:manager|party|display|game)(?:\/|$)/u.test(pathname) &&
    page !== "editor"

  useEffect(() => {
    // A redirect can replace this document before its first paint. Only
    // request optional activity settings if the document is still visible.
    const frame = window.requestAnimationFrame(() => {
      void controller.initialize()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [controller])
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener("tadazz:privacy-open", show)

    return () => window.removeEventListener("tadazz:privacy-open", show)
  }, [])
  useEffect(() => {
    const storage = (event: StorageEvent) => {
      if (event.key !== ACTIVITY_PREFERENCE_KEY) {
        return
      }

      void controller.choose(
        event.newValue === "granted" ? "granted" : "denied",
        false,
      )
    }
    window.addEventListener("storage", storage)

    return () => window.removeEventListener("storage", storage)
  }, [controller])
  useEffect(() => {
    if (state.consent !== "granted" || !state.enabled) {
      lastPage.current = null

      return
    }

    const recordPage = () => {
      // Only the allowlisted page label crosses the telemetry boundary.
      const currentPath = window.location.pathname
      const currentSearch = window.location.search
      const identity = activityPageIdentity(currentPath, currentSearch)

      if (lastPage.current === identity) {
        return
      }

      const currentPage = activityPageKey(currentPath, currentSearch)
      const metadata = activityPageMetadata(currentPage, {
        referrer: document.referrer,
        search: currentSearch,
        allowedCampaigns: controller.campaigns(),
      })

      if (!observeActivity("page.viewed", metadata)) {
        return
      }

      lastPage.current = identity

      if (currentPage === "client_access") {
        observeActivity("client.link.opened", metadata)
      }

      void controller.flush()
    }
    recordPage()
    // AccountGateway changes its own steps with history.pushState.
    window.addEventListener("tadazz:activity-route-changed", recordPage)

    return () =>
      window.removeEventListener("tadazz:activity-route-changed", recordPage)
  }, [controller, pathname, search, state.consent, state.enabled])
  useEffect(() => {
    if (state.consent !== "granted" || !state.enabled) {
      return
    }

    let errors = 0,
      windowAt = Date.now()
    const error = (event: Event) => {
      if (Date.now() - windowAt > 60_000) {
        errors = 0
        windowAt = Date.now()
      }

      const previousErrors = errors
      errors += 1

      if (previousErrors >= 5) {
        return
      }

      observeActivity("error.client", browserErrorMetadata(page, event))
    }
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        void controller.flush()
      }
    }
    const checkout = (event: Event) => {
      const provider = (
        event as CustomEvent<{ provider?: unknown } | null | undefined>
      ).detail?.provider

      if (
        provider !== "stripe" &&
        provider !== "creem" &&
        provider !== "paddle"
      ) {
        return
      }

      observeActivity("checkout.opened", { provider, pageKey: "checkout" })
      void controller.flush()
    }
    window.addEventListener("error", error)
    window.addEventListener("unhandledrejection", error)
    window.addEventListener("tadazz:checkout-opened", checkout)
    document.addEventListener("visibilitychange", visibility)

    return () => {
      window.removeEventListener("error", error)
      window.removeEventListener("unhandledrejection", error)
      window.removeEventListener("tadazz:checkout-opened", checkout)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [controller, page, state.consent, state.enabled])
  useEffect(() => {
    if (page !== "editor" || state.consent !== "granted" || !state.enabled) {
      return
    }

    let started = Date.now(),
      lastInteraction = started,
      progress = false,
      reported = false
    const interaction = () => {
      lastInteraction = Date.now()

      if (reported) {
        started = lastInteraction
        reported = false
        progress = false
      }
    }
    const saved = () => {
      progress = true
    }
    // Observe timing only. Never read the key, target, text or edited content.
    window.addEventListener("pointerdown", interaction, { passive: true })
    window.addEventListener("keydown", interaction, { passive: true })
    window.addEventListener("tadazz:editor-progress", saved)
    const timer = window.setInterval(() => {
      if (
        !reported &&
        !progress &&
        Date.now() - lastInteraction >= EDITOR_IDLE_MS
      ) {
        observeActivity("editor.abandoned", {
          durationMs: Date.now() - started,
          idleThresholdMs: EDITOR_IDLE_MS,
          definition: "no_save_or_launch_after_idle",
        })
        reported = true
      }
    }, 30_000)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener("pointerdown", interaction)
      window.removeEventListener("keydown", interaction)
      window.removeEventListener("tadazz:editor-progress", saved)
    }
  }, [page, state.consent, state.enabled])

  if (liveStage || (!state.enabled && state.consent !== "granted")) {
    return null
  }

  if (activityNoticeYieldsToPreview(modalLayer?.dialog, open)) {
    return null
  }

  const expanded = open || state.consent === null

  const hasInlinePreference =
    pathname === "/" || pathname === "/site" || pathname === "/site/"

  if (
    !expanded &&
    (hasInlinePreference || pathname.startsWith("/studio") || page === "editor")
  ) {
    return null
  }

  const hide = () => {
    // Some routes retain the collapsed trigger, so the portal does not unmount.
    privacyPortal.current?.restoreFocus()
    setOpen(false)
  }
  const choose = (value: "granted" | "denied") => {
    hide()
    void controller.choose(value)
  }

  const content = (
    <PlatformScope
      context="platform.studio"
      dir={dir}
      className="activity-privacy-scope"
    >
      <style>{styles}</style>
      {expanded ? (
        <Card
          className="activity-privacy-card"
          role="region"
          aria-label={t("privacy")}
          style={{ maxBlockSize: "calc(100dvh - 28px)", overflowY: "auto" }}
        >
          <header>
            <ShieldCheck size={21} />
            <h2>{t("consentTitle")}</h2>
            {state.consent !== null && (
              <Button variant="ghost" aria-label={t("hide")} onClick={hide}>
                <X size={17} />
              </Button>
            )}
          </header>
          <p>{t("consentText")}</p>
          <p className="activity-privacy-essential">{t("consentEssential")}</p>
          <details lang={noticeLanguage} dir={dir}>
            <summary>
              <FileText size={15} aria-hidden="true" />
              <span>{notice.heading}</span>
            </summary>
            <div
              role="region"
              aria-label={notice.heading}
              tabIndex={0}
              style={{ maxBlockSize: "30dvh", overflowY: "auto" }}
            >
              {notice.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </details>
          <p>
            <SiteLink href="/?view=privacy#legal-privacy-activity-measurement">
              {t("privacyLink")}
            </SiteLink>
          </p>
          {state.failed && <p role="status">{t("consentFailed")}</p>}
          <div className="activity-privacy-actions">
            <Button variant="secondary" onClick={() => choose("denied")}>
              {t(state.consent === "granted" ? "revoke" : "decline")}
            </Button>
            <Button variant="primary" onClick={() => choose("granted")}>
              {t("allow")}
            </Button>
          </div>
        </Card>
      ) : (
        <Button
          className="activity-privacy-trigger"
          variant="secondary"
          onClick={() => setOpen(true)}
          aria-label={`${t("privacy")}: ${t(state.consent === "granted" ? "consentGranted" : "consentDenied")}`}
        >
          <ShieldCheck size={14} />
          {t("privacy")}
        </Button>
      )}
    </PlatformScope>
  )

  return <ModalLayerPortal ref={privacyPortal}>{content}</ModalLayerPortal>
}
