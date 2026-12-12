import { useEffect, useState } from "react"
import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { useTranslation } from "react-i18next"
import { getRole, getToken } from "@razzia/web/lib/session"
import { SESSION_ROLES } from "@razzia/common/constants"

type Channel = "web" | "voice" | "whatsapp"
interface Options {
  games: Array<{ id: string; title: string; paid: boolean }>
  channels: Record<Channel, boolean> & { native?: boolean }
  phone: string | null
  whatsapp: string | null
}
interface Credential {
  ok: boolean
  code?: string
  expires?: number
}
const enabled = import.meta.env.VITE_TADAZZ_AI_SUPPORT_ENABLED === "true"
async function supportRequest<T>(path: string, body?: object): Promise<T> {
  const token = getToken()

  if (!token) {
    throw new Error("Sign in required")
  }

  const response = await fetch(`/api/support/${path}`, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  })

  if (!response.ok) {
    throw new Error("Support unavailable")
  }

  return response.json() as Promise<T>
}

export function SupportAccess({
  onNativeGame,
  onGameChange,
}: {
  onNativeGame?: (gameId: string) => void
  onGameChange?: () => void | Promise<void>
} = {}) {
  const { i18n } = useTranslation("tadazzSite")
  const he = (i18n.resolvedLanguage ?? i18n.language).startsWith("he")
  const tr = (en: string, heb: string) => (he ? heb : en)
  const [options, setOptions] = useState<Options | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [game, setGame] = useState("")
  const [busy, setBusy] = useState(false)
  const [credential, setCredential] = useState<{
    channel: Channel
    code: string
    expires: number
  } | null>(null)
  const [status, setStatus] = useState("")
  useEffect(() => {
    if (!enabled || getRole() !== SESSION_ROLES.MANAGER) {
      return
    }

    let cancelled = false
    void supportRequest<Options>("options")
      .then((data) => {
        if (cancelled || !Array.isArray(data.games)) {
          return
        }

        setOptions(data)
        setGame(
          data.games.find((g) => g.paid)?.id ?? data.games.at(0)?.id ?? "",
        )
      })
      .catch(() => {
        /* Existing human chat remains available. */
      })

    return () => {
      cancelled = true
    }
  }, [])
  useEffect(() => {
    if (!credential) {
      return
    }

    const timer = window.setTimeout(
      () => setCredential(null),
      Math.max(0, credential.expires - Date.now()),
    )

    return () => window.clearTimeout(timer)
  }, [credential])

  if (!options) {
    return null
  }

  const selected = options.games.find((g) => g.id === game)
  const request = async (channel: Channel) => {
    if (!selected?.paid || busy) {
      return
    }

    setBusy(true)
    setStatus("")
    setCredential(null)

    try {
      const res = await supportRequest<Credential>("code", {
        gameId: game,
        channel,
      })

      if (
        !res.ok ||
        typeof res.code !== "string" ||
        typeof res.expires !== "number"
      ) {
        throw Error("Unavailable")
      }

      setCredential({
        channel,
        code: channel === "voice" ? res.code : `TADAZZ SUPPORT ${res.code}`,
        expires: res.expires,
      })
    } catch {
      setStatus(
        tr(
          "Unable to create a code. You can still use human support.",
          "לא ניתן ליצור קוד. אפשר עדיין לפנות לתמיכה האנושית.",
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  const reportPayment = async () => {
    if (!game || busy) {
      return
    }

    setBusy(true)
    setStatus("")

    try {
      const r = await supportRequest<{ ok: boolean }>("intake", {
        gameId: game,
        reason: "payment",
      })

      if (!r.ok) {
        throw Error("Unavailable")
      }

      setStatus(
        tr(
          "Your payment issue was recorded for human review.",
          "בעיית התשלום תועדה לבדיקה אנושית.",
        ),
      )
    } catch {
      setStatus(
        tr(
          "Please use the human chat below or email us.",
          "אנא פנו בצ׳אט האנושי או במייל.",
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tadazz-support-access" dir={he ? "rtl" : "ltr"}>
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        className="tadazz-support-access-toggle"
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          setExpanded(!expanded)
          setCredential(null)
          setStatus("")
        }}
      >
        {tr("AI support for paid games", "תמיכה חכמה למשחקים בתשלום")}{" "}
        <span aria-hidden>{expanded ? "−" : "+"}</span>
      </TadazzButton>
      {expanded && (
        <div className="tadazz-support-access-body">
          <small>
            {tr(
              "Select your game. The AI can only help with Tadazz. Human support remains available below.",
              "בחרו את המשחק. הסוכן מסייע רק בנושאי Tadazz. התמיכה האנושית זמינה בהמשך.",
            )}
          </small>
          <label>
            {tr("Your game", "המשחק שלך")}
            <select
              value={game}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value
                setBusy(true)
                void Promise.resolve(onGameChange?.())
                  .then(() => {
                    setGame(next)
                    setCredential(null)
                    setStatus("")
                  })
                  .catch(() =>
                    setStatus(
                      tr(
                        "Unable to change games. Please try again.",
                        "לא ניתן להחליף משחק. נסו שוב.",
                      ),
                    ),
                  )
                  .finally(() => setBusy(false))
              }}
            >
              {!options.games.length && (
                <option value="">
                  {tr("No saved games", "אין משחקים שמורים")}
                </option>
              )}
              {options.games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                  {g.paid
                    ? ""
                    : tr(" — no active licence", " — ללא רישיון פעיל")}
                </option>
              ))}
            </select>
          </label>
          {selected?.paid && (
            <div className="tadazz-support-channel-actions">
              {options.channels.native &&
                import.meta.env.VITE_TADAZZ_NATIVE_SUPPORT_ENABLED === "true" &&
                onNativeGame && (
                  <TadazzButton
                    variant="unstyled"
                    classNameContent="contents"
                    type="button"
                    disabled={busy}
                    onClick={() => onNativeGame(game)}
                  >
                    {tr("Ask Tadazz here", "שאלו את Tadazz כאן")}
                  </TadazzButton>
                )}
              {options.channels.web && (
                <TadazzButton
                  variant="unstyled"
                  classNameContent="contents"
                  type="button"
                  disabled={busy}
                  onClick={() => void request("web")}
                >
                  {tr("Chat", "צ׳אט")}
                </TadazzButton>
              )}
              {options.channels.voice && options.phone && (
                <TadazzButton
                  variant="unstyled"
                  classNameContent="contents"
                  type="button"
                  disabled={busy}
                  onClick={() => void request("voice")}
                >
                  {tr("Phone", "טלפון")}
                </TadazzButton>
              )}
              {options.channels.whatsapp && options.whatsapp && (
                <TadazzButton
                  variant="unstyled"
                  classNameContent="contents"
                  type="button"
                  disabled={busy}
                  onClick={() => void request("whatsapp")}
                >
                  WhatsApp
                </TadazzButton>
              )}
            </div>
          )}
          {selected && !selected.paid && (
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              disabled={busy}
              onClick={() => void reportPayment()}
            >
              {tr(
                "I paid but cannot access my game",
                "שילמתי ואין לי גישה למשחק",
              )}
            </TadazzButton>
          )}
          {credential && (
            <div className="tadazz-support-code">
              <small>
                {credential.channel === "voice"
                  ? tr(
                      "Call the support number and enter this one-time code using the keypad.",
                      "חייגו למספר התמיכה והקישו את הקוד החד־פעמי.",
                    )
                  : tr(
                      "Send this one-time code in the support conversation. Do not share it with others.",
                      "שלחו את הקוד החד־פעמי בשיחת התמיכה בלבד. אל תשתפו אותו עם אחרים.",
                    )}
              </small>
              <code dir="ltr">{credential.code}</code>
              <div className="tadazz-support-channel-actions">
                <TadazzButton
                  variant="unstyled"
                  classNameContent="contents"
                  type="button"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(credential.code)
                      .then(() => setStatus(tr("Copied", "הועתק")))
                      .catch(() =>
                        setStatus(
                          tr(
                            "Select and copy the code",
                            "בחרו והעתיקו את הקוד",
                          ),
                        ),
                      )
                  }
                >
                  {tr("Copy code", "העתקת קוד")}
                </TadazzButton>
                {credential.channel === "voice" &&
                  /^\+?[0-9]{8,15}$/.test(options.phone ?? "") && (
                    <a href={`tel:${options.phone}`}>{options.phone}</a>
                  )}
                {credential.channel === "whatsapp" &&
                  /^\+?[0-9]{8,15}$/.test(options.whatsapp ?? "") && (
                    <a
                      href={`https://wa.me/${options.whatsapp?.replace(/^\+/, "")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {tr("Open WhatsApp", "פתיחת WhatsApp")}
                    </a>
                  )}
              </div>
            </div>
          )}
          {status && <small role="status">{status}</small>}
        </div>
      )}
    </div>
  )
}
