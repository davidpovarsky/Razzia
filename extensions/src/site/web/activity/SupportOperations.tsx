import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { siteRequest } from "../../adapters/client"
import { SiteButton } from "../shared/SiteButton"
import { Card, Badge, type StatusTone } from "@razzia/extensions/platform-ui"

interface IncidentDelivery {
  recipient: string
  channel: string
  state: string
  attempts: number
  sentAt: number | null
  deliveryAt: number | null
  errorCode: string | null
}

interface Incident {
  id: string
  severity: string
  code: string
  evidence: string
  created: number
  account: string
  game: string
  reminderCount?: number
  acknowledged?: number | null
  acknowledgedBy?: string | null
  deliveries?: IncidentDelivery[]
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

interface HandoffSummary {
  total: number
  unacknowledged: number
  byReason: Record<string, number>
  byChannel: Record<string, number>
}

interface Overview {
  channels?: {
    web: boolean
    whatsapp: boolean
    voice: boolean
    emailAlerts: boolean
    whatsappAlerts: boolean
  }
  limits?: {
    dailyMicroUsd: number
    monthlyMicroUsd: number
    emergencyDailyMicroUsd: number
    emergencyMonthlyMicroUsd: number
    maxSessions: number
  }
  incidents: Incident[]
  intake: Intake[]
  handoffSummary?: HandoffSummary
  sessions: Array<{ channel: string; state: string; count: number }>
  delivery: Array<{ channel: string; state: string; count: number }>
  usage: {
    day: { voice: number; turns: number; cost: number }
    month: { voice: number; turns: number; cost: number }
  }
}

interface OperatorCapabilities {
  enabled: boolean
  authorized: boolean
  owner: "owner_a" | "owner_b" | null
  channels: { web: boolean; whatsapp: boolean; voice: boolean }
}

async function call<T>(path: string, body: object): Promise<T> {
  return siteRequest<T>(`/api/support/operator/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  })
}

function findIncidentDelivery(
  deliveries: IncidentDelivery[] | undefined,
  recipient: string,
  channel: string,
) {
  return deliveries?.find(
    (delivery) =>
      delivery.recipient === recipient && delivery.channel === channel,
  )
}

function deliveryTone(state: string): StatusTone {
  if (state === "delivered") {
    return "success"
  }

  if (state === "accepted" || state === "pending" || state === "sending") {
    return "info"
  }

  if (state === "retry" || state === "skipped_unconfigured") {
    return "warning"
  }

  return "danger"
}

function deliveryLabel(state: string, he: boolean): string {
  const labels: Partial<Record<string, [string, string]>> = {
    delivered: ["Delivered", "נמסר"],
    accepted: ["Accepted", "התקבל בספק"],
    pending: ["Queued", "בתור"],
    sending: ["Sending", "נשלח"],
    retry: ["Retrying", "בניסיון חוזר"],
    skipped_unconfigured: ["Unconfigured", "לא מוגדר"],
    dead: ["Failed", "נכשל"],
  }
  const pair = labels[state]

  if (!pair) {
    return state
  }

  return he ? pair[1] : pair[0]
}

function ownerLabel(recipient: string, he: boolean): string {
  if (recipient === "owner_a") {
    return he ? "דוד" : "David"
  }

  if (recipient === "owner_b") {
    return he ? "גולדי" : "Goldy"
  }

  return recipient
}

function channelLabel(channel: string, he: boolean): string {
  const map: Partial<Record<string, [string, string]>> = {
    web: ["Crisp Web", "צ'אט Crisp"],
    whatsapp: ["WhatsApp", "וואטסאפ"],
    voice: ["Voice Phone", "טלפון קולי"],
    email: ["Email", "אימייל"],
    emailAlerts: ["Resend Email Alerts", "התראות אימייל (Resend)"],
    whatsappAlerts: ["WhatsApp Alerts", "התראות וואטסאפ"],
  }
  const pair = map[channel]

  if (!pair) {
    return channel
  }

  return he ? pair[1] : pair[0]
}

export function SupportOperations({ accountId }: { accountId?: string }) {
  const { i18n } = useTranslation("tadazzSite")
  const he = (i18n.resolvedLanguage ?? i18n.language).startsWith("he")
  const tr = (en: string, heb: string) => (he ? heb : en)
  const featureEnabled =
    import.meta.env.VITE_TADAZZ_AI_SUPPORT_ENABLED === "true"

  const capabilities = useQuery({
    queryKey: ["support", "operator", "capabilities", accountId ?? "current"],
    queryFn: ({ signal }) =>
      siteRequest<OperatorCapabilities>("/api/support/operator/capabilities", {
        signal,
      }),
    enabled: featureEnabled,
    retry: false,
    staleTime: 60_000,
  })

  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const [data, setData] = useState<Overview | null>(null)
  const [status, setStatus] = useState("")
  const [contact, setContact] = useState<{
    id: string
    channel: string
    actor: string
  } | null>(null)
  const [privacyAccountId, setPrivacyAccountId] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [privacyExportJson, setPrivacyExportJson] = useState<string | null>(
    null,
  )

  if (
    !featureEnabled ||
    !capabilities.data?.enabled ||
    !capabilities.data.authorized
  ) {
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

  const runPrivacyExport = async () => {
    const target = privacyAccountId.trim()

    if (!target) {
      setStatus(tr("Enter an account ID first", "יש להזין מזהה חשבון תחילה"))

      return
    }

    setBusy(true)
    setStatus("")
    setPrivacyExportJson(null)

    try {
      const r = await call<{ ok: boolean; export: unknown }>("privacy/export", {
        accountId: target,
      })
      setPrivacyExportJson(JSON.stringify(r.export, null, 2))
      setStatus(
        tr("Account support data exported", "נתוני התמיכה של החשבון יוצאו"),
      )
    } catch {
      setStatus(tr("Privacy export failed", "ייצוא נתוני הפרטיות נכשל"))
    } finally {
      setBusy(false)
    }
  }

  const runPrivacyDelete = async () => {
    const target = privacyAccountId.trim()

    if (!target) {
      setStatus(tr("Enter an account ID first", "יש להזין מזהה חשבון תחילה"))

      return
    }

    if (!confirmDelete) {
      setConfirmDelete(true)

      return
    }

    setBusy(true)
    setStatus("")
    setConfirmDelete(false)

    try {
      await call<{ ok: boolean; deleted: unknown }>("privacy/delete", {
        accountId: target,
      })
      setPrivacyExportJson(null)
      setStatus(
        tr("Account support data deleted", "נתוני התמיכה של החשבון נמחקו"),
      )
      setData(await call<Overview>("overview", {}))
    } catch {
      setStatus(tr("Privacy deletion failed", "מחיקת נתוני הפרטיות נכשלה"))
    } finally {
      setBusy(false)
    }
  }

  const when = (n: number) => new Date(n).toLocaleString(he ? "he-IL" : "en-GB")
  const usd = (micro: number) => `$${(micro / 1e6).toFixed(2)}`
  const pct = (used: number, cap: number) =>
    cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0
  const activeSessions =
    data?.sessions.reduce((sum, s) => sum + s.count, 0) ?? 0

  return (
    <Card className="activity-table-card" dir={he ? "rtl" : "ltr"}>
      <SiteButton
        variant="secondary"
        aria-expanded={opened}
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
        <div style={{ display: "grid", gap: 14, padding: 12 }}>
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
              {data.channels && (
                <div style={{ display: "grid", gap: 6 }}>
                  <strong>{tr("Channel status", "סטטוס ערוצים")}</strong>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {(
                      [
                        "web",
                        "whatsapp",
                        "voice",
                        "emailAlerts",
                        "whatsappAlerts",
                      ] as const
                    ).map((key) => {
                      const active = data.channels?.[key] === true

                      return (
                        <Badge key={key} tone={active ? "success" : "neutral"}>
                          {channelLabel(key, he)}:{" "}
                          {active
                            ? tr("Active", "פעיל")
                            : tr("Disabled", "מושבת")}
                        </Badge>
                      )
                    })}
                  </div>
                </div>
              )}

              <div style={{ display: "grid", gap: 4 }}>
                <strong>
                  {tr(
                    "Live budget & reservations (not provider invoice)",
                    "תקציב ושריוני עלות בזמן אמת (לא חשבונית ספק)",
                  )}
                </strong>
                <p style={{ margin: 0 }}>
                  {tr("24h", "24 שעות")}: {usd(data.usage.day.cost)}
                  {data.limits
                    ? ` / ${usd(data.limits.dailyMicroUsd)} (${pct(data.usage.day.cost, data.limits.dailyMicroUsd)}%)`
                    : ""}{" "}
                  · {tr("30d", "30 יום")}: {usd(data.usage.month.cost)}
                  {data.limits
                    ? ` / ${usd(data.limits.monthlyMicroUsd)} (${pct(data.usage.month.cost, data.limits.monthlyMicroUsd)}%)`
                    : ""}
                </p>
                <small>
                  {tr("Voice 24h", "קולי 24 שעות")}:{" "}
                  {Math.round(data.usage.day.voice / 60)}m ·{" "}
                  {tr("Turns 24h", "תורות טקסט 24 שעות")}:{" "}
                  {data.usage.day.turns} ·{" "}
                  {tr("Active AI sessions", "שיחות AI פעילות")}:{" "}
                  {activeSessions}
                  {data.limits ? ` / ${data.limits.maxSessions}` : ""}
                </small>
                <small>
                  {data.sessions
                    .map((s) => `${s.channel} ${s.state}: ${s.count}`)
                    .join(" · ") ||
                    tr("No active AI sessions", "אין שיחות AI פעילות")}
                </small>
              </div>

              {data.handoffSummary && (
                <div style={{ display: "grid", gap: 4 }}>
                  <strong>{tr("Handoff summary", "סיכום העברות לנציג")}</strong>
                  <small>
                    {tr("Total", "סה״כ")}: {data.handoffSummary.total} ·{" "}
                    {tr("Pending review", "ממתין לטיפול")}:{" "}
                    {data.handoffSummary.unacknowledged}
                    {Object.keys(data.handoffSummary.byChannel).length > 0
                      ? ` · ${Object.entries(data.handoffSummary.byChannel)
                          .map(([ch, n]) => `${channelLabel(ch, he)}: ${n}`)
                          .join(" · ")}`
                      : ""}
                  </small>
                </div>
              )}

              <h3>
                {tr(
                  "Urgent incidents & alert receipts",
                  "אירועים דחופים ואישורי מסירה",
                )}
              </h3>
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
                    {(i.reminderCount ?? 0) > 0 && (
                      <>
                        {" "}
                        <Badge tone="warning">
                          {tr("Reminders", "תזכורות")}: {i.reminderCount}
                        </Badge>
                      </>
                    )}
                  </div>
                  <small>
                    {when(i.created)} · {i.account.slice(0, 12)}… /{" "}
                    {i.game.slice(0, 12)}… · {i.id}
                  </small>
                  {i.deliveries && i.deliveries.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        gap: 6,
                        flexWrap: "wrap",
                        alignItems: "center",
                      }}
                    >
                      {(["owner_a", "owner_b"] as const).map((ownerKey) =>
                        (["email", "whatsapp"] as const).map((ch) => {
                          const row = findIncidentDelivery(
                            i.deliveries,
                            ownerKey,
                            ch,
                          )

                          if (!row) {
                            return null
                          }

                          return (
                            <Badge
                              key={`${ownerKey}:${ch}`}
                              tone={deliveryTone(row.state)}
                            >
                              {ownerLabel(ownerKey, he)} ·{" "}
                              {channelLabel(ch, he)}:{" "}
                              {deliveryLabel(row.state, he)}
                            </Badge>
                          )
                        }),
                      )}
                    </div>
                  )}
                  <div
                    style={{ display: "flex", gap: 8, alignItems: "center" }}
                  >
                    <SiteButton
                      variant="secondary"
                      disabled={busy || Boolean(i.acknowledged)}
                      onClick={() => void operate("ack", { incidentId: i.id })}
                    >
                      {i.acknowledged
                        ? tr(
                            `Acknowledged${i.acknowledgedBy ? ` (${ownerLabel(i.acknowledgedBy, false)})` : ""}`,
                            `אושר${i.acknowledgedBy ? ` (${ownerLabel(i.acknowledgedBy, true)})` : ""}`,
                          )
                        : tr("Acknowledge", "אישור קבלה")}
                    </SiteButton>
                  </div>
                </div>
              ))}

              <h3>{tr("Human review", "טיפול אנושי")}</h3>
              {data.intake.length === 0 && (
                <p>{tr("No pending handoffs", "אין פניות ממתינות")}</p>
              )}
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
                    {channelLabel(i.channel, he)} ·{" "}
                    {i.reason.replaceAll("_", " ")} · {when(i.created)}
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
                      /^[1-9]\d{7,14}$/u.test(contact.actor) ? (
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

              <div
                style={{
                  borderBlockStart: "1px solid #8884",
                  paddingBlockStart: 10,
                  display: "grid",
                  gap: 8,
                }}
              >
                <h3>
                  {tr(
                    "Privacy export & deletion (GDPR)",
                    "ייצוא ומחיקת פרטיות (GDPR)",
                  )}
                </h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    type="text"
                    dir="ltr"
                    value={privacyAccountId}
                    onChange={(e) => {
                      setPrivacyAccountId(e.target.value)
                      setConfirmDelete(false)
                    }}
                    placeholder={tr("Account ID", "מזהה חשבון")}
                    aria-label={tr("Account ID", "מזהה חשבון")}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 6,
                      border: "1px solid #8886",
                      minWidth: 220,
                    }}
                  />
                  <SiteButton
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void runPrivacyExport()}
                  >
                    {tr("Export account data", "ייצוא נתוני חשבון")}
                  </SiteButton>
                  <SiteButton
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void runPrivacyDelete()}
                  >
                    {confirmDelete
                      ? tr("Confirm permanent delete", "אישור מחיקה לצמיתות")
                      : tr("Delete account data", "מחיקת נתוני חשבון")}
                  </SiteButton>
                </div>
                {privacyExportJson && (
                  <pre
                    dir="ltr"
                    style={{
                      maxHeight: 240,
                      overflow: "auto",
                      fontSize: 12,
                      padding: 8,
                      borderRadius: 6,
                      background: "rgba(127,127,127,0.12)",
                    }}
                  >
                    {privacyExportJson}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  )
}
