import { SiteLink } from "../shared/SiteLink"
import { useTranslation } from "react-i18next"
import { SiteButton } from "../shared/SiteButton"
import { useCallback, useEffect, useRef, useState } from "react"
import { Select } from "@razzia/extensions/platform-ui"
import { useQuery } from "@tanstack/react-query"
import type { AnyQuizExtras } from "@razzia/extensions/core"
import type { GameResult } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { createStatus } from "@razzia/web/features/game/utils/createStatus"
import ResultModal from "@razzia/web/features/manager/components/ResultModal"
import { siteKey, siteRequest, SiteApiError } from "../../adapters/client"
import { AccountBilling } from "@razzia/web/features/manager/billing"
import {
  clearHostCheckout,
  hostSessionStorage,
} from "@razzia/web/features/manager/billing/host-checkout-continuation"
import { siteBillingUi } from "./billing-ui"
import { SiteDialog, ResultDialog } from "../shared/Dialog"
import { useSiteText } from "../../locales"
import type { QuizMeta } from "./MyGames"
import { GamePoster } from "./GamePoster"
import { GamePreviewSurface } from "../../components/game-preview/game-preview-surface"
import {
  useLicenceSnapshot,
  quizLicence,
  QuizLicenceStatus,
  EventLicenceCards,
} from "./EventLicences"

export interface ResultMeta {
  id: string
  quizId?: string
  subject: string
  date: string
  playerCount: number
}

export function Events({
  accountId,
  results,
  refresh,
}: {
  accountId: string
  results: ResultMeta[]
  refresh: () => Promise<unknown>
}) {
  const t = useSiteText()
  const { t: upstream } = useTranslation()
  const [selected, setSelected] = useState("")
  const [pending, setPending] = useState<ResultMeta | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const result = useQuery({
    queryKey: siteKey(accountId, "result", selected),
    queryFn: ({ signal }) =>
      siteRequest<GameResult>(`/api/results/${encodeURIComponent(selected)}`, {
        signal,
      }),
    enabled: Boolean(selected),
  })

  return (
    <>
      <div className="section-head">
        <h1>{t("Past events")}</h1>
        <SiteLink className="btn primary" href="/studio/prepare">
          {t("Prepare show")}
        </SiteLink>
      </div>
      <div className="site-results">
        {[...results]
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((event) => (
            <article className="editor-panel" key={event.id}>
              <h3>{event.subject}</h3>
              <p>
                {new Date(event.date).toLocaleString()} ·{" "}
                {upstream("manager:result.playerCount", {
                  count: event.playerCount,
                })}
              </p>
              <div className="button-row">
                {event.quizId && (
                  <SiteLink
                    className="btn ghost"
                    href={`/studio/prepare?quiz=${encodeURIComponent(event.quizId)}`}
                  >
                    {t("Host again")}
                  </SiteLink>
                )}
                <SiteButton
                  className="btn ghost"
                  onClick={() => setSelected(event.id)}
                >
                  {t("View results")}
                </SiteButton>
                <SiteButton
                  disabled={busy}
                  className="text-link site-danger"
                  onClick={() => setPending(event)}
                >
                  {t("Delete")}
                </SiteButton>
              </div>
            </article>
          ))}
      </div>
      {!results.length && (
        <div className="empty">
          <h3>{t("No past events yet.")}</h3>
        </div>
      )}
      {(error || result.isError) && (
        <p role="alert">
          {t("Your request could not be completed. Please try again.")}
        </p>
      )}
      {selected && result.isPending && <p role="status">{t("Please wait…")}</p>}
      {selected && result.data && (
        <ResultDialog
          label={result.data.subject}
          onClose={() => setSelected("")}
        >
          <ResultModal result={result.data} onClose={() => setSelected("")} />
        </ResultDialog>
      )}
      {pending && (
        <SiteDialog
          title={t("Delete results?")}
          onClose={() => setPending(null)}
        >
          <p>{pending.subject}</p>
          {error && (
            <p role="alert">
              {t("Your request could not be completed. Please try again.")}
            </p>
          )}
          <SiteButton
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError(false)

              try {
                await siteRequest(
                  `/api/results/${encodeURIComponent(pending.id)}`,
                  { method: "DELETE" },
                )
                setPending(null)
                setSelected("")
                await refresh()
              } catch {
                setError(true)
              } finally {
                setBusy(false)
              }
            }}
          >
            {t("Confirm delete")}
          </SiteButton>
        </SiteDialog>
      )}
    </>
  )
}

export function Prepare({
  accountId,
  games,
  requestedId,
}: {
  accountId: string
  games: QuizMeta[]
  requestedId: string
}) {
  const t = useSiteText()
  const [selection, setSelection] = useState(requestedId)
  const selected = games.some((game) => game.id === selection) ? selection : ""
  const billing = useLicenceSnapshot(accountId)
  const details = useQuery({
    queryKey: siteKey(accountId, "preflight", selected),
    queryFn: ({ signal }) =>
      siteRequest<{ extras: AnyQuizExtras | null }>(
        `/api/extensions/quizzes/${encodeURIComponent(selected)}`,
        { signal },
      ),
    enabled: Boolean(selected),
    retry: false,
    staleTime: 0,
  })
  const activeLicence = quizLicence(billing.data?.eventLicences, selected)
  const canPractice =
    !billing.data?.legacyAccess &&
    activeLicence?.status === "active" &&
    activeLicence.practiceParticipantLimit !== undefined
  const [needsLicence, setNeedsLicence] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const opened = useRef<{
    quizId: string
    gameId: string
    mode: "live" | "practice"
  } | null>(null)
  const launchRequest = useRef<{
    quizId: string
    requestId: string
    mode: "live" | "practice"
  } | null>(null)
  const [openedQuizId, setOpenedQuizId] = useState("")
  const [openedMode, setOpenedMode] = useState<"live" | "practice">("live")
  const { updateManager } = useManagerStore()
  const requestedGame = games.find((game) => game.id === requestedId)
  const direct = Boolean(requestedGame && selected === requestedId)

  useEffect(() => {
    const cancelPending = () => {
      const controller = pending.current
      pending.current = null
      controller?.abort()
    }
    const onPageHide = () => cancelPending()
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        // History restores the React tree, including its pre-navigation busy
        // state. Restore the controls; never POST another room automatically.
        cancelPending()
        setBusy(false)
        setError(Boolean(launchRequest.current && !opened.current))
      }
    }
    window.addEventListener("pagehide", onPageHide)
    window.addEventListener("pageshow", onPageShow)

    return () => {
      cancelPending()
      window.removeEventListener("pagehide", onPageHide)
      window.removeEventListener("pageshow", onPageShow)
    }
  }, [])

  const start = useCallback(
    async (mode: "live" | "practice" = "live") => {
      if (pending.current || !selected) {
        return
      }

      // A bfcache return or rapid second click reopens the acknowledged room.
      // Creating another room is never an implicit side effect of restoration.
      if (opened.current?.quizId === selected && opened.current.mode === mode) {
        window.location.replace(
          `/party/manager/${encodeURIComponent(opened.current.gameId)}`,
        )

        return
      }

      const controller = new AbortController()
      pending.current = controller
      setBusy(true)
      setError(false)
      setNeedsLicence(false)
      const deadline = window.setTimeout(() => controller.abort(), 20_000)

      try {
        // Retain the same request on retry when the server may have opened a room
        // but its response was lost. Choosing another game starts a new request.
        if (
          launchRequest.current?.quizId !== selected ||
          launchRequest.current.mode !== mode
        ) {
          launchRequest.current = {
            quizId: selected,
            requestId: crypto.randomUUID(),
            mode,
          }
        }

        const { gameId, inviteCode } = await siteRequest<{
          gameId: string
          inviteCode: string
        }>("/api/games", {
          method: "POST",
          body: JSON.stringify({
            quizzId: selected,
            requestId: launchRequest.current.requestId,
            ...(mode === "practice" ? { mode } : {}),
          }),
          signal: controller.signal,
        })

        if (pending.current !== controller || controller.signal.aborted) {
          return
        }

        if (!gameId || !inviteCode) {
          throw new Error("Missing room response")
        }

        clearHostCheckout(hostSessionStorage(), accountId, selected)
        opened.current = { quizId: selected, gameId, mode }
        setOpenedQuizId(selected)
        setOpenedMode(mode)
        updateManager({
          gameId,
          inviteCode,
          status: createStatus(STATUS.SHOW_ROOM, {
            text: "game:waitingForPlayers",
            inviteCode,
          }),
        })
        // The intermediate launch page should never become a Back-button stop
        // that silently creates another room for the same selection.
        window.location.replace(`/party/manager/${encodeURIComponent(gameId)}`)
      } catch (failure) {
        if (pending.current === controller) {
          if (
            failure instanceof SiteApiError &&
            failure.status === 400 &&
            failure.code === "extensions:billing.errors.noGames"
          ) {
            setNeedsLicence(true)
          } else {
            setError(true)
          }
        }
      } finally {
        window.clearTimeout(deadline)

        if (pending.current === controller) {
          pending.current = null
          setBusy(false)
        }
      }
    },
    [accountId, selected, updateManager],
  )

  let openLabel = t("Open waiting room")

  if (busy) {
    openLabel = t("Please wait…")
  } else if (selected && openedQuizId === selected && openedMode === "live") {
    openLabel = t("Open host")
  }

  const selectedGame = games.find((game) => game.id === selected)

  return (
    <>
      <h1>{t("Prepare show")}</h1>
      <section className="editor-panel site-prepare-panel">
        <div className="site-prepare-fields" aria-busy={busy}>
          {!direct && (
            <Select
              label={t("My Games")}
              value={selected}
              onChange={(event) => {
                setSelection(event.target.value)
                setError(false)
                setNeedsLicence(false)
              }}
              disabled={busy}
            >
              <option value="">{t("Choose a game")}</option>
              {games.map((game) => (
                <option key={game.id} value={game.id}>
                  {game.subject}
                </option>
              ))}
            </Select>
          )}
          {selectedGame && (
            <div className="ux-preflight">
              <div className="ux-preflight-art">
                <GamePreviewSurface
                  selection={{ kind: "account-owned", quizId: selected }}
                  label={selectedGame.subject}
                  triggerPlacement="below"
                >
                  <GamePoster game={selectedGame} className="site-game-cover" />
                </GamePreviewSurface>
              </div>
              <div className="ux-preflight-info">
                <h3 dir="auto">{selectedGame.subject}</h3>
                <QuizLicenceStatus
                  licence={quizLicence(billing.data?.eventLicences, selected)}
                  known={Boolean(
                    billing.data?.eventLicences && !billing.data.legacyAccess,
                  )}
                />
                {selectedGame.questionCount !== undefined && (
                  <p>
                    {t("{{count}} questions", {
                      count: selectedGame.questionCount,
                    })}
                  </p>
                )}
                <p>
                  {t(
                    "Use Preview to practise privately and check your picture and sound.",
                  )}
                </p>
                <details>
                  <summary>{t("Before you open the waiting room")}</summary>
                  <ul>
                    <li>
                      {t(
                        "Save your latest changes and check the host computer’s internet connection.",
                      )}
                    </li>
                    <li>
                      {t(
                        "Connect your projector or large screen and test the speakers.",
                      )}
                    </li>
                    <li>
                      {t(
                        "Check that your package covers the number of guests playing.",
                      )}{" "}
                      <SiteLink href="/?view=pricing">{t("Pricing")}</SiteLink>
                    </li>
                    <li>
                      {t(
                        "Choose how guests will join. Use the displayed phone number and room PIN for telephone play, or share the QR code or link for web play.",
                      )}
                    </li>
                  </ul>
                </details>
                {details.data?.extras?.roster && (
                  <p>
                    {t("{{count}} registered players", {
                      count: details.data.extras.roster.participants.length,
                    })}
                  </p>
                )}
                <p>
                  {t(
                    "Open the waiting room, let players join, then start the game when everyone is ready.",
                  )}
                </p>
                <p role="note">
                  {t("A licence may be required for your group size.")}
                </p>
              </div>
            </div>
          )}
          <div className="site-prepare-actions">
            <SiteButton
              disabled={!selected || busy}
              className="btn primary"
              onClick={() => void start()}
            >
              {openLabel}
            </SiteButton>
            {canPractice && (
              <SiteButton
                disabled={!selected || busy}
                className="btn ghost"
                onClick={() => void start("practice")}
              >
                {t(
                  openedQuizId === selected && openedMode === "practice"
                    ? "Open practice room"
                    : "Test game (up to 5 participants)",
                )}
              </SiteButton>
            )}
            {direct && (
              <SiteLink
                className="btn ghost"
                href={`/manager/quizz/${encodeURIComponent(selected)}`}
              >
                {t("Back to editing")}
              </SiteLink>
            )}
          </div>
          {selected &&
            billing.data?.eventLicences &&
            !billing.data.legacyAccess && (
              <EventLicenceCards
                accountId={accountId}
                games={games}
                licences={billing.data.eventLicences}
                selectedId={selected}
              />
            )}
          {needsLicence && selected && (
            <section
              className="editor-panel"
              aria-label={t("Choose your licence")}
            >
              <h2>{t("Choose your licence")}</h2>
              <p>
                {t("Choose a package for your event to open the waiting room.")}
              </p>
              <AccountBilling
                key={selected}
                ui={siteBillingUi}
                hostQuizId={selected}
              />
            </section>
          )}
          {error && (
            <p role="alert">
              {t(
                "Unable to start. Check your session and capacity, then try again.",
              )}
            </p>
          )}
          {!games.length && (
            <SiteLink className="btn ghost" href="/studio/create">
              {t("Create game")}
            </SiteLink>
          )}
        </div>
      </section>
    </>
  )
}
