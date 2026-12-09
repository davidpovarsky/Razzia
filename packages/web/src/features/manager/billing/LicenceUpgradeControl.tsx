import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { ArrowUpRight } from "lucide-react"
import { Button, Dialog } from "@razzia/extensions/platform-ui"
import type {
  BillingSnapshot,
  LicenceUpgradeOffer,
} from "@razzia/extensions/core"
import { getClientId } from "@razzia/web/lib/session"
import { billingRequest } from "./api"
import { checkoutRequestId } from "./checkout-intent"
import { hostedCheckoutUrl, type CheckoutResponse } from "./open-checkout"

interface PendingCheckout {
  transactionId: string
  owner: string
  grantId: string
  targetParticipants: number
  url: string
  clear: () => void
}

/** Same upgrade dialog in Account and the live host, with no game navigation. */
export function LicenceUpgradeControl({
  grantId,
  gameId,
  accountId,
}: {
  grantId?: string
  gameId?: string
  accountId?: string
}) {
  const { t, i18n } = useTranslation()
  const label = (key: string, values?: Record<string, unknown>) =>
    t(`extensions:billing.${key}`, values ?? {})
  const client = useQueryClient()
  const owner = accountId ?? getClientId()
  const key = ["billing", owner]
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<PendingCheckout>()
  const [notice, setNotice] = useState<string>()
  const [confirmedTarget, setConfirmedTarget] = useState<number>()
  const [pollUntil, setPollUntil] = useState(0)
  const enabled = useQuery({
    queryKey: ["billing-enabled"],
    queryFn: async () => {
      const response = await fetch("/api/billing/config", { cache: "no-store" })

      return (
        response.ok && ((await response.json()) as { enabled: boolean }).enabled
      )
    },
    staleTime: 30000,
  })
  const snapshot = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      billingRequest<BillingSnapshot>("", undefined, signal),
    enabled: Boolean(owner && (grantId || gameId) && enabled.data),
    staleTime: 5000,
    refetchInterval: open ? 5000 : false,
  })
  const room = snapshot.data?.games.find((g) => g.gameId === gameId)
  const id = grantId ?? (room?.roomMode === "live" ? room.licenceId : undefined)
  const licence = snapshot.data?.eventLicences?.find((g) => g.id === id)
  const offers =
    !id || snapshot.data?.legacyAccess
      ? []
      : (snapshot.data?.licenceUpgradeOffers ?? []).filter(
          (o) => o.grantId === id,
        )
  const scopedPending =
    pending?.owner === owner && pending.grantId === id ? pending : undefined
  const status = useQuery({
    queryKey: ["licence-upgrade-checkout", owner, scopedPending?.transactionId],
    enabled: Boolean(scopedPending),
    queryFn: ({ signal }) =>
      billingRequest<{ completed: boolean; status?: string }>(
        `/checkout/${scopedPending?.transactionId}`,
        undefined,
        signal,
      ),
    refetchInterval: (query) =>
      query.state.data?.completed ||
      query.state.data?.status === "cancelled" ||
      Date.now() >= pollUntil
        ? false
        : 3000,
  })
  let terminal: string | undefined = undefined

  if (status.data?.completed) {
    terminal = "upgradeConfirmed"
  } else if (status.data?.status === "cancelled") {
    terminal = "upgradeCancelled"
  }

  const activePending = terminal ? undefined : scopedPending
  useEffect(() => {
    if (!scopedPending || !terminal) {
      return
    }

    scopedPending.clear()
    void client.invalidateQueries({ queryKey: ["billing", owner] })
  }, [scopedPending, terminal, client, owner])
  const checkout = useMutation({
    mutationFn: async (offer: LicenceUpgradeOffer) => {
      if (getClientId() !== owner || offer.grantId !== id) {
        throw new Error("extensions:billing.errors.invalidRequest")
      }

      const local = checkoutRequestId(
        owner,
        offer.planId,
        offer.currency,
        undefined,
        undefined,
        offer.grantId,
      )
      const requestId = offer.pendingRequestId ?? local.id
      const result = await billingRequest<CheckoutResponse>("/checkout", {
        grantId: offer.grantId,
        planId: offer.planId,
        currency: offer.currency,
        requestId,
      })

      if (result.completed || result.status === "cancelled") {
        local.clear()

        return {
          notice: result.completed ? "upgradeConfirmed" : "upgradeCancelled",
          targetParticipants: offer.participants,
        } as const
      }

      return {
        pending: {
          transactionId: result.transactionId,
          owner,
          grantId: offer.grantId,
          targetParticipants: offer.participants,
          url: hostedCheckoutUrl(result),
          clear: local.clear,
        },
      } as const
    },
    onSuccess: (result) => {
      setNotice("notice" in result ? result.notice : undefined)
      setConfirmedTarget(
        "targetParticipants" in result ? result.targetParticipants : undefined,
      )
      setPending("pending" in result ? result.pending : undefined)

      if ("pending" in result && result.pending) {
        setPollUntil(Date.now() + 120000)
      }

      void client.invalidateQueries({ queryKey: key })
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: key })
    },
  })

  if (!open && !offers.length && !activePending) {
    return null
  }

  const error = checkout.error ?? status.error
  const target = scopedPending?.targetParticipants ?? confirmedTarget
  const message = terminal ?? notice
  const displayNotice =
    message === "upgradeConfirmed" &&
    (!target || !licence || licence.participants < target)
      ? "upgradeAwaitingCapacity"
      : message

  return (
    <Dialog
      title={label("upgradeLicence")}
      description={label("upgradeDescription")}
      open={open}
      onOpenChange={setOpen}
      data-testid="licence-upgrade-dialog"
      trigger={
        <Button
          size="sm"
          variant="primary"
          data-testid={
            gameId ? "host-upgrade-licence" : "account-upgrade-licence"
          }
        >
          <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
          {label("upgradeLicence")}
          {licence && <bdi> · {licence.participants}</bdi>}
        </Button>
      }
    >
      <div className="grid gap-3" style={{ display: "grid", gap: "0.75rem" }}>
        {licence && (
          <p className="text-sm">
            {label("upgradeCurrent", { count: licence.participants })}
          </p>
        )}
        {displayNotice && <p role="status">{label(displayNotice)}</p>}
        {error && (
          <p role="alert">
            {label(
              error.message.startsWith("extensions:billing.")
                ? error.message.replace("extensions:billing.", "")
                : "errors.unavailable",
            )}
          </p>
        )}
        {activePending ? (
          <>
            <a
              href={activePending.url}
              target="_blank"
              rel="noopener noreferrer"
              className="tds-button"
              data-variant="primary"
              data-size="md"
              data-testid="licence-upgrade-checkout-link"
            >
              {label("upgradeOpenPayment")}{" "}
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
            <p role="status" className="text-sm">
              {label("waiting")}
            </p>
            <Button
              onClick={() => {
                setPollUntil(Date.now() + 120000)
                void status.refetch()
              }}
            >
              {label("refresh")}
            </Button>
          </>
        ) : (
          offers.map((offer) => (
            <Button
              key={`${offer.planId}:${offer.currency}`}
              size="md"
              style={{ width: "100%", justifyContent: "space-between" }}
              disabled={checkout.isPending}
              onClick={() => {
                setNotice(undefined)
                checkout.mutate(offer)
              }}
            >
              <span>
                {label(offer.pendingRequestId ? "upgradeResume" : "upgradeTo", {
                  count: offer.participants,
                })}
              </span>
              <bdi>
                {new Intl.NumberFormat(i18n.resolvedLanguage, {
                  style: "currency",
                  currency: offer.currency,
                }).format(offer.amountMinor / 100)}
              </bdi>
            </Button>
          ))
        )}
        <p className="text-muted-foreground text-sm">{label("taxNote")}</p>
      </div>
    </Dialog>
  )
}
