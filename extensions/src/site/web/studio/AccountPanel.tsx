import { SiteLink } from "../shared/SiteLink"
import { useQuery } from "@tanstack/react-query"
import { isEventLicence } from "@razzia/extensions/core"
import { EventLicenceCards, useLicenceSnapshot } from "./EventLicences"
import type { QuizMeta } from "./MyGames"
import i18n from "i18next"
import { useTranslation } from "react-i18next"
import { siteKey, siteRequest, type Account } from "../../adapters/client"
import { siteLanguages, useSiteText } from "../../locales"
import { Badge, Card, Select } from "@razzia/extensions/platform-ui"
import { AccountBilling } from "@razzia/web/features/manager/billing"
import {
  hostSessionStorage,
  readHostCheckout,
} from "@razzia/web/features/manager/billing/host-checkout-continuation"
import { siteBillingUi } from "./billing-ui"
import type { CSSProperties } from "react"

export function AccountPanel({
  account,
  games,
}: {
  account: Account
  games: QuizMeta[]
}) {
  const t = useSiteText()
  const { t: upstream } = useTranslation()
  const config = useQuery({
    queryKey: siteKey(account.id, "billing-config"),
    queryFn: ({ signal }) =>
      siteRequest<{ enabled: boolean }>("/api/billing/config", { signal }),
  })
  const capacity = useLicenceSnapshot(account.id)
  const returnQuiz = readHostCheckout(hostSessionStorage(), account.id)?.quizId
  const billingEnabled = config.data?.enabled === true
  const availableCapacity =
    billingEnabled && capacity.data?.configured ? capacity.data : undefined
  const failed = config.isError || (billingEnabled && capacity.isError)
  let notice = "Online purchases are currently unavailable."

  if (config.isPending || (billingEnabled && capacity.isPending)) {
    notice = "Please wait…"
  } else if (failed) {
    notice = "Could not load your plans."
  } else if (availableCapacity) {
    notice = "Manage your plans below."
  }

  return (
    <>
      <div className="pagehead">
        <h1>{t("Account & licences")}</h1>
      </div>
      {capacity.data?.eventLicences && (
        <EventLicenceCards
          accountId={account.id}
          games={games}
          licences={capacity.data.eventLicences}
        />
      )}
      {availableCapacity && (
        <Card
          className="site-account-card site-account-billing"
          style={
            {
              "--color-foreground": "var(--tds-text)",
              "--color-muted-foreground": "var(--tds-muted-text)",
              "--color-muted": "var(--tds-surface)",
            } as CSSProperties
          }
        >
          <AccountBilling ui={siteBillingUi} hostQuizId={returnQuiz} />
        </Card>
      )}
      <div className="site-account-grid">
        <Card className="site-account-card">
          <h2>{t("My account")}</h2>
          <>
            <p>{account.email}</p>
            <Badge tone={account.verified ? "success" : "warning"}>
              {t(account.verified ? "Email verified" : "Email unverified")}
            </Badge>
          </>
          <Select
            label={t("Language")}
            value={i18n.resolvedLanguage?.split("-")[0] ?? "en"}
            onChange={(event) => void i18n.changeLanguage(event.target.value)}
          >
            {siteLanguages.map((language) => (
              <option key={language} value={language}>
                {language.toUpperCase()}
              </option>
            ))}
          </Select>
          <SiteLink className="btn ghost" href="/forgot">
            {t("Reset password")}
          </SiteLink>
        </Card>
        <Card className="site-account-card">
          <h2>{t("Licences & capacity")}</h2>
          <p role={failed ? "alert" : "status"}>{t(notice)}</p>
          {availableCapacity &&
            availableCapacity.grants
              .filter((grant) => !isEventLicence(grant.planId))
              .map((grant) => (
                <article className="site-grant" key={grant.id}>
                  <p>
                    {upstream("extensions:billing.remaining", {
                      count: grant.remainingGames,
                      games: grant.remainingGames,
                      participants: grant.participants,
                    })}
                  </p>
                  {grant.expiresAt && (
                    <p>
                      {new Date(grant.expiresAt).toLocaleDateString(
                        i18n.resolvedLanguage,
                      )}
                    </p>
                  )}
                </article>
              ))}
          {availableCapacity && (
            <SiteLink className="btn ghost" href="/studio/legacy">
              {t("Existing account management")}
            </SiteLink>
          )}
        </Card>
      </div>
    </>
  )
}
