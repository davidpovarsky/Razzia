import React, { createContext, useContext, useState } from "react"
import { defineComponent, createLibrary, Renderer } from "@openuidev/react-lang"
import { z } from "zod/v4"
const h = React.createElement
const Host = createContext(null)
const useHost = () => useContext(Host)
const short = z.string().max(240)
const body = z.string().max(2400)
const id = z.string().regex(/^[a-z][a-z0-9.-]{1,100}$/)
// Real Tadazz platform primitives are injected at mount; the defaults are semantic
// HTML for isolated tests only, not a new design system.
const defaults = {
  Card: "section",
  Button: "button",
  Badge: "span",
  Table: "table",
}
const Text = defineComponent({
  name: "Text",
  description:
    "A newly composed support explanation. No fixed answers or HTML.",
  props: z.object({ text: body }),
  component: ({ props }) => h("p", null, props.text ?? ""),
})
const Steps = defineComponent({
  name: "Steps",
  description: "Ordered, specific instructions based on the product knowledge.",
  props: z.object({ title: short, items: z.array(short).max(12) }),
  component: ({ props }) =>
    h(
      "section",
      null,
      h("h3", null, props.title),
      h(
        "ol",
        null,
        ...(props.items ?? []).map((x, i) => h("li", { key: i }, x)),
      ),
    ),
})
function ChecklistView({ props }) {
  const [checked, setChecked] = useState({})

  return h(
    "fieldset",
    null,
    h("legend", null, props.title),
    ...(props.items ?? []).map((x, i) =>
      h(
        "label",
        { key: i },
        h("input", {
          type: "checkbox",
          checked: Boolean(checked[i]),
          onChange: (e) => setChecked((s) => ({ ...s, [i]: e.target.checked })),
        }),
        x,
      ),
    ),
  )
}
const Checklist = defineComponent({
  name: "Checklist",
  description:
    "Local rehearsal or troubleshooting checklist. Checking items does not change games.",
  props: z.object({ title: short, items: z.array(short).max(12) }),
  component: ChecklistView,
})
function NavView({ props }) {
  const host = useHost()
  const t = host?.targets?.find((target) => target.id === props.targetId)
  const Button = host?.primitives?.Button ?? defaults.Button

  return t
    ? h(
        Button,
        { type: "button", onClick: () => host.openTarget(t.id) },
        t.title,
      )
    : null
}
const Navigate = defineComponent({
  name: "Navigate",
  description:
    "Open one authorized registered Tadazz screen or control. Pass a target ID supplied by host; never a URL.",
  props: z.object({ targetId: id }),
  component: NavView,
})
function FactView({ props }) {
  const host = useHost()
  const f =
    host?.facts && Object.hasOwn(host.facts, props.factId)
      ? host.facts[props.factId]
      : null
  const Badge = host?.primitives?.Badge ?? defaults.Badge

  return f
    ? h(
        "div",
        null,
        h("strong", null, f.label),
        h("span", null, " ", f.displayValue),
        f.status ? h(Badge, null, f.status) : null,
      )
    : null
}
const LiveFact = defineComponent({
  name: "LiveFact",
  description:
    "Render a host-supplied verified fact by ID. Do not generate live metric values.",
  props: z.object({ factId: id }),
  component: FactView,
})
function ChoiceView({ props }) {
  const host = useHost()
  const Button = host?.primitives?.Button ?? defaults.Button

  return host
    ? h(
        Button,
        { type: "button", onClick: () => host.sendFollowup(props.label) },
        props.label,
      )
    : null
}
const Choice = defineComponent({
  name: "Choice",
  description:
    "Offer a meaningful follow-up question or choice; submits a chat message only.",
  props: z.object({ label: short }),
  component: ChoiceView,
})
const Comparison = defineComponent({
  name: "Comparison",
  description:
    "Compare documented options, not invented live values or prices.",
  props: z.object({
    title: short,
    headers: z.array(short).min(2).max(5),
    rows: z.array(z.array(short).max(5)).max(10),
  }),
  component: ({ props }) => {
    const host = useHost()
    const Table = host?.primitives?.Table ?? defaults.Table

    return h(
      Table,
      null,
      h("caption", null, props.title),
      h(
        "thead",
        null,
        h(
          "tr",
          null,
          ...(props.headers ?? []).map((x, i) =>
            h("th", { scope: "col", key: i }, x),
          ),
        ),
      ),
      h(
        "tbody",
        null,
        ...(props.rows ?? [])
          .filter((r) => r.length === (props.headers ?? []).length)
          .map((r, i) =>
            h("tr", { key: i }, ...r.map((x, j) => h("td", { key: j }, x))),
          ),
      ),
    )
  },
})
const SupportCard = defineComponent({
  name: "SupportCard",
  description:
    "A structured Tadazz support response. Compose only useful components; concise answer first.",
  props: z.object({
    title: short,
    children: z
      .array(
        z.union([
          Text.ref,
          Steps.ref,
          Checklist.ref,
          Navigate.ref,
          LiveFact.ref,
          Choice.ref,
          Comparison.ref,
        ]),
      )
      .max(15),
  }),
  component: ({ props, renderNode }) => {
    const host = useHost()
    const Card = host?.primitives?.Card ?? defaults.Card

    return h(
      Card,
      { className: "tadazz-ai-response" },
      h("h2", null, props.title),
      renderNode(props.children ?? []),
    )
  },
})

export const library = createLibrary({
  root: "SupportCard",
  components: [
    SupportCard,
    Text,
    Steps,
    Checklist,
    Navigate,
    LiveFact,
    Choice,
    Comparison,
  ],
})

export function TadazzAssistantMessage({
  response,
  isStreaming = false,
  targets = [],
  facts = {},
  openTarget,
  sendFollowup,
  primitives = defaults,
  locale = "en",
  fallbackText = "",
}) {
  // No toolProvider, generic action dispatcher, raw HTML, or model URL.
  const ctx = {
    targets,
    facts,
    openTarget: (targetId) => {
      if (targets.some((t) => t.id === targetId)) {
        openTarget?.(targetId)
      }
    },
    sendFollowup: (text) => {
      if (typeof text === "string" && text.length <= 240) {
        sendFollowup?.(text)
      }
    },
    primitives,
  }
  const [failed, setFailed] = useState(null)

  if (!response || failed === response) {
    return h("p", { dir: locale === "he" ? "rtl" : "ltr" }, fallbackText)
  }

  return h(
    Host.Provider,
    { value: ctx },
    h(
      "div",
      {
        dir: locale === "he" ? "rtl" : "ltr",
        lang: locale === "he" ? "he" : "en",
      },
      h(Renderer, {
        library,
        response,
        isStreaming,
        publishObservability: false,
        onError: (errors) => {
          if (errors.length) {
            setFailed(response)
          }
        },
      }),
    ),
  )
}

// Show factual tool milestones only, never hidden chain-of-thought.
export function AssistantProgress({ events = [] }) {
  return h(
    "ol",
    { "aria-live": "polite", className: "tadazz-ai-progress" },
    ...events
      .filter(
        (e) =>
          ["lookup", "diagnostic", "compose", "handoff"].includes(e.kind) &&
          typeof e.label === "string",
      )
      .map((e, i) => h("li", { key: i }, e.label)),
  )
}
