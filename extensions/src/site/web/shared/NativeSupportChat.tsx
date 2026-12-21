import {
  Children,
  Component,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useRouter } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import {
  Badge,
  Button,
  Card,
  PlatformScope,
  Table,
} from "@razzia/extensions/platform-ui"
import { nativeAnswer, nativeNavigation } from "@razzia/extensions/core"
import { AssistantProgress, TadazzAssistantMessage } from "./support-openui.mjs"
import {
  nativeSupportEnd,
  nativeSupportHandoff,
  nativeSupportOwner,
  nativeSupportState,
  nativeSupportTurn,
  resolveNativeTarget,
} from "./native-support-client"

type Answer = z.infer<typeof nativeAnswer>
type Destination = z.infer<typeof nativeNavigation>
interface Message {
  id: string
  role: "user" | "assistant"
  text: string
  answer?: Answer
  navigation?: Destination[]
}

class OptionalUi extends Component<
  { children: ReactNode; fallback: string },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <small role="status">{this.props.fallback}</small>
    ) : (
      this.props.children
    )
  }
}

function NativeTable({ children }: { children?: ReactNode }) {
  const items = Children.toArray(children)
  const caption = items.find(
    (item) => isValidElement(item) && item.type === "caption",
  )
  const text =
    isValidElement<{ children?: ReactNode }>(caption) &&
    typeof caption.props.children === "string"
      ? caption.props.children
      : ""

  return (
    <Table caption={text}>{items.filter((item) => item !== caption)}</Table>
  )
}
const primitives = { Card, Button, Badge, Table: NativeTable }

export default function NativeSupportChat({
  gameId,
  onHuman,
}: {
  gameId: string
  onHuman: () => void
}) {
  const { i18n } = useTranslation("tadazzSite")
  const locale = (i18n.resolvedLanguage ?? i18n.language).startsWith("he")
    ? "he"
    : "en"
  const tr = (en: string, he: string) => (locale === "he" ? he : en)
  const router = useRouter()
  const owner = nativeSupportOwner()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(true)
  const [handoff, setHandoff] = useState(false)
  const [status, setStatus] = useState("")
  const [events, setEvents] = useState<Array<{ kind: string; label: string }>>(
    [],
  )
  const controller = useRef<AbortController | null>(null)
  const generation = useRef(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const nearEnd = useRef(true)
  const current = (id: number, signal: AbortSignal) =>
    id === generation.current &&
    !signal.aborted &&
    owner === nativeSupportOwner()

  useEffect(() => {
    generation.current += 1
    const id = generation.current
    const abort = new AbortController()
    controller.current?.abort()
    controller.current = abort
    setMessages([])
    setStatus("")
    setEvents([])
    setBusy(true)
    setHandoff(false)
    void nativeSupportState(gameId, abort.signal, owner)
      .then((state) => {
        if (!current(id, abort.signal)) {
          return
        }

        if (!state.ok) {
          throw Error("Support unavailable")
        }

        setMessages(
          (state.history ?? []).map((message, index) => ({
            ...message,
            id: `history-${index}`,
          })),
        )
        setHandoff(state.handoff === true)
      })
      .catch(() => {
        if (current(id, abort.signal)) {
          setStatus(
            tr(
              "AI support is unavailable. Human support remains available.",
              "התמיכה החכמה אינה זמינה. אפשר לפנות לתמיכה האנושית.",
            ),
          )
        }
      })
      .finally(() => {
        if (current(id, abort.signal)) {
          setBusy(false)
          inputRef.current?.focus()
        }
      })
    const invalidate = () => {
      if (nativeSupportOwner() !== owner) {
        generation.current += 1
        abort.abort()
        controller.current?.abort()
        setMessages([])
        setHandoff(true)
      }
    }
    window.addEventListener("storage", invalidate)
    document.addEventListener("visibilitychange", invalidate)

    return () => {
      generation.current += 1
      abort.abort()
      controller.current?.abort()
      window.removeEventListener("storage", invalidate)
      document.removeEventListener("visibilitychange", invalidate)
    }
  }, [gameId, owner])

  useEffect(() => {
    if (nearEnd.current) {
      logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
    }
  }, [messages, events])

  const send = async (text: string) => {
    const value = text.trim()

    if (
      !value ||
      value.length > 2000 ||
      busy ||
      handoff ||
      !owner ||
      owner !== nativeSupportOwner()
    ) {
      return
    }

    generation.current += 1
    const id = generation.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    const eventId = crypto.randomUUID()
    setBusy(true)
    setStatus("")
    setInput("")
    setEvents([])
    nearEnd.current = true
    setMessages((items) =>
      [...items, { id: eventId, role: "user" as const, text: value }].slice(
        -12,
      ),
    )
    const responseState = { answered: false }

    try {
      await nativeSupportTurn({
        body: { gameId, locale, eventId, text: value },
        signal: abort.signal,
        owner,
        onEvent: (event) => {
          if (!current(id, abort.signal)) {
            return
          }

          if (event.event === "progress") {
            const labels = {
              diagnostic: tr(
                "Checking access to this game",
                "בודק את הגישה למשחק",
              ),
              lookup: tr("Looking up relevant help", "מחפש מידע מתאים"),
              compose: tr("Preparing an answer", "מכין תשובה"),
              handoff: tr(
                "Recording your request for human support",
                "מתעד בקשה לתמיכה אנושית",
              ),
            }
            setEvents((items) =>
              [
                ...items.filter((item) => item.kind !== event.data.kind),
                { kind: event.data.kind, label: labels[event.data.kind] },
              ].slice(-4),
            )

            return
          }

          if (!event.data.ok) {
            throw Error("Support unavailable")
          }

          responseState.answered = true
          setHandoff(event.data.handoff === true)

          if (event.data.answer) {
            const { answer } = event.data
            setMessages((items) =>
              [
                ...items,
                {
                  id: `${eventId}-answer`,
                  role: "assistant" as const,
                  text: answer.text,
                  answer,
                  navigation: event.data.navigation ?? [],
                },
              ].slice(-12),
            )
          } else if (event.data.handoff) {
            setStatus(
              tr(
                "A human support request is active. Open human chat to continue.",
                "הבקשה הועברה לתמיכה אנושית. אפשר להמשיך בצ׳אט האנושי.",
              ),
            )
          }
        },
      })

      if (!responseState.answered) {
        throw Error("No answer")
      }
    } catch {
      if (current(id, abort.signal)) {
        setStatus(
          tr(
            "The answer could not be completed. Your message was not resent. You can use human support.",
            "לא ניתן להשלים את התשובה. ההודעה לא נשלחה שוב. אפשר לפנות לתמיכה האנושית.",
          ),
        )
      }
    } finally {
      if (current(id, abort.signal)) {
        setBusy(false)
        inputRef.current?.focus()
      }
    }
  }
  const end = async () => {
    generation.current += 1
    const id = generation.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)

    try {
      const ended = await nativeSupportEnd(gameId, abort.signal, owner)

      if (current(id, abort.signal)) {
        setMessages([])
        setEvents([])
        setHandoff(ended.handoff === true)
        setStatus(
          ended.handoff
            ? tr(
                "Human support already owns this conversation.",
                "השיחה כבר מטופלת בידי התמיכה האנושית.",
              )
            : tr(
                "The conversation ended. You can start a new question.",
                "השיחה הסתיימה. אפשר להתחיל בשאלה חדשה.",
              ),
        )
      }
    } catch {
      if (current(id, abort.signal)) {
        setStatus(
          tr(
            "Unable to end the conversation. Please try again.",
            "לא ניתן לסיים את השיחה. נסו שוב.",
          ),
        )
      }
    } finally {
      if (current(id, abort.signal)) {
        setBusy(false)
      }
    }
  }
  const human = async () => {
    generation.current += 1
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)

    try {
      await nativeSupportHandoff(gameId, abort.signal, owner)
    } catch {
      /* Human chat remains reachable on an outage. */
    }

    if (!abort.signal.aborted && owner === nativeSupportOwner()) {
      onHuman()
    }
  }
  const openTarget = async (targetId: string, allowed: Destination[]) => {
    if (!allowed.some((target) => target.targetId === targetId) || busy) {
      return
    }

    generation.current += 1
    const id = generation.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)
    setStatus("")

    try {
      const target = await resolveNativeTarget({
        targetId,
        gameId,
        locale,
        signal: abort.signal,
        owner,
      })

      if (!current(id, abort.signal)) {
        return
      }

      // The native router owns dirty-edit/route blockers. The existing semantic
      // bridge, not model selectors or callbacks, handles admitted hash targets.
      await router.navigate({ href: target.href })
    } catch {
      if (current(id, abort.signal)) {
        setStatus(
          tr(
            "This control is unavailable. The answer remains here.",
            "הרכיב אינו זמין. התשובה נשארת כאן.",
          ),
        )
      }
    } finally {
      if (current(id, abort.signal)) {
        setBusy(false)
      }
    }
  }

  return (
    <PlatformScope
      context="platform.studio"
      appearance="light"
      dir={locale === "he" ? "rtl" : "ltr"}
      className="tadazz-native-support"
      data-testid="native-support-chat"
    >
      <div className="tadazz-native-support-toolbar">
        <strong>{tr("Tadazz assistant", "העוזר של Tadazz")}</strong>
        <div className="tadazz-native-support-actions">
          <Button size="sm" disabled={handoff} onClick={() => void end()}>
            {tr("End conversation", "סיום שיחה")}
          </Button>
          <Button size="sm" onClick={() => void human()}>
            {tr("Human support", "תמיכה אנושית")}
          </Button>
        </div>
      </div>
      <div
        className="tadazz-native-support-log"
        role="log"
        aria-live="polite"
        aria-label={tr("Support conversation", "שיחת התמיכה")}
        ref={logRef}
        onScroll={(event) => {
          const el = event.currentTarget
          nearEnd.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
      >
        {!messages.length && !busy && (
          <p>
            {tr(
              "Ask about your selected game. Do not send passwords or payment details.",
              "אפשר לשאול על המשחק שנבחר. אין לשלוח סיסמאות או פרטי תשלום.",
            )}
          </p>
        )}
        {messages.map((message) => (
          <article
            key={message.id}
            className="tadazz-native-support-message"
            data-role={message.role}
          >
            <strong>
              {message.role === "user"
                ? tr("You", "אתם")
                : tr("Tadazz", "Tadazz")}
            </strong>
            <p>{message.text}</p>
            {message.answer?.verificationRequired && (
              <Badge tone="warning">
                {tr(
                  "Current status requires verification",
                  "המצב העדכני דורש אימות",
                )}
              </Badge>
            )}
            {message.answer?.openUi && (
              <OptionalUi
                key={message.id}
                fallback={tr(
                  "The extra view is unavailable; use the answer above.",
                  "התצוגה הנוספת אינה זמינה; אפשר להשתמש בתשובה למעלה.",
                )}
              >
                <TadazzAssistantMessage
                  response={message.answer.openUi}
                  locale={locale}
                  fallbackText={tr(
                    "The extra view is unavailable; use the answer above.",
                    "התצוגה הנוספת אינה זמינה; אפשר להשתמש בתשובה למעלה.",
                  )}
                  targets={(message.navigation ?? []).map((target) => ({
                    id: target.targetId,
                    title: target.title,
                  }))}
                  facts={{}}
                  primitives={primitives}
                  openTarget={(id) =>
                    void openTarget(id, message.navigation ?? [])
                  }
                  sendFollowup={(text) => void send(text)}
                />
              </OptionalUi>
            )}
            {message.answer !== undefined &&
              message.answer.citations.length > 0 && (
                <details>
                  <summary>{tr("Help sources", "מקורות המידע")}</summary>
                  <ul>
                    {message.answer.citations.map((citation) => (
                      <li key={citation.id}>{citation.title}</li>
                    ))}
                  </ul>
                </details>
              )}
            {!message.answer?.openUi &&
              message.navigation !== undefined &&
              message.navigation.length > 0 && (
                <div className="tadazz-native-support-actions">
                  {message.navigation.map((target) => (
                    <Button
                      key={target.targetId}
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void openTarget(
                          target.targetId,
                          message.navigation ?? [],
                        )
                      }
                    >
                      {target.title}
                    </Button>
                  ))}
                </div>
              )}
          </article>
        ))}
        {busy && events.length > 0 && <AssistantProgress events={events} />}
      </div>
      {status && (
        <p className="tadazz-native-support-status" role="status">
          {status}
        </p>
      )}
      <form
        className="tadazz-native-support-form"
        onSubmit={(event) => {
          event.preventDefault()
          void send(input)
        }}
      >
        <label htmlFor="tadazz-native-message">
          {tr("Your question", "השאלה שלכם")}
        </label>
        <textarea
          id="tadazz-native-message"
          ref={inputRef}
          value={input}
          maxLength={2000}
          rows={2}
          disabled={busy || handoff}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              void send(input)
            }
          }}
        />
        <Button
          type="submit"
          size="sm"
          loading={busy}
          disabled={handoff || !input.trim()}
        >
          {tr("Send", "שליחה")}
        </Button>
      </form>
    </PlatformScope>
  )
}
