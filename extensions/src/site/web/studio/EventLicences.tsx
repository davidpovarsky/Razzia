import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Badge, Card, Select, Button } from "@razzia/extensions/platform-ui"
import type { BillingSnapshot, EventLicence } from "@razzia/extensions/core"
import { useSiteText } from "../../locales"
import { siteKey, siteRequest } from "../../adapters/client"
import { SiteLink } from "../shared/SiteLink"
import { LicenceUpgradeControl } from "@razzia/web/features/manager/billing/LicenceUpgradeControl"
import type { QuizMeta } from "./MyGames"
import "./event-licences.css"
import eventLicenceStyles from "./event-licences.css?inline"

export function useLicenceSnapshot(accountId: string) {
  const config = useQuery({
    queryKey: siteKey(accountId, "billing-config"),
    enabled: Boolean(accountId),
    queryFn: ({ signal }) =>
      siteRequest<{ enabled: boolean }>("/api/billing/config", { signal }),
  })

  return useQuery({
    queryKey: ["billing", accountId],
    queryFn: ({ signal }) =>
      siteRequest<BillingSnapshot>("/api/billing", { signal }),
    enabled: Boolean(accountId && config.data?.enabled),
    staleTime: 0,
  })
}

export function quizLicence(
  licences: EventLicence[] | undefined,
  quizId: string,
) {
  return licences
    ?.filter((item) => item.sourceQuizId === quizId)
    .sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        b.expiresAt - a.expiresAt,
    )[0]
}

const statusLabel = {
  active: "Active licence",
  expired: "Licence expired",
  revoked: "Licence revoked",
  unassigned: "Unassigned licence",
} as const

export function QuizLicenceStatus({
  licence,
  known,
}: {
  licence?: EventLicence
  known: boolean
}) {
  const t = useSiteText()

  if (!known) {
    return null
  }

  let tone: "success" | "danger" | "neutral" = "neutral"

  if (licence?.status === "active") {
    tone = "success"
  } else if (licence?.status === "revoked") {
    tone = "danger"
  }

  return (
    <Badge tone={tone}>
      {t(licence ? statusLabel[licence.status] : "No active licence")}
    </Badge>
  )
}

function LicenceCard({
  accountId,
  licence,
  games,
  all,
  selectedId,
}: {
  accountId: string
  licence: EventLicence
  games: QuizMeta[]
  all: EventLicence[]
  selectedId?: string
}) {
  const t = useSiteText()
  const client = useQueryClient()
  const [selection, setSelection] = useState(selectedId ?? "")
  const available = games.filter(
    (g) => !all.some((l) => l.sourceQuizId === g.id && l.status === "active"),
  )
  const target = available.find((g) => g.id === selection)
  const game = games.find((g) => g.id === licence.sourceQuizId)
  const assignment = useMutation({
    mutationFn: async () =>
      siteRequest<BillingSnapshot>("/api/billing/licences/assign", {
        method: "POST",
        body: JSON.stringify({ grantId: licence.id, quizId: selection }),
      }),
    onSuccess: (snapshot) => {
      client.setQueryData(["billing", accountId], snapshot)
      void client.invalidateQueries({ queryKey: ["billing", accountId] })
    },
  })

  return (
    <Card className="site-event-licence">
      <div className="site-event-licence-heading">
        <h3>
          {game?.subject ??
            t(licence.sourceQuizId ? "Saved game" : "Unassigned licence")}
        </h3>
        <QuizLicenceStatus licence={licence} known />
      </div>
      <div className="site-event-licence-capacity">
        {t("{{participants}} participants", {
          participants: licence.participants,
        })}
      </div>
      <div className="site-event-licence-date">
        <span>{t("Valid until")}</span>
        <strong>{new Date(licence.expiresAt).toLocaleDateString()}</strong>
      </div>
      {licence.uniqueParticipantsUsed !== undefined && (
        <div className="site-event-licence-date">
          <span>{t("Unique participants used")}</span>
          <strong>
            <bdi>
              {licence.uniqueParticipantsUsed} / {licence.participants}
            </bdi>
          </strong>
        </div>
      )}
      {licence.practiceParticipantLimit !== undefined && (
        <div className="site-event-licence-date">
          <span>{t("Practice participants used")}</span>
          <strong>
            <bdi>
              {licence.practiceParticipantsUsed ?? 0} /{" "}
              {licence.practiceParticipantLimit}
            </bdi>
          </strong>
        </div>
      )}
      {(licence.status === "active" || licence.status === "unassigned") && (
        <LicenceUpgradeControl accountId={accountId} grantId={licence.id} />
      )}
      <p>{t("Unlimited game sessions")}</p>
      <p>{t("Unlimited phone participation")}</p>
      {licence.status === "unassigned" && (
        <>
          {!selectedId && (
            <Select
              label={t("Choose a game")}
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
              disabled={assignment.isPending}
            >
              <option value="">{t("Choose a game")}</option>
              {available.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.subject}
                </option>
              ))}
            </Select>
          )}
          {target && (
            <p>
              {target.subject} · {t("Assignment is permanent.")}
            </p>
          )}
          <Button
            disabled={!target || assignment.isPending}
            onClick={() => assignment.mutate()}
          >
            {t("Assign licence")}
          </Button>
          {assignment.isError && (
            <p role="alert">
              {t("Your request could not be completed. Please try again.")}
            </p>
          )}
        </>
      )}
      {licence.status === "active" && game && !selectedId && (
        <SiteLink
          className="btn ghost"
          href={`/studio/prepare?quiz=${encodeURIComponent(game.id)}`}
        >
          {t("Prepare show")}
        </SiteLink>
      )}
    </Card>
  )
}

export function EventLicenceCards({
  accountId,
  games,
  licences,
  selectedId,
}: {
  accountId: string
  games: QuizMeta[]
  licences: EventLicence[]
  selectedId?: string
}) {
  const t = useSiteText()
  const items = selectedId
    ? licences.filter(
        (l) =>
          l.sourceQuizId === selectedId ||
          (l.status === "unassigned" &&
            !licences.some(
              (a) => a.sourceQuizId === selectedId && a.status === "active",
            )),
      )
    : licences

  if (!items.length) {
    return null
  }

  return (
    <section className="site-event-licences" aria-label={t("Your licences")}>
      <style>{eventLicenceStyles}</style>
      <h2>{t("Your licences")}</h2>
      <div className="site-event-licence-grid">
        {items.map((licence) => (
          <LicenceCard
            key={`${licence.id}:${selectedId ?? ""}`}
            accountId={accountId}
            licence={licence}
            games={games}
            all={licences}
            selectedId={selectedId}
          />
        ))}
      </div>
    </section>
  )
}
