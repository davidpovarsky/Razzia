import { useEffect, useRef, useState } from "react"
import { z } from "zod/v4"
import { Button, Dialog } from "@razzia/extensions/platform-ui"
import { requestAuthHeaders } from "@razzia/web/lib/request-auth"
import {
  StudioSupportMessage,
  studioSupportAnswerSchema,
  studioSupportTargetSchema,
  type StudioSupportAnswer,
} from "./support-openui"
import "./studio-ai-chat.css"

type Message = { id: string; user?: string; answer?: StudioSupportAnswer }
async function request(path: string, body?: object, signal?: AbortSignal) {
  const response = await fetch("/api/support/" + path, {
    method: body ? "POST" : "GET",
    headers: await requestAuthHeaders(
      body ? { "Content-Type": "application/json" } : undefined,
    ),
    credentials: "same-origin",
    cache: "no-store",
    signal: signal ?? AbortSignal.timeout(16000),
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) throw Error("Support unavailable")
  return response.json() as Promise<unknown>
}
const capabilities = z.strictObject({
  enabled: z.literal(true),
  version: z.literal(1),
})
export default function StudioAiChat({
  gameId,
  locale,
}: {
  gameId: string
  locale: "he" | "en"
}) {
  const he = locale === "he"
  const tr = (en: string, heb: string) => (he ? heb : en)
  const [available, setAvailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [messages, setMessages] = useState<Message[]>([])
  const [busy, setBusy] = useState(false)
  const [closed, setClosed] = useState(false)
  const [status, setStatus] = useState("")
  const running = useRef(false)
  const alive = useRef(false)
  const conversation = useRef<string | null>(null)
  const aborter = useRef<AbortController | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => {
    alive.current = true
    const ctrl = new AbortController()
    const timeout = setTimeout(() => ctrl.abort(), 10000)
    void request(
      "studio/v1/capabilities?" + new URLSearchParams({ gameId, locale }),
      undefined,
      ctrl.signal,
    )
      .then((value) => {
        if (alive.current) setAvailable(capabilities.safeParse(value).success)
      })
      .catch(() => {})
      .finally(() => clearTimeout(timeout))
    return () => {
      alive.current = false
      ctrl.abort()
      clearTimeout(timeout)
      aborter.current?.abort()
    }
  }, [gameId, locale])
  useEffect(() => {
    if (open) bottom.current?.scrollIntoView({ block: "nearest" })
  }, [messages, open])
  const send = async (value: string) => {
    const question = value.trim()
    if (
      !available ||
      running.current ||
      closed ||
      !question ||
      question.length > 2000
    )
      return
    running.current = true
    setBusy(true)
    setStatus("")
    setText("")
    const ctrl = new AbortController()
    aborter.current = ctrl
    const timeout = setTimeout(() => ctrl.abort(), 18000)
    try {
      const conversationId =
        conversation.current ?? (conversation.current = crypto.randomUUID())
      const eventId = crypto.randomUUID()
      setMessages((v) => [...v, { id: eventId, user: question }].slice(-30))
      const raw = await request(
        "studio/v1/turn",
        { gameId, locale, conversationId, eventId, text: question },
        ctrl.signal,
      )
      const answer = studioSupportAnswerSchema.parse(raw)
      if (!alive.current) return
      setMessages((v) => [...v, { id: eventId + "-answer", answer }].slice(-30))
      if (answer.handoff) setClosed(true)
    } catch {
      if (alive.current) {
        setStatus(
          tr(
            "The answer could not be retrieved. Please use human support if the issue continues.",
            "לא ניתן היה לקבל תשובה. אם התקלה נמשכת, יש לפנות לתמיכה האנושית.",
          ),
        )
      }
    } finally {
      clearTimeout(timeout)
      running.current = false
      if (alive.current) setBusy(false)
    }
  }
  const navigate = async (id: string) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setStatus("")
    try {
      const result = studioSupportTargetSchema.parse(
        await request("navigation/v1/resolve", {
          gameId,
          locale,
          targetId: id,
        }),
      )
      if (
        result.targetId !== id ||
        !result.href.startsWith("/") ||
        result.href.startsWith("//") ||
        /[\\\u0000-\u001f]/u.test(result.href)
      )
        throw Error("Invalid target")
      const url = new URL(result.href, window.location.origin)
      if (url.origin !== window.location.origin) throw Error("Invalid target")
      if (!alive.current) return
      // Native editor keeps its original beforeunload guard for external routes.
      // Same-document hash links preserve the current unsaved draft and selection.
      setOpen(false)
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        if (result.mode === "bridge" && url.hash.startsWith("#tdz=")) {
          window.location.hash = url.hash + "&visit=" + crypto.randomUUID()
        } else if (url.hash !== window.location.hash)
          window.location.hash = url.hash
      } else window.location.assign(url.href)
    } catch {
      if (alive.current)
        setStatus(
          tr(
            "This destination is not available right now.",
            "היעד אינו זמין כרגע.",
          ),
        )
    } finally {
      running.current = false
      if (alive.current) setBusy(false)
    }
  }
  if (!available) return null
  return (
    <Dialog
      title="Tadazz AI"
      description={tr(
        "Ask about this game and the Tadazz editor. Do not enter passwords or payment details.",
        "אפשר לשאול על המשחק ועל העורך של Tadazz. אין להזין סיסמאות או פרטי תשלום.",
      )}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          size="sm"
          variant="primary"
          data-testid="studio-ai-open"
        >
          {tr("Ask Tadazz AI", "שאלו את Tadazz AI")}
        </Button>
      }
      className="tds-studio-ai-dialog"
      data-testid="studio-ai-dialog"
    >
      <div className="tds-studio-ai" dir={he ? "rtl" : "ltr"} lang={locale}>
        <div
          className="tds-ai-thread"
          role="log"
          aria-live="polite"
          aria-label={tr("Support conversation", "שיחת תמיכה")}
        >
          {!messages.length && (
            <p className="tds-ai-empty">
              {tr(
                "What would you like to do in your game?",
                "מה תרצו לעשות במשחק?",
              )}
            </p>
          )}
          {messages.map((message) =>
            message.answer ? (
              <StudioSupportMessage
                key={message.id}
                answer={message.answer}
                disabled={busy || closed}
                openTarget={(id) => void navigate(id)}
                followUp={(value) => void send(value)}
              />
            ) : (
              <p key={message.id} className="tds-ai-user-message">
                {message.user}
              </p>
            ),
          )}
          {busy && (
            <p role="status" className="tds-ai-status">
              {tr(
                "Waiting for the support service…",
                "ממתין למענה משירות התמיכה…",
              )}
            </p>
          )}
          <div ref={bottom} />
        </div>
        {status && (
          <p role="alert" className="tds-ai-status">
            {status}
          </p>
        )}
        {closed ? (
          <p role="status">
            {tr(
              "Close this window to continue with human support in the chat below.",
              "סגרו את החלון כדי להמשיך בתמיכה אנושית בצ׳אט.",
            )}
          </p>
        ) : (
          <form
            className="tds-ai-composer"
            onSubmit={(e) => {
              e.preventDefault()
              void send(text)
            }}
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              rows={3}
              aria-label={tr("Your question", "השאלה שלכם")}
              placeholder={tr("Ask a question…", "כתבו שאלה…")}
              disabled={busy}
            />
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              disabled={!text.trim()}
            >
              {tr("Send", "שליחה")}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  )
}
