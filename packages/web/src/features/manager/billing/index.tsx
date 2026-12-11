import { BillingPanel, type BillingUi } from "@razzia/extensions/editor"
import type { BillingCurrency, BillingSnapshot } from "@razzia/extensions/core"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { getClientId } from "@razzia/web/lib/session"
import { billingRequest } from "./api"
import { billingUi } from "./ui"
import { openBillingCheckout, type CheckoutResponse } from "./open-checkout"
import { checkoutRequestId } from "./checkout-intent"
import {
  hostCheckoutHref,
  hostSessionStorage,
  readHostCheckout,
  rememberHostCheckout,
  validCheckoutTransaction,
} from "./host-checkout-continuation"

export function useBillingEnabled() {
  return (
    useQuery({
      queryKey: ["billing-enabled"],
      queryFn: async () => {
        const response = await fetch("/api/billing/config", {
          cache: "no-store",
        })

        if (!response.ok) {
          return false
        }

        return ((await response.json()) as { enabled: boolean }).enabled
      },
      staleTime: 30000,
    }).data === true
  )
}

export function AccountBilling({
  ui = billingUi,
  hostQuizId,
}: { ui?: BillingUi; hostQuizId?: string } = {}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const owner = getClientId()
  const [hostIntent, setHostIntent] = useState(() => {
    const saved = readHostCheckout(hostSessionStorage(), owner)

    return saved?.quizId === hostQuizId ? saved : null
  })
  const [preferredCurrency, setCurrency] = useState<BillingCurrency>("GBP")
  const [notice, setNotice] = useState<string | null>(null)
  const [pollUntil, setPollUntil] = useState(() => Date.now() + 120000)
  const [pendingTransactionId, setPendingTransactionId] = useState(() => {
    const id =
      new URLSearchParams(window.location.search).get("checkout_id") ?? ""

    if (validCheckoutTransaction(id)) {
      return id
    }

    return hostIntent?.transactionId ?? ""
  })
  const confirmation = useQuery({
    queryKey: ["billing-checkout", getClientId(), pendingTransactionId],
    enabled: pendingTransactionId !== "",
    queryFn: ({ signal }) =>
      billingRequest<{ completed: boolean }>(
        `/checkout/${pendingTransactionId}`,
        undefined,
        signal,
      ),
    refetchInterval: (current) =>
      !current.state.data?.completed && Date.now() < pollUntil ? 2000 : false,
  })
  const checkoutConfirmed = confirmation.data?.completed === true
  const key = ["billing", getClientId()]
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      billingRequest<BillingSnapshot>("", undefined, signal),
    refetchInterval: (current) =>
      Date.now() < pollUntil &&
      ((pendingTransactionId !== "" && !checkoutConfirmed) ||
        current.state.data?.licenceUpgradeOffers?.some((offer) =>
          Boolean(offer.pendingRequestId),
        ))
        ? 2000
        : false,
  })
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key })
  }
  const currency = query.data?.currencies.includes(preferredCurrency)
    ? preferredCurrency
    : (query.data?.currencies[0] ?? preferredCurrency)
  useEffect(() => {
    if (confirmation.data?.completed) {
      void queryClient.invalidateQueries({
        queryKey: ["billing", getClientId()],
      })
    }
  }, [confirmation.data?.completed, queryClient])
  const mutation = useMutation({
    mutationFn: async (
      action:
        | { type: "checkout"; planId: string; gameId?: string }
        | { type: "portal" | "refresh" },
    ) => {
      if (action.type === "portal") {
        const { url } = await billingRequest<{ url: string }>("/portal", {})
        window.location.assign(url)
      } else if (action.type === "checkout") {
        const intent = checkoutRequestId(
          getClientId(),
          action.planId,
          currency,
          action.gameId,
          hostQuizId,
        )
        const checkout = await billingRequest<CheckoutResponse>("/checkout", {
          planId: action.planId,
          currency,
          gameId: action.gameId,
          quizId: hostQuizId,
          requestId: intent.id,
        })

        // Preserve the selected owned quiz across the existing provider redirect.
        // The server remains the authority for both checkout status and room admission.
        if (
          hostQuizId &&
          validCheckoutTransaction(checkout.transactionId) &&
          getClientId() === owner
        ) {
          rememberHostCheckout(
            hostSessionStorage(),
            owner,
            hostQuizId,
            checkout.transactionId,
          )
          setHostIntent({
            quizId: hostQuizId,
            transactionId: checkout.transactionId,
            createdAt: Date.now(),
          })
          setPollUntil(Date.now() + 120000)
          setPendingTransactionId(checkout.transactionId)
        }

        if (checkout.completed) {
          intent.clear()
          setNotice(null)
          refresh()

          return
        }

        if (checkout.provider === "stripe" && checkout.status === "cancelled") {
          intent.clear()
          throw new Error("extensions:billing.errors.invalidRequest")
        }

        await openBillingCheckout(checkout, (completed) => {
          if (completed) {
            intent.clear()
            setNotice("waiting")
            setPollUntil(Date.now() + 120000)
            setPendingTransactionId(checkout.transactionId)
          }

          refresh()
        })
      } else {
        const data = await billingRequest<BillingSnapshot>("/sync", {})
        queryClient.setQueryData(key, data)
      }
    },
  })
  const error = mutation.error ?? query.error

  const returnHref = hostQuizId ? hostCheckoutHref(hostQuizId) : null
  const hostConfirmed = Boolean(
    hostIntent &&
    hostIntent.transactionId === pendingTransactionId &&
    checkoutConfirmed &&
    hostIntent.quizId === hostQuizId &&
    getClientId() === owner,
  )

  return (
    <>
      {returnHref && (
        <ui.Card className="gap-2">
          <p role="status">
            {hostConfirmed
              ? t("Payment confirmed. Your game is ready to continue.", {
                  ns: "tadazzSite",
                })
              : t(
                  "Your selected game is saved. Complete your licence purchase, then return to hosting.",
                  { ns: "tadazzSite" },
                )}
          </p>
          <ui.Button
            type="button"
            onClick={() => window.location.assign(returnHref)}
          >
            {t(hostConfirmed ? "Continue to game" : "Return to your game", {
              ns: "tadazzSite",
            })}
          </ui.Button>
        </ui.Card>
      )}
      <BillingPanel
        ui={ui}
        t={(label, values) => t(`extensions:billing.${label}`, values ?? {})}
        data={
          hostQuizId && query.data
            ? {
                ...query.data,
                plans: query.data.plans.filter(
                  (plan) => plan.kind !== "upgrade",
                ),
              }
            : query.data
        }
        loading={query.isPending}
        busy={mutation.isPending}
        error={error?.message ?? null}
        notice={notice === "waiting" && checkoutConfirmed ? null : notice}
        currency={currency}
        onCurrency={setCurrency}
        onRefresh={() => mutation.mutate({ type: "refresh" })}
        onPortal={() => mutation.mutate({ type: "portal" })}
        onCheckout={(planId, gameId) => {
          setNotice(null)
          mutation.mutate({ type: "checkout", planId, gameId })
        }}
      />
    </>
  )
}
