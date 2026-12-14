import "@vitejs/plugin-react/preamble"
/**
 * QA only. These explicitly synthetic values exercise the actual production
 * presentation components; this fixture has no socket, room or scoring engine.
 */
import "@fontsource-variable/rubik/wght.css"
import "../../../packages/web/src/index.css"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { resolveShowTheme } from "../../src/core/show-themes"
import {
  SHOW_THEME_SLOTS,
  type ShowThemeRole,
  type ShowThemeSlotId,
} from "../../src/core/show-themes/selection"
import {
  ShowThemeScope,
  themeAdapterAsset,
} from "../../src/presentation/show-themes/context"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4Cue,
  TadazzV4Data,
  TadazzV4StageHandle,
  TadazzV4Scene,
} from "../../src/presentation/tadazz-v4/types"
import { TadazzV4StageAdapter } from "../../src/presentation/tadazz-show/TadazzV4StageAdapter"
import type { TadazzStageHandle } from "../../src/presentation/tadazz-show/TadazzStage"
import { NativeClassicLobbyPanel } from "../../src/presentation/show-library-preview/native-room-panel"
import { NativeClassicPlayerResult } from "../../src/presentation/show-library-preview/native-player-result"
import { NativeClassicScene } from "../../src/presentation/show-library-preview/native-classic-scene"
import { resolveRoomJoin } from "../../src/presentation/room-join/contract"
import {
  APPROVED_THEME_IDS,
  type ApprovedThemeId,
} from "../../src/presentation/original-themes/approved-theme-contract"

type Slot = ShowThemeSlotId | "winner" | "video" | "roundRecap" | "topPick"
interface SlotOptions {
  answerCount?: number
  imageAnswers?: boolean
  mode?: "quiz" | "survey"
  counts?: number[]
  direction?: "rtl" | "ltr"
  question?: string
  questionKey?: string
  seconds?: number
  teams?: TadazzV4Data["teams"]
  continuous?: boolean
  pauseAtCue?: string
  role?: ShowThemeRole
  questionImage?: string
  selectedIndices?: number[]
  showPercentages?: boolean
  title?: string
  subtitle?: string
  mediaUrl?: string
  mediaType?: "image" | "video"
}
interface FixtureState {
  family: ApprovedThemeId
  role: ShowThemeRole
  reducedMotion: boolean
  mounted: boolean
  driver: "direct" | "adapter"
  custom: ReactNode
  slot: Slot
  direction: "rtl" | "ltr"
}
interface FixtureAPI {
  ready: boolean
  theme: ApprovedThemeId
  slots: readonly string[]
  selected: number[]
  cues: Array<{ name: string; scene: string }>
  setTheme(id: ApprovedThemeId): Promise<void>
  setRole(role: ShowThemeRole): Promise<void>
  showSlot(
    slot: Slot,
    options?: SlotOptions,
  ): Promise<{ slot: Slot; scene?: TadazzV4Scene }>
  pause(): void
  resume(): void
  setReducedMotion(value: boolean): Promise<void>
  patchData(data: Partial<TadazzV4Data>): void
  unmount(): Promise<void>
  mount(): Promise<void>
}
declare global {
  interface Window {
    __approvedThemeQA?: FixtureAPI
  }
}

const i18n = createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  resources: {
    en: {
      game: {
        gamePinLabel: "GAME PIN",
        joinInstruction: "JOIN AT",
        showQrCode: "Show QR code",
        waitingForPlayers: "Waiting for players",
        resultTop: "Your rank: ",
        rank: "{{count}}",
        resultBehind: " · Behind ",
        correct: "Correct answer!",
        incorrect: "Next question, next chance",
      },
    },
  },
})

const firstQuestions: Record<
  ApprovedThemeId,
  { question: string; answers: string[] }
> = {
  "royal-quiz": {
    question: "Which city is known as the City of Canals?",
    answers: ["Venice", "Paris", "Rome", "Amsterdam", "Vienna"],
  },
  "neon-arcade": {
    question: "Which of these fruits is yellow?",
    answers: ["Apple", "Banana", "Grapes", "Strawberry", "Blueberry"],
  },
  "mystery-noir": {
    question:
      "The note says: the golden key opens the vault. Which key will you choose?",
    answers: [
      "Silver key",
      "Golden key",
      "Copper key",
      "Iron key",
      "Wooden key",
    ],
  },
  "sports-arena": {
    question: "How many players start on one football team?",
    answers: ["9", "10", "11", "12", "13"],
  },
  "magic-storybook": {
    question: "Who will guard the enchanted castle?",
    answers: ["Dragon", "Wizard", "Knight", "Fox", "Griffin"],
  },
  "retro-tv": {
    question: "What did we use to record our favourite TV shows?",
    answers: ["VCR", "Walkman", "Radio", "Pager", "Telephone"],
  },
}
const syntheticTeams = [
  { id: "fixture-team-a", name: "Blue Stars", score: 1420 },
  { id: "fixture-team-b", name: "Golden Keys", score: 1280 },
  { id: "fixture-team-c", name: "Red Rockets", score: 1130 },
  { id: "fixture-team-d", name: "Silver Owls", score: 980 },
]
const correctChoices: Record<ApprovedThemeId, number> = {
  "royal-quiz": 0,
  "neon-arcade": 1,
  "mystery-noir": 1,
  "sports-arena": 2,
  "magic-storybook": 0,
  "retro-tv": 0,
}
const slots: Partial<Record<Slot, TadazzV4Scene>> = {
  opening: "grand-opening",
  question: "question",
  answerCards: "picture-answers",
  voting: "voting-open",
  timer: "countdown",
  voteLock: "vote-locked",
  resultsReveal: "survey-results",
  leaderboard: "leaderboard",
  rankUpdate: "leaderboard",
  interlude: "interlude",
  closing: "grand-finale",
  roundRecap: "round-recap",
  topPick: "top-pick",
}
const paint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
const text = (
  _key: string,
  fallback: string,
  values?: Record<string, unknown>,
) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    // oxlint-disable-next-line typescript/no-base-to-string -- Shared generic tx contract intentionally uses String: preserve nullish fallback, 0, false, Symbol, custom coercion and thrown errors.
    String(values?.[key] ?? ""),
  )

function Fixture() {
  const [state, setState] = useState<FixtureState>({
    family: "royal-quiz",
    role: "manager",
    reducedMotion: false,
    mounted: true,
    driver: "direct",
    custom: null,
    slot: "firstPaint",
    direction: "ltr",
  })
  const stateRef = useRef(state)
  stateRef.current = state
  const direct = useRef<TadazzV4StageHandle>(null)
  const adapter = useRef<TadazzStageHandle>(null)
  const latestData = useRef<TadazzV4Data>({})
  const pauseAtCue = useRef<string | null>(null)
  const theme = resolveShowTheme({
    selection: { id: state.family, version: "1.1.0", overrides: {} },
    role: state.role,
  })
  const backdrop = themeAdapterAsset(theme, "showBackdrop")

  useLayoutEffect(() => {
    const update = (patch: Partial<FixtureState>) =>
      flushSync(() => setState((previous) => ({ ...previous, ...patch })))
    const currentTheme = () =>
      resolveShowTheme({
        selection: {
          id: stateRef.current.family,
          version: "1.1.0",
          overrides: {},
        },
        role: stateRef.current.role,
      })
    const dataFor = (options: SlotOptions): TadazzV4Data => {
      const { current } = stateRef
      const seed = firstQuestions[current.family]
      const answerCount = Math.max(2, Math.min(5, options.answerCount ?? 4))
      const choices = seed.answers.slice(0, answerCount)
      const correctChoice = Math.min(
        correctChoices[current.family],
        answerCount - 1,
      )
      choices[correctChoice] = seed.answers[correctChoices[current.family]]
      const answers = choices.map((title, index) => ({
        title,
        ...(options.imageAnswers
          ? {
              imageUrl: `/tadazz-show/originals/${APPROVED_THEME_IDS[index]}/1.1.0/backdrop.webp`,
              alt: `Synthetic image choice ${index + 1}: ${title}`,
              display: "both" as const,
            }
          : {}),
      }))
      const question = options.question ?? seed.question
      const key =
        options.questionKey ??
        `synthetic:${current.family}:${question}:${answerCount}:${Boolean(options.imageAnswers)}`
      const seconds = Math.max(1, options.seconds ?? 25)

      return {
        questionKey: key,
        question,
        questionImage: options.questionImage,
        number: 1,
        round: 1,
        totalQuestions: 18,
        answerCount,
        answers,
        mode: options.mode ?? "quiz",
        solutions: options.mode === "survey" ? undefined : [correctChoice],
        counts:
          options.counts ??
          Array.from({ length: answerCount }, (_, index) =>
            index === correctChoice ? 9 : 2,
          ),
        teams: options.teams ?? syntheticTeams,
        teamMode: true,
        seconds,
        remainingSeconds: seconds,
        deadlineMs: Date.now() + seconds * 1000,
        selectedIndices: options.selectedIndices,
        showPercentages: options.showPercentages,
        title: options.title ?? "The next great moment",
        subtitle: options.subtitle ?? "Every answer can change the game.",
        winners: answers,
        interactive: current.role === "player",
        onSelectOption: (index) => {
          const currentApi = window.__approvedThemeQA

          if (!currentApi) {
            throw new Error("Approved-theme fixture API is unavailable")
          }

          currentApi.selected.push(index)
          direct.current?.patchData({
            selectedIndices: [index],
            selectedIndex: index,
          })
        },
        backgroundUrl: themeAdapterAsset(currentTheme(), "showBackdrop"),
        questionAlreadyOnStage: Boolean(options.continuous),
        cardsAlreadyOnStage: Boolean(options.continuous),
        labels: {
          correctAnswer: "Correct answer",
          audienceFavourite: "Audience favourite",
          jointAudienceFavourite: "Joint audience favourites",
          noVotes: "No votes yet",
        },
      }
    }
    const api: FixtureAPI = {
      ready: true,
      theme: stateRef.current.family,
      slots: SHOW_THEME_SLOTS,
      selected: [],
      cues: [],
      async setTheme(id) {
        if (!APPROVED_THEME_IDS.includes(id)) {
          throw new Error(`Unknown approved theme: ${id}`)
        }

        api.ready = false
        pauseAtCue.current = null
        update({
          family: id,
          driver: "direct",
          slot: "firstPaint",
          custom: null,
          mounted: true,
        })
        latestData.current = {}
        api.theme = id
        const artwork = new Image()
        artwork.src = `/tadazz-show/originals/${id}/1.1.0/backdrop.webp`
        await artwork.decode()
        await paint()
        api.ready = true
      },
      async setRole(role) {
        update({ role })
        await paint()
      },
      async showSlot(slot, options = {}) {
        api.ready = false
        pauseAtCue.current = null

        if (options.role) {
          update({ role: options.role })
        }

        const direction = options.direction ?? "ltr"
        document.documentElement.dir = direction
        let custom: ReactNode = null
        const isAdapter = [
          "lobby",
          "personalResult",
          "winner",
          "video",
        ].includes(slot)

        if (slot === "lobby") {
          const join = resolveRoomJoin({
            origin: window.location.origin,
            inviteCode: "135790",
            role: stateRef.current.role,
            locked: false,
            directory: { joinMode: "web-only" },
            connectedCount: 4,
          })
          custom = (
            <NativeClassicLobbyPanel
              join={join}
              isManager={stateRef.current.role === "manager"}
              tx={text}
              players={syntheticTeams.map((entry) => ({
                id: entry.id,
                username: entry.name,
                connected: true,
              }))}
            />
          )
        } else if (slot === "personalResult") {
          custom = (
            <NativeClassicPlayerResult
              correct
              message="game:correct"
              points={720}
              rank={2}
              aheadOfMe="Blue Stars"
              survey={options.mode === "survey"}
            />
          )
        } else if (slot === "video") {
          custom = (
            <NativeClassicScene
              scene={{
                id: "synthetic-media",
                kind: "media",
                title: "Synthetic media scene",
                durationMs: 8000,
                advance: "auto",
                mediaUrl:
                  options.mediaUrl ??
                  `/tadazz-show/originals/${stateRef.current.family}/1.1.0/backdrop.webp`,
                mediaType: options.mediaType ?? "image",
                mediaFit: "contain",
                textOverlay: false,
              }}
              elapsedMs={0}
              paused
              epoch={1}
            />
          )
        }

        update({
          mounted: true,
          driver: isAdapter ? "adapter" : "direct",
          custom,
          slot,
          direction,
        })
        const data = dataFor(options)
        latestData.current = data
        const scene = slots[slot]
        pauseAtCue.current = options.pauseAtCue ?? null

        if (slot === "firstPaint") {
          direct.current?.clear()
        } else if (slot === "zzTransition") {
          void direct.current?.wipe()
        } else if (slot === "winner") {
          void adapter.current?.showFinale({ name: "Blue Stars", score: 1420 })
        } else if (isAdapter) {
          void adapter.current?.showCustomScreen()
        } else if (scene) {
          void direct.current?.play(scene, data)
        } else {
          throw new Error(`Unknown fixture slot: ${slot}`)
        }

        await paint()
        api.ready = true

        return { slot, scene }
      },
      pause() {
        if (stateRef.current.driver === "direct") {
          direct.current?.pause()
        } else {
          adapter.current?.pauseAnimations?.()
        }
      },
      resume() {
        if (stateRef.current.driver === "direct") {
          direct.current?.resume()
        } else {
          adapter.current?.resumeAnimations?.()
        }
      },
      async setReducedMotion(value) {
        update({ reducedMotion: value })
        await paint()
      },
      patchData(data) {
        latestData.current = { ...latestData.current, ...data }
        direct.current?.patchData(data)
      },
      async unmount() {
        api.ready = false
        pauseAtCue.current = null
        update({ mounted: false })
        await paint()
      },
      async mount() {
        update({ mounted: true })
        await paint()
        api.ready = true
      },
    }
    window.__approvedThemeQA = api

    return () => {
      api.ready = false
    }
  }, [])

  const onCue = (cue: TadazzV4Cue) => {
    const api = window.__approvedThemeQA
    api?.cues.push(cue)

    if (pauseAtCue.current === cue.name) {
      pauseAtCue.current = null
      api?.pause()
    }
  }

  return (
    <I18nextProvider i18n={i18n}>
      <div
        data-approved-fixture
        data-fixture-theme={state.family}
        data-fixture-slot={state.slot}
        data-fixture-role={state.role}
        dir={state.direction}
      >
        {state.mounted ? (
          <ShowThemeScope theme={theme}>
            {state.driver === "direct" ? (
              <TadazzV4Stage
                key={`direct:${state.family}`}
                ref={direct}
                initialData={{ backgroundUrl: backdrop }}
                reducedMotion={state.reducedMotion}
                onCue={onCue}
              />
            ) : (
              <TadazzV4StageAdapter
                key={`adapter:${state.family}`}
                ref={adapter}
                customScreen={state.custom}
                backdropUrl={backdrop}
                reducedMotion={state.reducedMotion}
                onCue={onCue}
              />
            )}
          </ShowThemeScope>
        ) : null}
      </div>
      <aside data-approved-fixture-caption>
        QA fixture · synthetic players, votes and scores · native production
        renderer
      </aside>
    </I18nextProvider>
  )
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Approved-theme fixture root is missing")
}

createRoot(root).render(<Fixture />)
