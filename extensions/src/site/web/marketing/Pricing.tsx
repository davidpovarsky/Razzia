import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  billingPublicCatalogSchema,
  type BillingPublicCatalog,
} from "../../../core/billing"
import { useSiteText } from "../../locales"
import { SiteButton } from "../shared/SiteButton"
import { SiteLink } from "../shared/SiteLink"
import { sterlingPrice } from "./pricing-display"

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
    (plan) => sterlingPrice(plan.prices) !== null,
  )
  const available = Boolean(plans?.length)
  const purchasesOpen = Boolean(data?.enabled && data.configured)
  const locale = i18n.resolvedLanguage ?? i18n.language
  const number = (value: number) => new Intl.NumberFormat(locale).format(value)
  const indicative = plans?.some(
    (plan) => sterlingPrice(plan.prices)?.indicative,
  )

  return (
    <div className="wrap">
      <section className="page-intro">
        <h1 className="h1">{t("Choose a licence for your show.")}</h1>
        <p className="prose">
          {t(
            "Explore available licences and manage purchases in your account.",
          )}
        </p>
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
          <p className="prose">
            {t(
              "Available plans will appear here when purchases open. You can review existing licences in your account.",
            )}
          </p>
          <SiteLink className="btn btn-outline" href="/studio/account">
            {t("Account & licences")}
          </SiteLink>
        </section>
      )}
      {available && (
        <>
          {!purchasesOpen && (
            <p className="prose" role="status">
              {t("Billing is disabled. No purchases are available.")}
            </p>
          )}
          <div className="comparison" aria-label={t("Available licences")}>
            {plans?.map((plan) => {
              const price = sterlingPrice(plan.prices)

              if (!price) {
                return null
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
                    <bdi>
                      {new Intl.NumberFormat(locale, {
                        style: "currency",
                        currency: "GBP",
                        currencyDisplay: "narrowSymbol",
                      }).format(price.amountMinor / 100)}
                    </bdi>
                  </p>
                  <p className="note">
                    {t(
                      plan.kind === "monthly"
                        ? "Billed monthly"
                        : "One-time licence",
                    )}
                  </p>
                </article>
              )
            })}
          </div>
          {indicative && (
            <p className="note" style={{ marginBlock: 24 }}>
              {t(
                "Prices are shown in GBP for reference. Payment is collected in USD; the final total and tax are shown at checkout.",
              )}
            </p>
          )}
          {purchasesOpen && (
            <p className="note" style={{ marginBlock: 24 }}>
              {t(
                "Select and purchase a licence in your account. Final tax is shown at checkout.",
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
        <h3>{t("Something one of a kind?")}</h3>
        <SiteButton className="btn btn-outline" onClick={custom}>
          {t("Explore custom shows")}
        </SiteButton>
      </div>
    </div>
  )
}
