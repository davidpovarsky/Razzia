import {
  Component,
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react"
import { defineComponent, createLibrary, Renderer } from "@openuidev/react-lang"
import { z } from "zod/v4"
import { Button, Card } from "@razzia/extensions/platform-ui"

export const studioSupportTargetSchema = z.strictObject({
  targetId: z.string().max(101),
  title: z.string().max(240),
  kind: z.enum(["page", "tab", "control", "panel", "dialog"]),
  mode: z.enum(["route", "bridge"]),
  href: z.string().max(512),
  url: z.string().max(600),
})
export const studioSupportAnswerSchema = z.strictObject({
  ok: z.literal(true),
  text: z.string().max(2000),
  generated: z.boolean(),
  handoff: z.boolean(),
  steps: z.array(z.string().max(240)).max(6),
  checklist: z.array(z.string().max(240)).max(6),
  choices: z.array(z.string().max(240)).max(3),
  targets: z.array(studioSupportTargetSchema).max(4),
})
export type StudioSupportAnswer = z.infer<typeof studioSupportAnswerSchema>
type Host = {
  answer: StudioSupportAnswer
  disabled: boolean
  openTarget: (id: string) => void
  followUp: (value: string) => void
}
const HostContext = createContext<Host | null>(null)
const short = z.string().max(240)
const textSchema = z.string().max(2000)
const Text = defineComponent({
  name: "Text",
  description: "A generated support explanation.",
  props: z.object({ text: textSchema }),
  component: ({ props }) => <p className="tds-ai-text">{props.text}</p>,
})
const Steps = defineComponent({
  name: "Steps",
  description: "Ordered guidance for the current task.",
  props: z.object({ items: z.array(short).max(6) }),
  component: ({ props }) => (
    <ol className="tds-ai-steps">
      {props.items?.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ol>
  ),
})
function LocalChecklist({ items }: { items: string[] }) {
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  return (
    <div className="tds-ai-checklist">
      {items.map((item, i) => (
        <label key={i}>
          <input
            type="checkbox"
            checked={!!checked[i]}
            onChange={(e) =>
              setChecked((v) => ({ ...v, [i]: e.target.checked }))
            }
          />
          <span>{item}</span>
        </label>
      ))}
    </div>
  )
}
const Checklist = defineComponent({
  name: "Checklist",
  description: "Local checklist; no game edits.",
  props: z.object({ items: z.array(short).max(6) }),
  component: ({ props }) => <LocalChecklist items={props.items ?? []} />,
})
function NavigateView({ id }: { id: string }) {
  const host = useContext(HostContext)
  const target = host?.answer.targets.find((t) => t.targetId === id)
  return target ? (
    <Button
      type="button"
      size="sm"
      disabled={host?.disabled}
      onClick={() => host?.openTarget(id)}
    >
      {target.title}
    </Button>
  ) : null
}
const Navigate = defineComponent({
  name: "Navigate",
  description: "A server-resolved Tadazz navigation target.",
  props: z.object({ targetId: z.string().max(101) }),
  component: ({ props }) => <NavigateView id={props.targetId ?? ""} />,
})
function ChoiceView({ value }: { value: string }) {
  const host = useContext(HostContext)
  return host?.answer.choices.includes(value) ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={host.disabled}
      onClick={() => host.followUp(value)}
    >
      {value}
    </Button>
  ) : null
}
const Choice = defineComponent({
  name: "Choice",
  description: "A generated follow-up chat question.",
  props: z.object({ value: short }),
  component: ({ props }) => <ChoiceView value={props.value ?? ""} />,
})
const SupportCard = defineComponent({
  name: "SupportCard",
  description: "Compose useful support UI.",
  props: z.object({
    children: z
      .array(
        z.union([Text.ref, Steps.ref, Checklist.ref, Navigate.ref, Choice.ref]),
      )
      .max(16),
  }),
  component: ({ props, renderNode }) => (
    <Card className="tds-ai-response">{renderNode(props.children ?? [])}</Card>
  ),
})
export const supportUiLibrary = createLibrary({
  root: "SupportCard",
  components: [SupportCard, Text, Steps, Checklist, Navigate, Choice],
})
// Content and component choices are model-generated, then validated by the service.
// The host serializes the typed answer, never evaluates model-supplied markup.
export function supportOpenUiLang(answer: StudioSupportAnswer) {
  const q = JSON.stringify
  const children = [`Text(${q(answer.text)})`]
  if (answer.steps.length) children.push(`Steps(${q(answer.steps)})`)
  if (answer.checklist.length)
    children.push(`Checklist(${q(answer.checklist)})`)
  for (const target of answer.targets)
    children.push(`Navigate(${q(target.targetId)})`)
  for (const value of answer.choices) children.push(`Choice(${q(value)})`)
  return `root = SupportCard([${children.join(", ")}])`
}
class RenderFallback extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
export function StudioSupportMessage(props: Host) {
  const { answer } = props
  const [failed, setFailed] = useState(false)
  const plain = (
    <Card className="tds-ai-response">
      <p className="tds-ai-text">{answer.text}</p>
      {answer.steps.length > 0 && (
        <ol className="tds-ai-steps">
          {answer.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      {answer.checklist.length > 0 && (
        <LocalChecklist items={answer.checklist} />
      )}{" "}
      {answer.targets.map((t) => (
        <NavigateView key={t.targetId} id={t.targetId} />
      ))}{" "}
      {answer.choices.map((v, i) => (
        <ChoiceView key={i} value={v} />
      ))}
    </Card>
  )
  return (
    <HostContext.Provider value={props}>
      {failed || !answer.generated ? (
        plain
      ) : (
        <RenderFallback fallback={plain}>
          <Renderer
            response={supportOpenUiLang(answer)}
            library={supportUiLibrary}
            isStreaming={false}
            publishObservability={false}
            onError={(errors) => {
              if (errors.length) setFailed(true)
            }}
          />
        </RenderFallback>
      )}
    </HostContext.Provider>
  )
}
