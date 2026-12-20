import { SiteLink } from "../shared/SiteLink"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { isEventLicence } from "@razzia/extensions/core"
import { EventLicenceCards, useLicenceSnapshot } from "./EventLicences"
import type { QuizMeta } from "./MyGames"
import i18n from "i18next"
import { useTranslation } from "react-i18next"
import {
  SiteApiError,
  siteKey,
  siteRequest,
  type Account,
} from "../../adapters/client"
import { siteLanguages, useSiteText } from "../../locales"
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
} from "@razzia/extensions/platform-ui"
import { AccountBilling } from "@razzia/web/features/manager/billing"
import {
  hostSessionStorage,
  readHostCheckout,
} from "@razzia/web/features/manager/billing/host-checkout-continuation"
import { siteBillingUi } from "./billing-ui"
import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type SyntheticEvent,
} from "react"

const SUPPORT_PHONE_COUNTRIES = [
  { code: "+972", label: "\u200E+972 (IL)", stripLeadingZero: true },
  { code: "+44", label: "\u200E+44 (UK)", stripLeadingZero: true },
  { code: "+1", label: "\u200E+1 (US/CA)", stripLeadingZero: false },
  { code: "+33", label: "\u200E+33 (FR)", stripLeadingZero: true },
  { code: "+49", label: "\u200E+49 (DE)", stripLeadingZero: true },
] as const

const CUSTOM_PHONE_CODE = "custom"

function splitSupportPhone(
  phone: string | null | undefined,
  language: string,
): { countryCode: string; digits: string } {
  if (phone) {
    const matched = SUPPORT_PHONE_COUNTRIES.find((entry) =>
      phone.startsWith(entry.code),
    )

    if (matched) {
      return {
        countryCode: matched.code,
        digits: phone.slice(matched.code.length),
      }
    }

    return { countryCode: CUSTOM_PHONE_CODE, digits: phone }
  }

  return {
    countryCode: language === "he" ? "+972" : "+44",
    digits: "",
  }
}

function buildSupportPhonePayload(
  countryCode: string,
  rawDigits: string,
): string {
  const trimmed = rawDigits.trim()

  if (!trimmed) {
    return ""
  }

  if (countryCode === CUSTOM_PHONE_CODE) {
    return trimmed
  }

  const compact = trimmed.replace(/[\s().\-\u2010-\u2015\u2212]+/gu, "")

  if (compact.startsWith("+") || compact.startsWith("00")) {
    return compact
  }

  const country = SUPPORT_PHONE_COUNTRIES.find(
    (entry) => entry.code === countryCode,
  )
  const local =
    country?.stripLeadingZero && compact.startsWith("0")
      ? compact.slice(1)
      : compact

  return `${countryCode}${local}`
}

function SupportPhoneSection({ account }: { account: Account }) {
  const t = useSiteText()
  const queryClient = useQueryClient()
  const headingId = useId()
  const resolvedLanguage = i18n.resolvedLanguage?.split("-")[0] ?? "en"
  const initial = splitSupportPhone(account.supportPhoneE164, resolvedLanguage)
  const [countryCode, setCountryCode] = useState(initial.countryCode)
  const [digits, setDigits] = useState(initial.digits)
  const [pendingAction, setPendingAction] = useState<"save" | "remove" | null>(
    null,
  )
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    const next = splitSupportPhone(account.supportPhoneE164, resolvedLanguage)
    setCountryCode(next.countryCode)
    setDigits(next.digits)
  }, [account.id, account.supportPhoneE164])

  const busy = pendingAction !== null

  const mapPhoneError = (error: unknown): string => {
    if (error instanceof SiteApiError) {
      if (error.code === "phone-already-in-use") {
        return t("This phone number is already linked to another account.")
      }

      if (error.code === "invalid-phone") {
        return t(
          "Enter a valid international phone number (for example +972501234567 or +447700900123).",
        )
      }

      if (error.code === "too-many-requests") {
        return t("Too many attempts. Please try again later.")
      }
    }

    return t("Your request could not be completed. Please try again.")
  }

  const handleSave = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    setStatusMessage(null)
    setErrorMessage(null)

    const payload = buildSupportPhonePayload(countryCode, digits)

    if (!payload) {
      setErrorMessage(
        t(
          "Enter a valid international phone number (for example +972501234567 or +447700900123).",
        ),
      )

      return
    }

    setPendingAction("save")

    try {
      await siteRequest<{ supportPhoneE164: string | null }>(
        "/api/accounts/me/support-phone",
        {
          method: "PATCH",
          body: JSON.stringify({ phone: payload }),
        },
      )
      await queryClient.invalidateQueries({
        queryKey: siteKey(account.id, "profile"),
      })
      setStatusMessage(t("Support phone number saved."))
    } catch (error) {
      setErrorMessage(mapPhoneError(error))
    } finally {
      setPendingAction(null)
    }
  }

  const handleRemove = async () => {
    setStatusMessage(null)
    setErrorMessage(null)
    setPendingAction("remove")

    try {
      await siteRequest<{ supportPhoneE164: string | null }>(
        "/api/accounts/me/support-phone",
        {
          method: "PATCH",
          body: JSON.stringify({ phone: null }),
        },
      )
      await queryClient.invalidateQueries({
        queryKey: siteKey(account.id, "profile"),
      })
      setDigits("")
      setStatusMessage(t("Support phone number removed."))
    } catch (error) {
      setErrorMessage(mapPhoneError(error))
    } finally {
      setPendingAction(null)
    }
  }

  const placeholders: Record<string, string> = {
    [CUSTOM_PHONE_CODE]: "+447700900123",
    "+972": "50-123-4567",
    "+44": "7700 900123",
  }
  const placeholder = placeholders[countryCode] ?? "555 123 4567"

  return (
    <section
      aria-labelledby={headingId}
      style={{
        display: "grid",
        gap: "var(--tds-space-3)",
        paddingBlockStart: "var(--tds-space-3)",
        borderBlockStart: "1px solid var(--tds-border, rgba(148,163,184,0.25))",
      }}
    >
      <h3
        id={headingId}
        style={{ margin: 0, fontSize: "1rem", fontWeight: 600 }}
      >
        {t("Support phone number")}
      </h3>
      <p style={{ fontSize: "0.875rem", color: "var(--tds-muted-text)" }}>
        {t(
          "Used to recognize your account automatically when you call or message Tadazz support on WhatsApp for an active licence. Sensitive actions still require extra verification.",
        )}
      </p>
      {account.supportPhoneE164 && (
        <p style={{ fontSize: "0.875rem" }}>
          {t("Saved number")}:{" "}
          <bdi dir="ltr" style={{ fontWeight: 600 }}>
            {account.supportPhoneE164}
          </bdi>
        </p>
      )}
      <form
        onSubmit={(event) => void handleSave(event)}
        style={{ display: "grid", gap: "var(--tds-space-3)" }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(10.5rem, 1fr))",
            gap: "var(--tds-space-3)",
            alignItems: "start",
          }}
        >
          <Select
            label={t("Country code")}
            value={countryCode}
            disabled={busy}
            onChange={(event) => {
              setCountryCode(event.target.value)
              setErrorMessage(null)
              setStatusMessage(null)
            }}
          >
            {SUPPORT_PHONE_COUNTRIES.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.label}
              </option>
            ))}
            <option value={CUSTOM_PHONE_CODE}>{t("Custom (+...)")}</option>
          </Select>
          <Input
            label={t("Phone number")}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            placeholder={placeholder}
            value={digits}
            disabled={busy}
            error={errorMessage ?? undefined}
            onChange={(event) => {
              setDigits(event.target.value)
              setErrorMessage(null)
              setStatusMessage(null)
            }}
          />
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "var(--tds-space-2)",
            alignItems: "center",
          }}
        >
          <Button
            type="submit"
            variant="primary"
            loading={pendingAction === "save"}
            disabled={busy || !digits.trim()}
          >
            {t("Save")}
          </Button>
          {account.supportPhoneE164 && (
            <Button
              type="button"
              variant="ghost"
              loading={pendingAction === "remove"}
              disabled={busy}
              onClick={() => void handleRemove()}
            >
              {t("Remove")}
            </Button>
          )}
        </div>
        {statusMessage && (
          <p role="status" style={{ fontSize: "0.875rem" }}>
            {statusMessage}
          </p>
        )}
      </form>
    </section>
  )
}

function DisplayNameForm({ account }: { account: Account }) {
  const t = useSiteText()
  const queryClient = useQueryClient()
  const [name, setName] = useState(account.displayName ?? "")
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const trimmed = name.trim()
  const invalid = trimmed.includes("@")

  async function save(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || invalid || trimmed === (account.displayName ?? "")) return
    setPending(true)
    setFailed(false)
    try {
      const result = await siteRequest<{ displayName: string | null }>(
        "/api/accounts/me/display-name",
        {
          method: "PATCH",
          body: JSON.stringify({ displayName: trimmed || null }),
        },
        account.id,
      )
      queryClient.setQueryData<Account>(
        siteKey(account.id, "profile"),
        (old) =>
          old?.id === account.id
            ? { ...old, displayName: result.displayName }
            : old,
      )
      setName(result.displayName ?? "")
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="profile-name-form" onSubmit={save}>
      <Input
        label={t("Display name")}
        name="displayName"
        autoComplete="name"
        dir="auto"
        value={name}
        maxLength={60}
        disabled={pending}
        onChange={(event) => {
          setFailed(false)
          setName(event.target.value)
        }}
      />
      <Button
        type="submit"
        disabled={pending || invalid || trimmed === (account.displayName ?? "")}
      >
        {t("Save")}
      </Button>
      {invalid && (
        <p role="alert">{t("Enter a name, not an email address.")}</p>
      )}
      {failed && <p role="alert">{t("Save failed. Try again.")}</p>}
    </form>
  )
}

export function AccountPanel({
  account,
  games,
  gamesError,
  retryGames,
}: {
  account: Account
  games: QuizMeta[]
  gamesError: boolean
  retryGames: () => Promise<unknown>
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
  }

  return (
    <>
      <div className="pagehead">
        <h1>{t("Account & licences")}</h1>
      </div>
      {gamesError && Boolean(capacity.data?.eventLicences?.length) && (
        <Card className="site-account-card">
          <p role="alert">{t("Could not load your games")}</p>
          <Button onClick={() => void retryGames()}>{t("Retry")}</Button>
        </Card>
      )}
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
          <DisplayNameForm key={account.id} account={account} />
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
          <SupportPhoneSection account={account} />
          <SiteLink className="btn ghost" href="/forgot">
            {t("Reset password")}
          </SiteLink>
        </Card>
        <Card className="site-account-card">
          <h2>{t("Licences & capacity")}</h2>
          {(!availableCapacity || failed) && (
            <p role={failed ? "alert" : "status"}>{t(notice)}</p>
          )}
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
