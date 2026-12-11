import { useState } from "react"
import { useTranslation } from "react-i18next"
import { siteRequest } from "../../adapters/client"
import { SiteButton } from "../shared/SiteButton"
import { Card, Badge } from "@razzia/extensions/platform-ui"

interface Incident {
  id: string
  severity: string
  code: string
  evidence: string
  created: number
  account: string
  game: string
  acknowledged?: number | null
}

interface Intake {
  id: string
  channel: string
  reason: string
  created: number
  account: string | null
  game: string | null
  ack: number | null
}

interface Overview {
  incidents: Incident[]
  intake: Intake[]
  sessions: Array<{ channel: string; state: string; count: number }>
  delivery: Array<{ channel: string; state: string; count: number }>
  usage: {
    day: { voice: number; turns: number; cost: number }
    month: { voice: number; turns: number; cost: number }
  }
}

async function call<T>(path: string, body: object): Promise<T> {
  return siteRequest<T>(`/api/support/operator/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export function SupportOperations() {
  const { i18n } = useTranslation("tadazzSite")
  const he = (i18n.resolvedLanguage ?? i18n.language).startsWith("he")
  const tr = (en: string, heb: string) => (he ? heb : en)
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const [data, setData] = useState<Overview | null>(null)
  const [status, setStatus] = useState("")
  const [contact, setContact] = useState<{
    id: string
    channel: string
    actor: string
  } | null>(null)

  if (import.meta.env.VITE_TADAZZ_AI_SUPPORT_ENABLED !== "true") {
    return null
  }

  const refresh = async () => {
    setBusy(true)
    setStatus("")

    try {
      setData(await call<Overview>("overview", {}))
    } catch {
      setStatus(
        tr(
          "Support operations unavailable or not authorized.",
          "ניהול התמיכה אינו זמין או שאין הרשאה.",
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  const operate = async (path: string, body: object) => {
    setBusy(true)
    setStatus("")

    try {
      const r = await call<{
        ok?: boolean
        contact?: { channel: string; actor: string } | null
      }>(path, body)

      if (r.contact && "id" in body && typeof body.id === "string") {
        setContact({ id: body.id, ...r.contact })
        setStatus(tr("Contact loaded", "פרטי הערוץ נטענו"))
      } else if (r.ok === true) {
        setStatus(tr("Updated", "עודכן"))
        setData(await call<Overview>("overview", {}))
      } else {
        setStatus(
          tr("No contact or action available", "אין פרטי קשר או פעולה זמינה"),
        )
      }
    } catch {
      setStatus(tr("Action failed", "הפעולה נכשלה"))
    } finally {
      setBusy(false)
    }
  }
  const when = (n: number) => new Date(n).toLocaleString(he ? "he-IL" : "en-GB")

  return (
    <Card className="activity-table-card" dir={he ? "rtl" : "ltr"}>
      <SiteButton
        variant="secondary"
        onClick={() => {
          setOpened(!opened)
          setContact(null)

          if (!opened) {
            void refresh()
          }
        }}
      >
        {tr("AI support operations", "ניהול תמיכה חכמה")}
      </SiteButton>
      {opened && (
        <div style={{ display: "grid", gap: 12, padding: 12 }}>
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <strong>
              {tr("Support queue and delivery", "תור תמיכה ומסירה")}
            </strong>
            <SiteButton
              variant="secondary"
              disabled={busy}
              onClick={() => void refresh()}
            >
              {tr("Refresh", "רענון")}
            </SiteButton>
          </div>
          {status && <p role="status">{status}</p>}
          {data && (
            <>
              <p>
                {tr(
                  "Estimated reservation (not provider invoice)",
                  "שריון עלות משוער (לא חשבונית ספק)",
                )}
                : {"$"}
                {(data.usage.day.cost / 1e6).toFixed(2)} / 24h · {"$"}
                {(data.usage.month.cost / 1e6).toFixed(2)} / 30d
              </p>
              <p>
                {data.sessions
                  .map((s) => `${s.channel} ${s.state}: ${s.count}`)
                  .join(" · ") ||
                  tr("No active AI sessions", "אין שיחות AI פעילות")}
              </p>
              <p>
                {data.delivery
                  .map((d) => `${d.channel} ${d.state}: ${d.count}`)
                  .join(" · ") ||
                  tr("No alert deliveries", "אין משלוחי התראות")}
              </p>
              <h3>{tr("Urgent incidents", "אירועים דחופים")}</h3>
              {data.incidents.length === 0 && (
                <p>{tr("No incidents", "אין אירועים")}</p>
              )}
              {data.incidents.map((i) => (
                <div
                  key={i.id}
                  style={{
                    borderBlockEnd: "1px solid #8884",
                    paddingBlock: 8,
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <div>
                    <Badge tone={i.severity === "P0" ? "danger" : "warning"}>
                      {i.severity}
                    </Badge>{" "}
                    {i.code.replaceAll("_", " ")} ·{" "}
                    {i.evidence.replaceAll("_", " ")}
                  </div>
                  <small>
                    {when(i.created)} · {i.account.slice(0, 12)}… /{" "}
                    {i.game.slice(0, 12)}… · {i.id}
                  </small>
                  <SiteButton
                    variant="secondary"
                    disabled={busy || Boolean(i.acknowledged)}
                    onClick={() => void operate("ack", { incidentId: i.id })}
                  >
                    {i.acknowledged
                      ? tr("Acknowledged", "אושר")
                      : tr("Acknowledge", "אישור קבלה")}
                  </SiteButton>
                </div>
              ))}
              <h3>{tr("Human review", "טיפול אנושי")}</h3>
              {data.intake.map((i) => (
                <div
                  key={i.id}
                  style={{
                    borderBlockEnd: "1px solid #8884",
                    paddingBlock: 8,
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <div>
                    {i.channel} · {i.reason.replaceAll("_", " ")} ·{" "}
                    {when(i.created)}
                  </div>
                  <small>
                    {i.account ?? "—"} / {i.game ?? "—"}
                  </small>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <SiteButton
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void operate("intake", { id: i.id, action: "contact" })
                      }
                    >
                      {tr("Contact reference", "פרטי ערוץ")}
                    </SiteButton>
                    <SiteButton
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void operate("intake", { id: i.id, action: "takeover" })
                      }
                    >
                      {tr("Human takeover", "השתלטות אנושית")}
                    </SiteButton>
                    <SiteButton
                      variant="secondary"
                      disabled={busy || Boolean(i.ack)}
                      onClick={() =>
                        void operate("intake", { id: i.id, action: "ack" })
                      }
                    >
                      {tr("Acknowledge", "אישור קבלה")}
                    </SiteButton>
                  </div>
                  {contact?.id === i.id && (
                    <small dir="ltr">
                      {contact.channel === "whatsapp" &&
                      /^[1-9]\d{7,14}$/.test(contact.actor) ? (
                        <a
                          href={`https://wa.me/${contact.actor}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          WhatsApp
                        </a>
                      ) : (
                        contact.actor
                      )}
                    </small>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </Card>
  )
}
