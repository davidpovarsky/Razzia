import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  billingPublicCatalogSchema,
  type BillingPublicCatalog,
} from "../../../core/billing"
import { useSiteText } from "../../locales"
import { SiteButton } from "../shared/SiteButton"
import { SiteLink } from "../shared/SiteLink"
import { formatBillingPrice, billingDisplayPrice } from "./pricing-display"

type CatalogState =
  | { status: "loading" | "error" }
  | { status: "ready"; data: BillingPublicCatalog }

export function Pricing({ custom }: { custom: () => void }) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const [catalog, setCatalog] = useState<CatalogState>({ status: "loading" })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    let active = true
    setCatalog({ status: "loading" })

    void fetch("/api/billing/catalog", {
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Catalog unavailable")
        }

        const data = billingPublicCatalogSchema.parse(await response.json())

        if (active) {
          setCatalog({ status: "ready", data })
        }
      })
      .catch(() => {
        if (active) {
          setCatalog({ status: "error" })
        }
      })
      .finally(() => clearTimeout(timeout))

    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])

  const data = catalog.status === "ready" ? catalog.data : undefined
  const plans = data?.plans.filter(
    (plan) => billingDisplayPrice(plan.prices) !== null,
  )
  const available = Boolean(plans?.length)
  const purchasesOpen = Boolean(data?.enabled && data.configured)
  const policyDays =
    plans?.length &&
    plans.every(
      (plan) =>
        plan.phoneUnlimited && plan.validityDays === plans[0].validityDays,
    )
      ? plans[0].validityDays
      : undefined
  const locale = i18n.resolvedLanguage ?? i18n.language
  const number = (value: number) => new Intl.NumberFormat(locale).format(value)

  return (
    <div className="wrap pricing-page">
      <section className="page-intro">
        <h1 className="h1">{t("Pricing")}</h1>
      </section>
      {catalog.status === "loading" && (
        <p className="prose" role="status">
          {t("Loading available licences…")}
        </p>
      )}
      {catalog.status === "error" && (
        <section
          className="compare-card"
          aria-label={t("Licence availability")}
        >
          <p className="prose" role="alert">
            {t("We could not load the available licences. Please try again.")}
          </p>
          <SiteButton
            className="btn btn-outline"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t("Try again")}
          </SiteButton>
        </section>
      )}
      {catalog.status === "ready" && !available && (
        <section
          className="compare-card"
          aria-label={t("Licence availability")}
        >
          <h2>{t("New licences are not available yet.")}</h2>
          <SiteLink className="btn btn-outline" href="/studio/account">
            {t("Account & licences")}
          </SiteLink>
        </section>
      )}
      {available && (
        <>
          {!purchasesOpen && (
            <p className="prose" role="status">
              {t("Online purchases are currently unavailable.")}
            </p>
          )}
          <div className="comparison" aria-label={t("Available licences")}>
            {plans?.map((plan) => {
              const price = billingDisplayPrice(plan.prices)

              if (!price) {
                return null
              }

              let validityNote: string | null = null

              if (plan.kind === "monthly") {
                validityNote = t("Billed monthly")
              } else if (plan.validityDays) {
                validityNote = t("Valid for {{days}} days", {
                  days: number(plan.validityDays),
                })
              }

              return (
                <article
                  className="compare-card"
                  key={plan.id}
                  data-billing-plan={plan.id}
                >
                  <h2 className="section-title pricing-participants">
                    {t("{{participants}} participants", {
                      participants: number(plan.participants),
                    })}
                  </h2>
                  <p
                    className="section-title pricing-amount"
                    style={{ marginBlock: 20 }}
                  >
                    <bdi>{formatBillingPrice(price, locale)}</bdi>
                  </p>
                  {validityNote && <p className="note">{validityNote}</p>}
                </article>
              )
            })}
          </div>
          {policyDays && (
            <p className="note">
              {t(
                "Valid for {{days}} days per saved game · unlimited sessions and phone participation",
                { days: number(policyDays) },
              )}
            </p>
          )}
          {policyDays && (
            <p className="note">
              {t(
                "Each licence covers unique participants across all sessions, plus 5 practice participants. Returning participants do not use another place.",
              )}
            </p>
          )}
          <SiteLink
            className={purchasesOpen ? "btn btn-primary" : "btn btn-outline"}
            href="/studio/account"
          >
            {t(
              purchasesOpen
                ? "Continue to account & licences"
                : "Account & licences",
            )}
          </SiteLink>
        </>
      )}
      <div className="full-cta" style={{ margin: "54px 0" }}>
        <SiteButton className="btn btn-outline" onClick={custom}>
          {t("Enquire about booking")}
        </SiteButton>
      </div>
    </div>
  )
}
