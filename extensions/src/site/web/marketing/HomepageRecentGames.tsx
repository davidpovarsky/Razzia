import { useEffect, useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { ArrowRight, FolderOpen, Pencil, Play, Plus } from "lucide-react"
import { getClientId } from "@razzia/web/lib/session"
import type { BillingSnapshot, EventLicence } from "@razzia/extensions/core"
import {
  currentAccount,
  hasManagerSession,
  siteKey,
  siteRequest,
} from "../../adapters/client"
import { InlineGamePreviewBoundary } from "../../components/game-preview/boundary"
import { createAccountPreviewProvider } from "../../components/game-preview/account-provider"
import { useSiteText } from "../../locales"
import { SiteButton } from "../shared/SiteButton"
import { SiteLink } from "../shared/SiteLink"
import { GamePoster } from "../studio/GamePoster"
import { QuizLicenceStatus, quizLicence } from "../studio/EventLicences"
import type { QuizMeta } from "../studio/MyGames"
import {
  HomepageAccountChangedError,
  homepageGameLinks,
  homepageRecentGames,
  readForHomepageAccount,
} from "./homepage-recent-games"

const sessionAccountId = () => (hasManagerSession() ? getClientId() : "")
const recentQueryKey = (accountId: string, resource?: string) =>
  resource
    ? siteKey(accountId, "homepage-recent", resource)
    : siteKey(accountId, "homepage-recent")

/** The public homepage never fetches or retains another account's recent games. */
export function HomepageRecentGames() {
  const [accountId, setAccountId] = useState(sessionAccountId)
  const queryClient = useQueryClient()

  useEffect(() => {
    const discard = () => {
      if (accountId) {
        const filter = { queryKey: recentQueryKey(accountId) }
        void queryClient.cancelQueries(filter).then(() => {
          queryClient.removeQueries(filter)
        })
      }
    }
    const check = () => {
      const current = sessionAccountId()

      if (current !== accountId) {
        setAccountId(current)
        discard()
      }
    }
    const storage = (event: StorageEvent) => {
      if (event.key === "token" || event.key === null) {
        setAccountId("")
        discard()
        // Native session state is memory-backed. Match Studio's cross-tab reset.
        window.location.reload()
      }
    }
    const pageShow = (event: PageTransitionEvent) => {
      check()

      if (event.persisted && accountId && sessionAccountId() === accountId) {
        void queryClient.invalidateQueries({
          queryKey: recentQueryKey(accountId),
        })
      }
    }
    const visibility = () => {
      if (!document.hidden) {
        check()
      }
    }
    const timer = window.setInterval(check, 15_000)
    window.addEventListener("focus", check)
    window.addEventListener("storage", storage)
    window.addEventListener("pageshow", pageShow)
    document.addEventListener("visibilitychange", visibility)
    check()

    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", check)
      window.removeEventListener("storage", storage)
      window.removeEventListener("pageshow", pageShow)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [accountId, queryClient])

  if (!accountId || sessionAccountId() !== accountId) {
    return null
  }

  return <AccountRecentGames key={accountId} accountId={accountId} />
}

function AccountRecentGames({ accountId }: { accountId: string }) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const previewProvider = useMemo(
    () => createAccountPreviewProvider(accountId, "poster"),
    [accountId],
  )
  const read = <T,>(request: () => Promise<T>) =>
    readForHomepageAccount(accountId, sessionAccountId, request)
  const profile = useQuery({
    queryKey: recentQueryKey(accountId, "profile"),
    gcTime: 0,
    queryFn: ({ signal }) =>
      read(async () => {
        const account = await currentAccount(signal)

        if (account.id !== accountId) {
          throw new HomepageAccountChangedError()
        }

        return account
      }),
    retry: false,
    staleTime: 30_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  })
  const verified =
    profile.isSuccess &&
    profile.data.id === accountId &&
    sessionAccountId() === accountId
  const games = useQuery({
    queryKey: recentQueryKey(accountId, "games"),
    gcTime: 0,
    queryFn: ({ signal }) =>
      read(() =>
        siteRequest<{ quizz: QuizMeta[] }>("/api/quizz", {
          signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        }),
      ),
    enabled: verified,
    retry: (failures, error) =>
      !(error instanceof HomepageAccountChangedError) && failures < 1,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  // Keep the existing billing endpoints and status primitive. These read-only
  // queries use this section's account guard instead of sharing a stale cache.
  const billingConfig = useQuery({
    queryKey: recentQueryKey(accountId, "billing-config"),
    gcTime: 0,
    queryFn: ({ signal }) =>
      read(() =>
        siteRequest<{ enabled: boolean }>("/api/billing/config", { signal }),
      ),
    enabled: verified,
    retry: false,
  })
  const billing = useQuery({
    queryKey: recentQueryKey(accountId, "billing"),
    gcTime: 0,
    queryFn: ({ signal }) =>
      read(() => siteRequest<BillingSnapshot>("/api/billing", { signal })),
    enabled: verified && Boolean(billingConfig.data?.enabled),
    retry: false,
    staleTime: 0,
  })
  const recent = homepageRecentGames(games.data?.quizz ?? [])
  const loading = profile.isPending || (verified && games.isPending)
  const failed = profile.isError || (verified && games.isError)

  if (
    sessionAccountId() !== accountId ||
    profile.error instanceof HomepageAccountChangedError ||
    games.error instanceof HomepageAccountChangedError
  ) {
    return null
  }

  const renderRecentContent = () => {
    if (loading) {
      return (
        <div className="homepage-recents__state" role="status">
          <p>{t("Loading your games…")}</p>
        </div>
      )
    }

    if (failed) {
      return (
        <div className="homepage-recents__state" role="alert">
          <p>{t("Could not load your games")}</p>
          <SiteButton
            className="btn btn-outline"
            onClick={() =>
              void (profile.isError ? profile.refetch() : games.refetch())
            }
          >
            {t("Retry")}
          </SiteButton>
        </div>
      )
    }

    if (recent.length === 0) {
      return (
        <div className="homepage-recents__state homepage-recents__empty">
          <FolderOpen size={32} aria-hidden="true" />
          <p>{t("Let's create your first game.")}</p>
          <SiteLink className="btn btn-primary" href="/studio/create">
            <Plus size={18} aria-hidden="true" />
            {t("Create a game")}
          </SiteLink>
        </div>
      )
    }

    return (
      <InlineGamePreviewBoundary
        enabled
        isolate
        provider={previewProvider}
        routeKey={accountId}
      >
        <ul className="homepage-recents__grid">
          {recent.map((game) => (
            <li key={game.id}>
              <HomepageRecentGame
                game={game}
                licence={quizLicence(billing.data?.eventLicences, game.id)}
                licenceKnown={Boolean(
                  billing.isSuccess &&
                  billing.data.eventLicences &&
                  !billing.data.legacyAccess,
                )}
              />
            </li>
          ))}
        </ul>
      </InlineGamePreviewBoundary>
    )
  }

  return (
    <section
      className="wide homepage-recents"
      aria-labelledby="homepage-recents-heading"
      data-homepage-recents="true"
      dir={i18n.dir()}
    >
      <div className="homepage-recents__heading">
        <div>
          <h2 id="homepage-recents-heading">{t("My Games")}</h2>
          <p>{t("Pick up where you left off")}</p>
        </div>
        <SiteLink className="btn btn-outline" href="/studio/games">
          {t("View all")}
          <ArrowRight
            size={16}
            className="site-directional-icon"
            aria-hidden="true"
          />
        </SiteLink>
      </div>
      {renderRecentContent()}
    </section>
  )
}

function HomepageRecentGame({
  game,
  licence,
  licenceKnown,
}: {
  game: QuizMeta
  licence?: EventLicence
  licenceKnown: boolean
}) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const links = homepageGameLinks(game.id)
  const editedAt = game.updatedAt ? Date.parse(game.updatedAt) : Number.NaN

  return (
    <article className="homepage-recents__card" data-game-id={game.id}>
      <div className="homepage-recents__art">
        <GamePoster className="homepage-recents__poster" game={game} />
      </div>
      <div className="homepage-recents__body">
        <h3 dir="auto">{game.subject}</h3>
        <div className="homepage-recents__meta">
          <QuizLicenceStatus licence={licence} known={licenceKnown} />
          {Number.isFinite(editedAt) && (
            <p>
              {t("Last edited")} ·{" "}
              <time dateTime={new Date(editedAt).toISOString()}>
                {new Date(editedAt).toLocaleDateString(
                  i18n.resolvedLanguage ?? i18n.language,
                  { dateStyle: "medium" },
                )}
              </time>
            </p>
          )}
        </div>
        <div className="homepage-recents__actions">
          <SiteLink
            className="btn btn-primary"
            href={links.edit}
            aria-label={`${t("Edit game")}: ${game.subject}`}
          >
            <Pencil size={16} aria-hidden="true" />
            {t("Edit game")}
          </SiteLink>
          <SiteLink
            className="btn btn-outline"
            href={links.prepare}
            aria-label={`${t("Host")}: ${game.subject}`}
          >
            <Play size={16} aria-hidden="true" />
            {t("Host")}
          </SiteLink>
        </div>
      </div>
    </article>
  )
}
