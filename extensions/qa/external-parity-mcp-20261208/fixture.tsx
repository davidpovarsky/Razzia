import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { FullShowNativeStageV3 } from "../../src/mcp-app/widget/full-show-stage"
import { createFullShowPlayback } from "../../src/mcp-app/client/full-show-playback"
import {
  fullShowFrameV3Schema,
  type FullShowFrameV3,
} from "../../src/mcp-app/contracts/full-show-frame"
import { hashJson } from "../../src/mcp-app/contracts/canonical"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { showThemeDefinitionSchema } from "../../src/core/show-themes/definition"
import { RUNTIME_PHASES } from "../../src/core/packages/protocol"

const definition = showThemeDefinitionSchema.parse({
  ...JSON.parse(
    JSON.stringify(showThemeRegistry.classic()).replaceAll(
      "tadazz-classic",
      "private-preview",
    ),
  ),
  id: "private-preview",
  kind: "sandboxed-react",
  rendererId: "tadazz-sandbox-stage",
  sandbox: {
    runtimeApi: 1,
    entry: "theme/src/entry.tsx",
    slots: Object.fromEntries(
      RUNTIME_PHASES.map((phase) => [phase, "implemented"]),
    ),
    roles: ["manager", "spectator", "player"],
  },
  runtime: {
    packageId: "preview-fixture",
    version: "1.0.0",
    sourceDigest: "a".repeat(64),
    buildDigest: "b".repeat(64),
  },
})
const parameters = new URL(location.href).searchParams
const runtimeOrigin = parameters.get("runtime")
const rootElement = document.getElementById("root")

if (!runtimeOrigin || !rootElement) {
  throw new Error("Missing runtime fixture configuration")
}

const root = createRoot(rootElement)
const controls = document.getElementById("controls") as HTMLDivElement
let now = 0
let replay = 0
let receipt = 0
let unavailable = 0
let presented = 0
let reveal = 0
let current: FullShowFrameV3 | null = null
const owner = createFullShowPlayback(() => now)

type Phase = "question" | "voting" | "results"
interface Options {
  image?: "valid" | "invalid" | false
  media?: boolean
  fill?: boolean
  questionType?: "single" | "multi" | "estimation"
}
let activeOptions: Options = { image: "valid", media: true, fill: true }
let activeId = "1"
function frame(phase: Phase, id: string, options: Options): FullShowFrameV3 {
  const cardId = `preview-card-${id.repeat(64)}`
  const chapters = (["question", "voting", "results"] as const).map(
    (kind, index) => ({
      id: `${cardId}:${kind}`,
      cardId,
      index,
      kind,
      cardOrdinal: 1,
      questionOrdinal: 1,
      duration:
        kind === "results"
          ? { kind: "manual" }
          : { kind: "known", milliseconds: kind === "voting" ? 5000 : 2000 },
    }),
  )
  const numeric = options.questionType === "estimation"
  const answers =
    phase === "question" || numeric
      ? []
      : ["Amber", "Teal", "Blue"].map((label, index) => ({
          id: String(index),
          label,
          ...(phase === "results"
            ? {
                correct:
                  options.questionType === "multi" ? index < 2 : index === 1,
                percent: [25, 75, 0].at(index) ?? 0,
                votes: [1, 3, 0].at(index) ?? 0,
              }
            : {}),
        }))

  receipt += 1

  return fullShowFrameV3Schema.parse({
    frameVersion: 3,
    rendererBuildId: "f".repeat(64),
    inventory: {
      selectionVersion: 3,
      draftId: "d".repeat(24),
      revision: 1,
      authoredSha256: "c".repeat(64),
      title: "External full-show fixture",
      context: {
        mode: "demo",
        role: "manager",
        locale: "en",
        reducedMotion: false,
        join: "unavailable-demo",
        actions: "synthetic-only",
      },
      selectedChapterId: `${cardId}:${phase}`,
      chapters,
    },
    theme: {
      id: definition.id,
      version: definition.version,
      rendererId: definition.rendererId,
      definition,
      definitionSha256: hashJson(definition),
      audio: {},
      slots: Object.fromEntries(
        Object.entries(definition.slots).map(([slot, value]) => [
          slot,
          { variantId: value.defaultVariantId },
        ]),
      ),
    },
    content: {
      kind: "runtime",
      runtimeUrl: `${
        runtimeOrigin
      }/render?ticket=receipt${receipt}.fixture&theme=private-preview`,
      snapshot: {
        roomId: "private-preview",
        questionId: cardId,
        epoch: receipt,
        sequence: receipt,
        role: "manager",
        phase,
        locale: "en",
        reducedMotion: false,
        title: "External full-show fixture",
        question: `Question ${id}`,
        questionType: options.questionType ?? "single",
        answers,
        leaders: [],
        personalResult: null,
        serverTime: 1000,
        deadline: phase === "voting" ? 6000 : null,
        remainingMs: phase === "voting" ? 5000 : 0,
        paused: false,
        canAnswer: false,
        canResolveStoryTie: false,
        labels: { submit: "Submit", waiting: "Wait", results: "Results" },
        presentation: {
          answerEntrance: "cascade-drop",
          stageAnimations: {
            questionEntrance: {
              preset: "fade",
              durationMs: 900,
              timing: "simultaneous",
              staggerMs: 0,
            },
          },
          elements: { title: { color: "#cdeeff" } },
          tokens: definition.tokens,
          background: { fit: "cover", position: "center", overlayOpacity: 0 },
        },
        ...(numeric
          ? { estimation: { min: 0, max: 100, step: 1, inputMode: "input" } }
          : {}),
        ...(numeric && phase === "results"
          ? {
              estimationResult: {
                min: 0,
                max: 100,
                guessesCount: 1,
                target: 42,
                closestGuess: 42,
                median: 42,
                guesses: [42],
              },
            }
          : {}),
        ...(options.media
          ? { media: { key: "question-audio", type: "audio", fit: "contain" } }
          : {}),
      },
      backgroundFill: options.fill
        ? {
            kind: "linear-gradient",
            from: "#122b3a",
            to: "#335544",
            angle: 135,
          }
        : undefined,
      images: options.image
        ? [
            {
              path: ["questionImage"],
              sha256:
                options.image === "valid"
                  ? parameters.get("imageHash")
                  : undefined,
              url: `${location.origin}/media/receipt${receipt}/${
                options.image === "invalid" ? "invalid.png" : "image.png"
              }`,
            },
          ]
        : [],
      media: options.media
        ? [
            {
              key: "question-audio",
              kind: "question",
              type: "audio",
              sha256: parameters.get("mediaHash"),
              url: `${location.origin}/media/receipt${receipt}/silence.wav`,
              fit: "contain",
              alt: "Preview audio",
            },
          ]
        : [],
    },
  })
}
const onUnavailable = () => {
  unavailable += 1
}
const onQuestionPresented = (
  ticket: Parameters<typeof owner.questionPresented>[0],
) => {
  presented += 1
  owner.questionPresented(ticket)
  requestAnimationFrame(paint)
}
const onReveal = () => {
  reveal += 1
  select("results")
}
const demoLabels = {
  choose: "Choose an answer",
  selected: (number: number) => `Selected ${number}`,
  reveal: "Reveal",
  correct: "Correct",
  incorrect: "Incorrect",
  survey: "Survey",
}
function paint() {
  flushSync(() =>
    root.render(
      current ? (
        <FullShowNativeStageV3
          value={current}
          playback={owner.snapshot()}
          onUnavailable={onUnavailable}
          onQuestionPresented={onQuestionPresented}
          audioControlsTarget={null}
          demoControlsTarget={controls}
          onDemoReveal={onReveal}
          demoLabels={demoLabels}
        />
      ) : null,
    ),
  )
}
function select(phase: Phase, id = activeId, options = activeOptions) {
  activeId = id
  activeOptions = options
  current = frame(phase, id, options)
  owner.select(current, replay)
  paint()
}
Object.assign(window, {
  mcpQA: {
    select,
    tick(ms: number) {
      now += ms
      paint()

      return owner.snapshot()
    },
    pause() {
      owner.pause()
      paint()
    },
    resume() {
      owner.resume()
      paint()
    },
    replay() {
      replay += 1
      select("question")
    },
    dispose() {
      owner.select(null)
      current = null
      paint()
    },
    state() {
      return { ...owner.snapshot(), unavailable, presented, reveal, receipt }
    },
  },
})
select("question")
