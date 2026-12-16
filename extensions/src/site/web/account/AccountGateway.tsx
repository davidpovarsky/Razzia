import { Button as TadazzButton, Input } from "@razzia/extensions/platform-ui"
import { SiteLink } from "../shared/SiteLink"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { SiteButton } from "../shared/SiteButton"
import { useEffect, useRef, useState, type SubmitEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { getClientId, setToken } from "@razzia/web/lib/session"
import { leaveManagedClientMode } from "@razzia/web/lib/managed-client-session"
import { socketClient } from "@razzia/web/features/game/contexts/socket-context"
import { ReferenceCanvas } from "../shared/ReferenceCanvas"
import { accountStyle } from "../../themes/account"
import {
  catalogueEditSelection,
  hasManagerSession,
  installCatalogueCopy,
  safeReturnTo,
  SiteApiError,
} from "../../adapters/client"
import { useSiteText } from "../../locales"
import {
  browserConsentLoginHandoff,
  CONSENT_PATH,
} from "../../../components/oauth-consent/login-handoff"
import {
  orderedSocialProviders,
  socialLoginRequest,
  type SocialLoginResult,
  type SocialProvider,
} from "./social-login"
import "./social-provider-fonts.css"
import { browserActivity, observeActivity } from "../activity/browser-telemetry"

type Step = "login" | "register" | "verify" | "forgot" | "reset"
const catalogueContinuationKey = "tadazz.catalogue-continuation"
const catalogueContinuationLifetime = 10 * 60 * 1000

function rememberCatalogueContinuation(destination: string, accountId: string) {
  try {
    window.sessionStorage.setItem(
      catalogueContinuationKey,
      JSON.stringify({ destination, accountId, startedAt: Date.now() }),
    )
  } catch {
    // A blocked session store does not prevent completing the current request.
  }
}

function clearCatalogueContinuation() {
  try {
    window.sessionStorage.removeItem(catalogueContinuationKey)
  } catch {
    // Session storage is optional when the auth page stays open.
  }
}

function continuingCatalogueAccount(destination: string): string | undefined {
  try {
    const pending = JSON.parse(
      window.sessionStorage.getItem(catalogueContinuationKey) ?? "null",
    ) as { destination: string; accountId: string; startedAt: number } | null
    const elapsed = Date.now() - (pending?.startedAt ?? 0)

    if (
      pending?.destination === destination &&
      elapsed >= 0 &&
      elapsed < catalogueContinuationLifetime &&
      hasManagerSession() &&
      pending.accountId === getClientId()
    ) {
      return pending.accountId
    }
  } catch {
    // Discard an unreadable or stale handoff.
  }

  clearCatalogueContinuation()

  return undefined
}

const routeStep = (): Step => {
  const part = window.location.pathname.split("/").at(-1)

  return (() => {
    if (part === "signup") {
      return "register"
    }

    if (part === "verify" || part === "forgot" || part === "reset") {
      return part
    }

    return "login"
  })()
}
const titles: Record<Step, string> = {
  login: "Welcome back.",
  register: "Create your account.",
  verify: "Check your inbox.",
  forgot: "Reset your password.",
  reset: "Set a new password.",
}
const actions: Record<Step, string> = {
  login: "Log in",
  register: "Create free account",
  verify: "Verify email",
  forgot: "Send reset code",
  reset: "Reset password",
}
const descriptions: Record<Step, string> = {
  login: "Sign in to manage your games and prepare your shows.",
  register: "Create a personal workspace for your TADAZZ games.",
  verify:
    "Enter your email, registration password and the six-digit code from your inbox.",
  forgot: "Enter your email to request a password reset code.",
  reset: "Enter your reset code and choose a new password.",
}
const errorCopy: Record<string, string> = {
  "invalid-credentials":
    "That email or password does not match a verified account.",
  "invalid-or-expired-code": "The code is incorrect or has expired.",
  "too-many-requests": "Too many attempts. Please try again later.",
  "accounts-disabled": "Account service is unavailable.",
  "social-session-expired": "Your sign-in attempt expired. Please start again.",
  "social-provider-unavailable":
    "This sign-in method is unavailable. Please use email.",
  "social-email-required":
    "A verified email address is required. Please use email sign-in.",
  "social-email-verification-required":
    "For this Google email address, create a Tadazz account with email and verify it first. Then choose Google again and confirm your Tadazz password to connect it.",
  "social-account-unavailable":
    "Please verify your existing account or contact support before connecting it.",
  "social-link-required":
    "Please try again and confirm your existing account password.",
}

export function AccountGateway() {
  const t = useSiteText()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>(routeStep)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [available, setAvailable] = useState<boolean | null>(null)
  const [providers, setProviders] = useState<SocialProvider[]>([])
  const [linkProvider, setLinkProvider] = useState<SocialProvider | null>(null)
  const completion = useRef<Promise<SocialLoginResult> | null>(null)
  const catalogueCompletion = useRef<Promise<void> | null>(null)
  const returnTo = safeReturnTo(
    new URLSearchParams(window.location.search).get("returnTo"),
  )

  const selectedGame = catalogueEditSelection(returnTo)
  const creating = returnTo === "/studio/create"
  const contextual = creating || Boolean(selectedGame)
  const submitting = useRef(false)
  const registrationJourney = useRef(step === "register")
  const trackSignupExit = () => {
    if (
      registrationJourney.current &&
      (step === "register" || step === "verify") &&
      !submitting.current &&
      !busy
    ) {
      registrationJourney.current = false

      if (
        observeActivity("auth.signup.abandoned", {
          definition: "explicit_exit_before_verification",
          step,
        })
      ) {
        void browserActivity().flushBeforeNavigation()
      }
    }
  }
  const title = (() => {
    if (step === "register") {
      if (selectedGame) {
        return "Make this game yours."
      }

      if (creating) {
        return "Let's create your first game."
      }
    }

    return titles[step]
  })()
  const description = descriptions[step]
  const action =
    step === "login" && contextual ? "Log in and continue" : actions[step]
  const submitLabel = (() => {
    if (busy) {
      return "Please wait…"
    }

    return linkProvider ? "Connect account" : action
  })()
  const backTo = selectedGame
    ? `/?view=product&game=${encodeURIComponent(selectedGame.id)}`
    : "/"

  useEffect(() => {
    let active = true
    const handoff = browserConsentLoginHandoff()

    if (returnTo !== CONSENT_PATH) {
      handoff.clear()
    }

    const onSessionChange = (event: StorageEvent) => {
      if (
        event.storageArea === window.localStorage &&
        (!event.key || event.key === "token")
      ) {
        handoff.clear()
      }
    }
    window.addEventListener("storage", onSessionChange)
    const controller = new AbortController()
    void fetch("/api/auth/mode", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("accounts-unavailable")
        }

        const mode = (await response.json()) as {
          accountsEnabled: unknown
          socialProviders?: unknown
        }

        if (active) {
          setAvailable(mode.accountsEnabled === true)
          setProviders(
            mode.accountsEnabled
              ? orderedSocialProviders(
                  mode.socialProviders,
                  navigator.userAgent,
                )
              : [],
          )
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvailable(false)
        }
      })
    const social = new URLSearchParams(window.location.search).get("social")

    const catalogueAccount = continuingCatalogueAccount(returnTo)

    if (selectedGame && catalogueAccount) {
      setBusy(true)
      catalogueCompletion.current ??= finishCatalogueLogin(
        selectedGame.id,
        catalogueAccount,
        returnTo,
      )
    } else if (social === "complete") {
      setBusy(true)
      // StrictMode replays effects. Reuse this one exchange; never consume the
      // one-time completion cookie twice or abort an already accepted exchange.
      completion.current ??=
        socialLoginRequest<SocialLoginResult>("social/complete")
      void completion.current
        .then(async (result) => {
          if (!active) {
            return
          }

          if (
            result.status === "link_required" &&
            result.provider &&
            result.email
          ) {
            setLinkProvider(result.provider)
            setEmail(result.email)
            setPassword("")
            setNotice(
              "Confirm your existing password to connect this sign-in method to your account.",
            )
            setBusy(false)
          } else if (result.token) {
            await finishLogin(result.token, safeReturnTo(result.returnTo))
          } else {
            throw new Error("social-login-failed")
          }
        })
        .catch((failure: unknown) => {
          if (active) {
            setError(
              errorCopy[failure instanceof Error ? failure.message : ""] ??
                "Unable to complete sign-in. Please try again.",
            )
            setBusy(false)
          }
        })
    } else if (social === "cancelled" || social === "failed") {
      setError(
        social === "cancelled"
          ? "Sign-in was cancelled. You can try again or use email."
          : "Unable to complete sign-in. Please try again.",
      )
    }

    const onBack = () => {
      setStep(routeStep())
      setError("")
      setNotice("")
      setPassword("")
      setCode("")
    }
    window.addEventListener("popstate", onBack)

    return () => {
      active = false
      controller.abort()
      window.removeEventListener("popstate", onBack)
      window.removeEventListener("storage", onSessionChange)
    }
  }, [])

  const switchTo = (next: Step, message = "") => {
    if (next === "register") {
      registrationJourney.current = true
    } else if (next === "login" && !message) {
      trackSignupExit()
    }

    if (linkProvider) {
      void socialLoginRequest("social/cancel").catch(() => undefined)
      setLinkProvider(null)
      setPassword("")
    }

    setStep(next)
    setError("")
    setNotice(message)
    setCode("")
    window.history.pushState(
      null,
      "",
      `/${next === "register" ? "signup" : next}?returnTo=${encodeURIComponent(returnTo)}`,
    )
    window.dispatchEvent(new Event("tadazz:activity-route-changed"))
  }
  const finishCatalogueLogin = async (
    catalogueId: string,
    accountId: string,
    destination: string,
  ) => {
    const authPage = window.location.href
    const pageExit = new AbortController()
    const onPageExit = () => pageExit.abort()

    window.addEventListener("beforeunload", onPageExit)
    window.addEventListener("pagehide", onPageExit)

    try {
      const editor = await installCatalogueCopy(catalogueId, accountId).catch(
        () => undefined,
      )

      // Reload can interrupt the browser after the server saved the copy.
      // Only a receipt in the active document consumes this pending action.
      if (pageExit.signal.aborted || window.location.href !== authPage) {
        return
      }

      if (editor && hasManagerSession() && getClientId() === accountId) {
        clearCatalogueContinuation()
        window.location.replace(editor)
      } else {
        window.location.replace(destination)
      }
    } finally {
      window.removeEventListener("beforeunload", onPageExit)
      window.removeEventListener("pagehide", onPageExit)
    }
  }

  const finishLogin = async (token: string, destination = returnTo) => {
    await queryClient.cancelQueries()
    queryClient.clear()
    socketClient.disconnect()
    useManagerStore.getState().resetManager()
    setToken(token)
    leaveManagedClientMode()
    const pending = browserConsentLoginHandoff().resume({
      pathname: destination,
      searchStr: "",
    })

    if (pending) {
      window.location.assign(`${destination}?${new URLSearchParams(pending)}`)

      return
    }

    const selection = catalogueEditSelection(destination)

    if (selection) {
      const accountId = getClientId()
      rememberCatalogueContinuation(destination, accountId)
      catalogueCompletion.current ??= finishCatalogueLogin(
        selection.id,
        accountId,
        destination,
      )
      await catalogueCompletion.current

      return
    }

    window.location.assign(destination)
  }
  const beginSocial = async (provider: SocialProvider) => {
    if (busy || !available) {
      return
    }

    setBusy(true)
    setError("")

    try {
      const result = await socialLoginRequest<{ url: string }>(
        `${provider}/start`,
        { returnTo },
      )
      const url = new URL(result.url)
      const expected =
        provider === "google"
          ? "https://accounts.google.com"
          : "https://appleid.apple.com"

      if (url.origin !== expected) {
        throw new Error("social-login-failed")
      }

      window.location.assign(url.href)
    } catch (failure) {
      setError(
        errorCopy[failure instanceof Error ? failure.message : ""] ??
          "Unable to complete sign-in. Please try again.",
      )
      setBusy(false)
    }
  }
  const request = async (
    requestAction: Step | "resend",
    fields: Record<string, string>,
  ) => {
    const response = await fetch(`/api/accounts/${requestAction}`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    })
    const body = (await response.json().catch(() => ({}))) as {
      token?: string
      error?: string
    }

    if (!response.ok) {
      throw new SiteApiError(response.status, body.error ?? "request-failed")
    }

    return body
  }
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (submitting.current || busy || !available) {
      return
    }

    submitting.current = true
    setBusy(true)
    setError("")
    setNotice("")

    try {
      if (linkProvider) {
        const result = await socialLoginRequest<SocialLoginResult>(
          "social/complete",
          { password },
        )

        if (!result.token) {
          throw new Error("social-login-failed")
        }

        await finishLogin(result.token, safeReturnTo(result.returnTo))

        return
      }

      const fields: Record<string, string> = {
        email: email.trim().toLowerCase(),
      }

      if (step !== "forgot") {
        fields.password = password
      }

      if (step === "verify" || step === "reset") {
        fields.code = code
      }

      const result = await request(step, fields)

      if (step === "login") {
        if (!result.token) {
          throw new Error("missing-token")
        }

        await finishLogin(result.token)
      } else if (step === "register") {
        switchTo("verify", "Check your email for a six-digit code.")
      } else if (step === "verify") {
        registrationJourney.current = false

        if (contextual) {
          // Use the normal login endpoint only after successful verification.
          try {
            const login = await request("login", {
              email: fields.email,
              password,
            })

            if (!login.token) {
              throw new Error("missing-token")
            }

            await finishLogin(login.token)

            return
          } catch {
            // A verified account can still use normal login with the same destination.
          }
        }

        setPassword("")
        switchTo("login", "Email verified. You can now log in.")
      } else if (step === "forgot") {
        switchTo(
          "reset",
          "If your account exists, check your email for a reset code.",
        )
      } else {
        setPassword("")
        switchTo("login", "Password updated. Please log in.")
      }
    } catch (failure) {
      setError(
        errorCopy[failure instanceof Error ? failure.message : ""] ??
          "Your request could not be completed. Please try again.",
      )
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  const resend = async () => {
    if (busy || !email.trim() || !available) {
      return
    }

    setBusy(true)
    setError("")

    try {
      await request("resend", { email: email.trim().toLowerCase() })
      setNotice(
        "If your account needs verification, a new code has been requested.",
      )
    } catch {
      setError("Unable to resend right now.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <ReferenceCanvas variant="marketing">
      <style>{accountStyle}</style>
      <div className="account-page">
        <header className="account-header">
          <SiteLink
            href="/"
            aria-label={t("Home")}
            onClick={(event) => {
              if (
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                trackSignupExit()
              }
            }}
          >
            <img
              src="/tadazz-design-reference/marketing-logo.webp"
              alt="Tadazz"
            />
          </SiteLink>
          <SiteLink
            className="account-back"
            href={backTo}
            onClick={(event) => {
              if (
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                trackSignupExit()
              }
            }}
          >
            <ArrowLeft
              size={18}
              className="site-directional-icon"
              aria-hidden="true"
            />
            {t("Back to website")}
          </SiteLink>
        </header>
        <main className="account-main">
          <section className="account-card">
            {selectedGame && (
              <div className="account-selected-game">
                <img src={selectedGame.coverUrl} alt="" />
                <div>
                  <strong dir="auto">{t(selectedGame.title)}</strong>
                  <small>
                    {t("{{count}} questions", {
                      count: selectedGame.questionCount,
                    })}
                  </small>
                </div>
              </div>
            )}
            <h1>{t(title)}</h1>
            {step !== "register" && step !== "login" && (
              <p className="account-lead">{t(description)}</p>
            )}
            {(step === "login" || step === "register") &&
              !linkProvider &&
              providers.length > 0 && (
                <div className="account-social">
                  {providers.map((provider) => (
                    <TadazzButton
                      variant="unstyled"
                      classNameContent="contents"
                      type="button"
                      key={provider}
                      className={`account-social-button account-social-${provider}`}
                      disabled={busy || !available}
                      onClick={() => void beginSocial(provider)}
                    >
                      <img
                        src={`/auth-providers/${provider}.png`}
                        alt=""
                        aria-hidden="true"
                      />
                      <span>
                        {t(
                          provider === "google"
                            ? "Continue with Google"
                            : "Continue with Apple",
                        )}
                      </span>
                    </TadazzButton>
                  ))}
                  <p className="account-social-divider">
                    {t("Or use your email")}
                  </p>
                </div>
              )}
            <form
              className="account-fields"
              onSubmit={(event) => void submit(event)}
            >
              <Input
                label={t("Email address")}
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={email}
                readOnly={linkProvider !== null}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
              {step !== "forgot" && (
                <Input
                  label={t(step === "reset" ? "New password" : "Password")}
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete={
                    step === "login" || step === "verify"
                      ? "current-password"
                      : "new-password"
                  }
                  value={password}
                  disabled={busy}
                  onChange={(event) => setPassword(event.target.value)}
                />
              )}
              {(step === "verify" || step === "reset") && (
                <Input
                  label={t("Six-digit code")}
                  required
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={code}
                  disabled={busy}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/gu, "").slice(0, 6))
                  }
                />
              )}
              {error && (
                <p className="account-error" role="alert">
                  {t(error)}
                </p>
              )}
              {notice && (
                <p className="account-notice" role="status">
                  {t(notice)}
                </p>
              )}
              {available === false && (
                <p className="account-error" role="alert">
                  {t("Account service is unavailable.")}
                </p>
              )}
              <SiteButton
                type="submit"
                variant="primary"
                className="account-submit"
                disabled={busy || available !== true}
              >
                {t(submitLabel)}
                <ArrowRight
                  size={16}
                  className="site-directional-icon"
                  aria-hidden="true"
                />
              </SiteButton>
            </form>
            <div className="account-links">
              {(() => {
                if (linkProvider) {
                  return (
                    <SiteButton
                      disabled={busy}
                      variant="ghost"
                      className="account-link"
                      onClick={() => switchTo("login")}
                    >
                      {t("Cancel and use email")}
                    </SiteButton>
                  )
                }

                if (step === "login") {
                  return (
                    <>
                      <div className="account-switch">
                        <span>{t("New to Tadazz?")}</span>
                        <SiteButton
                          disabled={busy}
                          variant="ghost"
                          className="account-link"
                          onClick={() => switchTo("register")}
                        >
                          {t("Sign up free")}
                        </SiteButton>
                      </div>
                      <SiteButton
                        disabled={busy}
                        variant="ghost"
                        className="account-link"
                        onClick={() => switchTo("forgot")}
                      >
                        {t("Forgot password?")}
                      </SiteButton>
                      {error === errorCopy["invalid-credentials"] && (
                        <SiteButton
                          disabled={busy}
                          variant="ghost"
                          className="account-link"
                          onClick={() => switchTo("verify")}
                        >
                          {t("Verify email")}
                        </SiteButton>
                      )}
                    </>
                  )
                }

                return (
                  <>
                    {step === "register" ? (
                      <div className="account-switch">
                        <span>{t("Already have an account?")}</span>
                        <SiteButton
                          disabled={busy}
                          variant="ghost"
                          className="account-link"
                          onClick={() => switchTo("login")}
                        >
                          {t("Log in")}
                        </SiteButton>
                      </div>
                    ) : (
                      <SiteButton
                        disabled={busy}
                        variant="ghost"
                        className="account-link"
                        onClick={() => switchTo("login")}
                      >
                        {t("Back to login")}
                      </SiteButton>
                    )}
                    {step === "verify" && (
                      <SiteButton
                        disabled={busy || !email.trim()}
                        variant="ghost"
                        className="account-link"
                        onClick={() => void resend()}
                      >
                        {t("Resend code")}
                      </SiteButton>
                    )}
                  </>
                )
              })()}
            </div>
          </section>
        </main>
      </div>
    </ReferenceCanvas>
  )
}
