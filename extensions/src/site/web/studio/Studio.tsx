import { SiteLink } from "../shared/SiteLink"
import { SiteButton } from "../shared/SiteButton"
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import studio from "../../../../site-assets/studio.css?inline"
import { StudioLoading } from "./StudioLoading"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter, useRouterState } from "@tanstack/react-router"
import {
  Activity,
  CalendarDays,
  HelpCircle,
  House,
  List,
  Menu,
  Plus,
  Palette,
  Search,
  Settings2,
  Store,
  UserRound,
  Users,
  Wrench,
  X,
} from "lucide-react"
import {
  ensureSession,
  getClientId,
  getToken,
  isExpired,
  markExplicitLogout,
} from "@razzia/web/lib/session"
import { socketClient } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { ReferenceCanvas } from "../shared/ReferenceCanvas"
import { SiteDialog } from "../shared/Dialog"
import { corrections } from "../../themes/corrections"
import { studioStyle } from "../../themes/studio"
import { sitePlatformStyle } from "../../themes/platform"
import {
  currentAccount,
  hasManagerSession,
  siteKey,
  siteRequest,
  type Account,
} from "../../adapters/client"
import { useSiteText } from "../../locales"
import { useTranslation } from "react-i18next"
import { themeCatalogText } from "@razzia/web/features/quizz/components/studio/theme-catalog-copy"
import { useManagedClientText } from "../../locales/clients"
import { AccountPanel } from "./AccountPanel"
import { GamePoster } from "./GamePoster"
import { GamePreviewSurface } from "../../components/game-preview/game-preview-surface"
import { CreateGame } from "./CreateGame"
import { recentStudioGames } from "./recent-games"
import type { QuizMeta } from "./MyGames"
import type { ResultMeta } from "./Events"
import { browserConsentLoginHandoff } from "../../../components/oauth-consent/login-handoff"
import { InlineGamePreviewBoundary } from "../../components/game-preview/boundary"
import { createAccountPreviewProvider } from "../../components/game-preview/account-provider"
import { createPublicPreviewProvider } from "../../components/game-preview/public-provider"
import { useActivityAccess } from "../activity/activity-api"
import { useActivityText } from "../activity/i18n"
import { ActivityPrivacyPreference } from "../activity/ActivityPrivacy"

const ActivityIntelligence = lazy(() =>
  import("../activity/ActivityIntelligence").then((module) => ({
    default: module.ActivityIntelligence,
  })),
)

const StudioPublicGallery = lazy(() =>
  import("./StudioPublicGallery").then((module) => ({
    default: module.StudioPublicGallery,
  })),
)
const LegacyTools = lazy(() => import("./LegacyTools"))
const OAuthConsentPage = lazy(() =>
  import("../../../components/oauth-consent/OAuthConsentPage").then(
    (module) => ({ default: module.OAuthConsentPage }),
  ),
)
const NativeSaveConsentPage = lazy(() =>
  import("../../../components/native-save-consent/NativeSaveConsentPage").then(
    (module) => ({ default: module.NativeSaveConsentPage }),
  ),
)
const StudioThemeBuilder = lazy(() =>
  import("../../../components/theme-builder/StudioThemeBuilder").then(
    (module) => ({ default: module.StudioThemeBuilder }),
  ),
)
const StudioThemes = lazy(() =>
  import("./StudioThemes").then((module) => ({ default: module.StudioThemes })),
)
const MyGames = lazy(() =>
  import("./MyGames").then((module) => ({ default: module.MyGames })),
)
const ManagedClients = lazy(() =>
  import("./ManagedClients").then((module) => ({
    default: module.ManagedClients,
  })),
)
const Events = lazy(() =>
  import("./Events").then((module) => ({ default: module.Events })),
)
const Prepare = lazy(() =>
  import("./Events").then((module) => ({ default: module.Prepare })),
)

const navigation = [
  ["dashboard", "Dashboard", House],
  ["games", "My Games", List],
  ["themes", "Game themes", Palette],
  ["explore", "Ready-made games", Store],
  ["events", "Past events", CalendarDays],
  ["clients", "Client accounts", Users],
  ["account", "Account & licences", Settings2],
  ["activity", "Activity Intelligence", Activity],
] as const
const studioPath = (section: string) =>
  section === "dashboard" ? "/studio" : `/studio/${section}`

// Capabilities arrive as JSON; retain the runtime role check at this boundary.
function isActivityAdministrator(role: unknown): boolean {
  return role === "activity_admin"
}

export function Studio() {
  const t = useSiteText()
  const router = useRouter()
  const path = useRouterState({ select: (state) => state.location.pathname })
  const search = useRouterState({ select: (state) => state.location.searchStr })
  const hash = useRouterState({ select: (state) => state.location.hash })
  const queryClient = useQueryClient()
  const [sessionRevision, setSessionRevision] = useState(0)
  const [renewalFailed, setRenewalFailed] = useState(false)
  const local = hasManagerSession()
  const profile = useQuery({
    queryKey: siteKey(getClientId(), "profile"),
    queryFn: ({ signal }) => currentAccount(signal),
    enabled: local,
    retry: false,
    staleTime: 30000,
    refetchOnMount: true,
    refetchOnWindowFocus: "always",
  })
  useEffect(() => {
    let active = true
    const redirectToLogin = () => {
      // The previous route can still be mounted during the login transition.
      if (path === "/login" || window.location.pathname === "/login") {
        return
      }

      browserConsentLoginHandoff().capture({
        pathname: path,
        searchStr: search,
        hash,
      })
      void queryClient.cancelQueries().then(() => {
        if (!active) {
          return
        }

        queryClient.clear()
        void router.navigate({
          to: "/login",
          search: () => ({ returnTo: `${path}${search}` }),
          replace: true,
        })
      })
    }
    const unauthorized =
      profile.isError &&
      "status" in profile.error &&
      profile.error.status === 401

    if (unauthorized || (!local && (!getToken() || !isExpired()))) {
      redirectToLogin()
    } else if (!local && profile.isError) {
      // The profile request already tried renewal. Keep its failure retryable.
      setRenewalFailed(true)
    } else if (!local) {
      setRenewalFailed(false)
      // Keep account content hidden until the existing session renewal settles.
      // A transient failure is retryable; it is not proof of a rejected owner.
      void ensureSession()
        .then(() => {
          if (!active) {
            return
          }

          if (!hasManagerSession()) {
            redirectToLogin()

            return
          }

          setSessionRevision((revision) => revision + 1)
        })
        .catch(() => {
          if (active) {
            setRenewalFailed(true)
          }
        })
    }

    return () => {
      active = false
    }
  }, [
    local,
    profile.isError,
    profile.error,
    queryClient,
    router,
    path,
    search,
    hash,
    sessionRevision,
  ])

  if (!local && !renewalFailed) {
    return <StudioLoading />
  }

  if (!local || profile.isError) {
    return (
      <ReferenceCanvas variant="studio" styles={studio}>
        <div className="empty" role="alert">
          <p>{t("Account service is unavailable.")}</p>
          <SiteButton
            className="btn primary"
            onClick={() => void profile.refetch()}
          >
            {t("Retry")}
          </SiteButton>
          <SiteLink className="btn ghost" href="/login">
            {t("Log in")}
          </SiteLink>
        </div>
      </ReferenceCanvas>
    )
  }

  if (profile.isPending) {
    return <StudioLoading />
  }

  if (path === "/studio/legacy") {
    return (
      <Suspense fallback={<StudioLoading />}>
        <LegacyTools />
      </Suspense>
    )
  }

  if (path === "/studio/theme-builder") {
    return (
      <Suspense fallback={<StudioLoading />}>
        <StudioThemeBuilder key={profile.data.id} accountId={profile.data.id} />
      </Suspense>
    )
  }

  if (path === "/studio/oauth-consent") {
    return (
      <Suspense fallback={<StudioLoading />}>
        <OAuthConsentPage
          key={profile.data.id}
          account={profile.data}
          search={search}
          issuerBasePath={
            (import.meta.env.VITE_TADAZZ_OAUTH_ISSUER_PATH as
              string | undefined) ?? ""
          }
        />
      </Suspense>
    )
  }

  if (
    import.meta.env.VITE_TADAZZ_NATIVE_CONSENT_ENABLED === "true" &&
    (path === "/studio/native-save-consent" ||
      path.startsWith("/studio/native-save-consent/"))
  ) {
    return (
      <Suspense fallback={<StudioLoading />}>
        <NativeSaveConsentPage
          key={`${profile.data.id}:${path}:${search}:${hash}`}
          account={profile.data}
          issuerBasePath={
            (import.meta.env.VITE_TADAZZ_OAUTH_ISSUER_PATH as
              string | undefined) ?? ""
          }
          pathname={path}
          search={search}
          hash={hash}
        />
      </Suspense>
    )
  }

  return <StudioWorkspace key={profile.data.id} account={profile.data} />
}

function StudioWorkspace({ account }: { account: Account }) {
  const name = account.displayName?.trim()
  const displayName = name && !name.includes("@") ? name : ""
  const initials = displayName
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase()
  const { i18n } = useTranslation()
  const previewProvider = useMemo(
    () => createAccountPreviewProvider(account.id),
    [account.id],
  )
  const publicPreviewProvider = useMemo(createPublicPreviewProvider, [])
  const t = useSiteText()
  const clientText = useManagedClientText()
  const { t: activityText } = useActivityText()
  const activityAccess = useActivityAccess(account.id)
  const visibleNavigation = navigation.filter(
    ([id]) =>
      id !== "activity" ||
      (activityAccess.isSuccess &&
        activityAccess.data.enabled &&
        isActivityAdministrator(activityAccess.data.role)),
  )
  const queryClient = useQueryClient()
  const path = useRouterState({ select: (state) => state.location.pathname })
  const requestedQuizId = useRouterState({
    select: (state) =>
      new URLSearchParams(state.location.searchStr).get("quiz") ?? "",
  })
  const requested = path.split("/").filter(Boolean).at(1) ?? "dashboard"
  const section = [
    ...navigation.map(([id]) => id),
    "prepare",
    "create",
  ].includes(requested)
    ? requested
    : "dashboard"
  const [search, setSearch] = useState("")
  const [menu, setMenu] = useState(false)
  const [compactNavigation, setCompactNavigation] = useState(
    () => window.matchMedia("(max-width: 760px)").matches,
  )
  const navigationRef = useRef<HTMLElement>(null)
  const navigationToggleRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)")
    const update = () => {
      setCompactNavigation(query.matches)

      if (!query.matches) {
        setMenu(false)
      }
    }
    query.addEventListener("change", update)

    return () => query.removeEventListener("change", update)
  }, [])
  useEffect(() => {
    if (!menu || !compactNavigation) {
      return
    }

    const panel = navigationRef.current

    if (!panel) {
      return
    }

    const focusable = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),[tabindex="0"]',
        ),
      ).filter((element) => element.getClientRects().length > 0)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    focusable()[0]?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        setMenu(false)
      } else if (event.key === "Tab") {
        const controls = focusable()
        const first = controls.at(0)
        const last = controls.at(-1)
        const active = (panel.getRootNode() as ShadowRoot).activeElement

        if (event.shiftKey && active === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)

    return () => {
      window.removeEventListener("keydown", onKeyDown)
      document.body.style.overflow = previousOverflow
      const toggle = navigationToggleRef.current

      if (toggle?.isConnected && toggle.getClientRects().length > 0) {
        toggle.focus()
      } else if (panel.isConnected) {
        const current =
          panel.querySelector<HTMLElement>('[aria-current="page"]') ??
          panel.querySelector<HTMLElement>(".side-nav a")
        current?.focus()
      }
    }
  }, [menu, compactNavigation])
  const [help, setHelp] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [expired, setExpired] = useState(false)
  const quizzes = useQuery({
    queryKey: siteKey(account.id, "games"),
    queryFn: ({ signal }) =>
      siteRequest<{ quizz: QuizMeta[] }>("/api/quizz", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      }),
    retry: 1,
    refetchOnWindowFocus: true,
    staleTime: 0,
    enabled: ["dashboard", "games", "prepare", "themes", "account"].includes(
      section,
    ),
  })
  const results = useQuery({
    queryKey: siteKey(account.id, "results"),
    queryFn: ({ signal }) =>
      siteRequest<{ results: ResultMeta[] }>("/api/results", { signal }),
    refetchOnWindowFocus: true,
    enabled: section === "events",
  })
  const refreshGames = () =>
    queryClient.invalidateQueries({ queryKey: siteKey(account.id, "games") })
  const refreshResults = () =>
    queryClient.invalidateQueries({ queryKey: siteKey(account.id, "results") })
  const games = quizzes.data?.quizz ?? []
  const dashboardGames =
    section === "dashboard" ? recentStudioGames(games) : games
  const recentGame = dashboardGames.at(0)
  useEffect(() => {
    let active = true
    const check = () => {
      void ensureSession()
        .then(() => {
          if (!active) {
            return
          }

          if (window.location.pathname === "/login") {
            return
          }

          if (!hasManagerSession() || getClientId() !== account.id) {
            setExpired(true)
            void queryClient.cancelQueries()
            queryClient.clear()
            window.location.replace(
              `/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
            )
          }
        })
        .catch(() => {
          // Temporary connectivity failure must not demote an owner to a guest.
        })
    }
    const timer = window.setInterval(check, 15000)
    const onStorage = (event: StorageEvent) => {
      if (
        !event.key ||
        event.key === "token" ||
        event.key === "tadazz.explicit-sign-out"
      ) {
        setExpired(true)
        void queryClient.cancelQueries()
        queryClient.clear()
        window.location.reload()
      }
    }
    window.addEventListener("storage", onStorage)
    window.addEventListener("focus", check)
    const onPageShow = (event: PageTransitionEvent) => {
      check()

      if (event.persisted) {
        void queryClient.invalidateQueries({ queryKey: siteKey(account.id) })
      }
    }
    window.addEventListener("pageshow", onPageShow)

    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener("storage", onStorage)
      window.removeEventListener("focus", check)
      window.removeEventListener("pageshow", onPageShow)
    }
  }, [account.id, queryClient])
  useEffect(() => {
    if (
      [quizzes.error, results.error].some(
        (error) => error && "status" in error && error.status === 401,
      )
    ) {
      setExpired(true)
      void queryClient.cancelQueries()
      queryClient.clear()
      window.location.replace("/login")
    }
  }, [quizzes.error, results.error, queryClient])
  const logout = async () => {
    if (loggingOut) {
      return
    }

    setLoggingOut(true)

    try {
      await siteRequest("/api/auth/logout", { method: "POST" })
    } catch {
      /* Always remove the local credential, including offline sign-out. */
    } finally {
      browserConsentLoginHandoff().clear()
      markExplicitLogout()
      socketClient.disconnect()
      useManagerStore.getState().resetManager()
      await queryClient.cancelQueries()
      queryClient.clear()
      window.location.assign("/")
    }
  }

  if (expired || loggingOut) {
    return <StudioLoading />
  }

  const title =
    navigation.find(([id]) => id === section)?.[1] ??
    (section === "create" ? "Create a game" : "Prepare show")
  const navigationLabel = (id: string, label: string): string => {
    if (id === "activity") {
      return activityText("title")
    }

    if (id === "clients") {
      return clientText("ownerTitle")
    }

    return t(label)
  }

  return (
    <InlineGamePreviewBoundary
      enabled
      isolate
      routeKey={`${account.id}:${section}`}
      provider={section === "explore" ? publicPreviewProvider : previewProvider}
    >
      <ReferenceCanvas variant="studio" styles={studio}>
        <style>
          {corrections}
          {studioStyle}
          {sitePlatformStyle}
        </style>
        <div className="workspace">
          <aside
            id="studio-navigation"
            ref={navigationRef}
            className={`sidebar ${menu ? "open" : ""}`}
            role={compactNavigation && menu ? "dialog" : undefined}
            aria-modal={compactNavigation && menu ? true : undefined}
            aria-hidden={compactNavigation && !menu ? true : undefined}
            inert={compactNavigation && !menu}
            aria-label={t("Studio navigation")}
          >
            {compactNavigation && (
              <SiteButton
                className="circle-btn sidebar-close"
                aria-label={t("Close navigation")}
                onClick={() => setMenu(false)}
              >
                <X size={18} />
              </SiteButton>
            )}
            <SiteLink className="side-brand" href="/">
              <img
                src="/tadazz-design-reference/marketing-logo.webp"
                alt="Tadazz"
              />
            </SiteLink>
            <nav className="side-nav">
              {visibleNavigation
                .filter(([id]) => !["themes", "clients"].includes(id))
                .map(([id, label, Icon]) => (
                  <SiteLink
                    key={id}
                    href={studioPath(id)}
                    exact
                    onClick={() => setMenu(false)}
                    className={`nav-btn ${section === id ? "active" : ""}`}
                    aria-current={section === id ? "page" : undefined}
                  >
                    <Icon size={18} />
                    {navigationLabel(id, label)}
                  </SiteLink>
                ))}
            </nav>
            <details
              className="side-advanced"
              open={
                section === "themes" || section === "clients" ? true : undefined
              }
            >
              <summary>
                <Wrench size={16} aria-hidden="true" />
                <span>{t("Advanced tools")}</span>
              </summary>
              {visibleNavigation
                .filter(([id]) => ["themes", "clients"].includes(id))
                .map(([id, label, Icon]) => (
                  <SiteLink
                    key={id}
                    href={studioPath(id)}
                    className="nav-btn"
                    onClick={() => setMenu(false)}
                    aria-current={section === id ? "page" : undefined}
                  >
                    <Icon size={18} />
                    {id === "clients" ? clientText("ownerTitle") : t(label)}
                  </SiteLink>
                ))}
            </details>
            <div className="side-bottom">
              <SiteButton
                className="side-account"
                onClick={() => void logout()}
              >
                <span className="who">{t("Sign out")}</span>
              </SiteButton>
              <ActivityPrivacyPreference />
            </div>
          </aside>
          {menu && (
            <SiteButton
              className="sidebar-shade"
              tabIndex={-1}
              aria-hidden="true"
              aria-label={t("Close navigation")}
              onClick={() => setMenu(false)}
            />
          )}
          <div className="main" inert={compactNavigation && menu}>
            <header className="topbar">
              <div className="top-left">
                <SiteButton
                  ref={navigationToggleRef}
                  className="circle-btn mobile-menu"
                  aria-label={t("Toggle navigation")}
                  aria-controls="studio-navigation"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                >
                  <Menu />
                </SiteButton>
                {compactNavigation && (
                  <strong>{navigationLabel(section, title)}</strong>
                )}
              </div>
              <div className="top-actions">
                {["games", "dashboard", "themes"].includes(section) && (
                  <label className="search-mini">
                    <Search size={16} />
                    <input
                      type="search"
                      placeholder={
                        section === "themes"
                          ? themeCatalogText(i18n.language, "search")
                          : t("Search games")
                      }
                      aria-label={
                        section === "themes"
                          ? themeCatalogText(i18n.language, "search")
                          : t("Search games")
                      }
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </label>
                )}
                <SiteButton
                  className="circle-btn"
                  aria-label={t("Help")}
                  onClick={() => setHelp(true)}
                >
                  <HelpCircle size={18} />
                </SiteButton>
                <SiteLink className="btn primary" href="/studio/create">
                  <Plus size={16} />
                  {t("Create game")}
                </SiteLink>
                <SiteLink
                  className="studio-profile"
                  href="/studio/account"
                  aria-label={
                    displayName
                      ? `${t("My account")} · ${displayName}`
                      : t("My account")
                  }
                >
                  {displayName && <bdi>{displayName}</bdi>}
                  <span className="avatar" aria-hidden="true">
                    {initials || <UserRound size={17} />}
                  </span>
                </SiteLink>
              </div>
            </header>
            <main className="content">
              <Suspense
                fallback={
                  <div
                    className="site-skeleton site-skeleton-hero"
                    role="status"
                    aria-label={t("Loading your studio…")}
                  />
                }
              >
                {section === "dashboard" && (
                  <>
                    <div className="section-head">
                      <h1>{t("My Games")}</h1>
                      <SiteLink className="btn ghost" href="/studio/explore">
                        {t("Browse games")}
                      </SiteLink>
                    </div>
                    {recentGame && (
                      <section
                        className="ux-continue editor-panel"
                        aria-label={t("Continue editing")}
                      >
                        <GamePreviewSurface
                          selection={{
                            kind: "account-owned",
                            quizId: recentGame.id,
                          }}
                          label={recentGame.subject}
                        >
                          <GamePoster
                            game={recentGame}
                            className="site-game-cover"
                          />
                        </GamePreviewSurface>
                        <div>
                          <h2 dir="auto">{recentGame.subject}</h2>
                          {recentGame.updatedAt && (
                            <p>
                              {t("Last edited")} ·{" "}
                              {new Date(
                                recentGame.updatedAt,
                              ).toLocaleDateString()}
                            </p>
                          )}
                          {recentGame.questionCount !== undefined && (
                            <p>
                              {t("{{count}} questions", {
                                count: recentGame.questionCount,
                              })}
                            </p>
                          )}
                          <div className="button-row">
                            <SiteLink
                              className="btn primary"
                              href={`/manager/quizz/${encodeURIComponent(recentGame.id)}`}
                            >
                              {t("Continue editing")}
                            </SiteLink>
                            <SiteLink
                              className="btn ghost"
                              href={`/studio/prepare?quiz=${encodeURIComponent(recentGame.id)}`}
                            >
                              {t("Host")}
                            </SiteLink>
                          </div>
                        </div>
                      </section>
                    )}
                    <div className="section-head">
                      <h2>{t("Recent games")}</h2>
                      {dashboardGames.length > 3 && (
                        <SiteLink className="text-link" href="/studio/games">
                          {t("View all")} →
                        </SiteLink>
                      )}
                    </div>
                  </>
                )}
                {section === "create" && <CreateGame refresh={refreshGames} />}
                {section === "activity" && (
                  <ActivityIntelligence accountId={account.id} />
                )}
                {section === "themes" && (
                  <StudioThemes
                    accountId={account.id}
                    games={games}
                    pending={quizzes.isPending}
                    failed={quizzes.isError}
                    search={search}
                    retry={refreshGames}
                  />
                )}
                {(section === "games" || section === "dashboard") && (
                  <>
                    {section === "games" && (
                      <div className="pagehead">
                        <h1>{t("My Games")}</h1>
                      </div>
                    )}
                    {(() => {
                      if (quizzes.isPending) {
                        return <p role="status">{t("Loading your games…")}</p>
                      }

                      if (quizzes.isError) {
                        return (
                          <div className="empty" role="alert">
                            <p>{t("Could not load your games")}</p>
                            <SiteButton
                              className="btn ghost"
                              onClick={() => void quizzes.refetch()}
                            >
                              {t("Retry")}
                            </SiteButton>
                          </div>
                        )
                      }

                      return (
                        <MyGames
                          key={section}
                          accountId={account.id}
                          games={dashboardGames}
                          search={search}
                          limit={section === "dashboard" ? 3 : undefined}
                          refresh={refreshGames}
                        />
                      )
                    })()}
                  </>
                )}
                {section === "events" &&
                  (() => {
                    if (results.isPending) {
                      return <p role="status">{t("Please wait…")}</p>
                    }

                    if (results.isError) {
                      return (
                        <div role="alert">
                          <p>
                            {t(
                              "Your request could not be completed. Please try again.",
                            )}
                          </p>
                          <SiteButton
                            className="btn ghost"
                            onClick={() => void results.refetch()}
                          >
                            {t("Retry")}
                          </SiteButton>
                        </div>
                      )
                    }

                    return (
                      <Events
                        accountId={account.id}
                        results={results.data.results}
                        refresh={refreshResults}
                      />
                    )
                  })()}
                {section === "prepare" &&
                  (() => {
                    if (quizzes.isPending) {
                      return <p role="status">{t("Loading your games…")}</p>
                    }

                    if (quizzes.isError) {
                      return (
                        <div role="alert">
                          <p>{t("Could not load your games")}</p>
                          <SiteButton
                            className="btn ghost"
                            onClick={() => void quizzes.refetch()}
                          >
                            {t("Retry")}
                          </SiteButton>
                        </div>
                      )
                    }

                    return (
                      <Prepare
                        key={requestedQuizId}
                        accountId={account.id}
                        games={games}
                        requestedId={requestedQuizId}
                      />
                    )
                  })()}
                {section === "explore" && (
                  <StudioPublicGallery search={search} />
                )}
                {section === "account" && (
                  <AccountPanel
                    account={account}
                    games={games}
                    gamesError={quizzes.isError}
                    retryGames={refreshGames}
                  />
                )}
                {section === "clients" && (
                  <ManagedClients accountId={account.id} />
                )}
              </Suspense>
            </main>
          </div>
          {help && (
            <SiteDialog title={t("Help")} onClose={() => setHelp(false)}>
              <p>
                {t(
                  "Create or import a game in My Games. Edit it in the original editor, then open Prepare show to start a room.",
                )}
              </p>
              <SiteLink className="btn ghost" href="/studio/legacy">
                {t("Existing management tools")}
              </SiteLink>
              <SiteLink className="btn ghost" href="/game">
                {t("Join a game")}
              </SiteLink>
            </SiteDialog>
          )}
        </div>
      </ReferenceCanvas>
    </InlineGamePreviewBoundary>
  )
}
