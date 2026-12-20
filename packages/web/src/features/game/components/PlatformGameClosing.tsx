import {
  PLATFORM_CLOSING_DURATION_MS,
  birthdayTransitionSchema,
  isManualBirthdayTribute,
  readPlatformOpening,
  readTerminalFinaleStartedAt,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import {
  BirthdayTributeSweep,
  PlatformClosingBoundary,
  PlatformClosingPlayback,
} from "@razzia/extensions/presentation"
import { useReducedMotion } from "motion/react"
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react"
import { usePlatformClock } from "./use-platform-clock"

/** Product curtain around every host/theme surface; player screens remain usable. */
type Props = PropsWithChildren<{
  extensionState?: ExtensionStateEnvelope | null
  role: "manager" | "spectator" | "player"
  legacyFinished?: boolean
  themeId?: string
}>

export function PlatformGameClosing(props: Props) {
  return props.role === "player" ? props.children : <HostClosing {...props} />
}

function HostClosing({
  children,
  extensionState,
  legacyFinished,
  themeId,
}: Props) {
  const launch = readPlatformOpening(extensionState?.extras.presentationLaunch)
  const ending = launch?.stage === "closing" || launch?.stage === "closed"
  const authoredStartedAt = readTerminalFinaleStartedAt(
    extensionState?.extras.activeTimelineStep,
  )
  const needsLocalClosing = !launch && Boolean(legacyFinished)
  const [localStartedAt, setLocalStartedAt] = useState<number | null>(null)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The final legacy status starts the local presentation clock.
    setLocalStartedAt(needsLocalClosing ? Date.now() : null)
  }, [needsLocalClosing])
  const enabled = ending || authoredStartedAt !== null
  const step = extensionState?.extras.activeTimelineStep
  const manualTribute = useMemo(() => {
    if (themeId !== "birthday-spotlight" || !step || typeof step !== "object") {
      return false
    }

    const scene = (step as { scene?: Record<string, unknown> }).scene
    if (!scene || scene.kind !== "transition") {
      return false
    }

    const birthday = birthdayTransitionSchema.safeParse(scene.birthday)
    return (
      birthday.success &&
      isManualBirthdayTribute({
        kind: scene.kind,
        advance: typeof scene.advance === "string" ? scene.advance : undefined,
        title: typeof scene.title === "string" ? scene.title : undefined,
        description:
          typeof scene.description === "string" ? scene.description : undefined,
        birthday: birthday.data,
      })
    )
  }, [step, themeId])
  const heldTribute = useRef(false)
  const phase = extensionState?.phase
  useLayoutEffect(() => {
    // The terminal envelope may release its timeline step before the closing
    // clock arrives. Keep the tribute only across that terminal handoff.
    if (!enabled && (step || (phase !== "scene" && phase !== "finished"))) {
      heldTribute.current = manualTribute
    }
  }, [enabled, manualTribute, phase, step])

  const paused = extensionState?.pause?.paused ?? false
  const { now } = usePlatformClock(
    (ending || authoredStartedAt !== null) && launch?.stage !== "closed",
    paused,
  )
  const reducedMotion = useReducedMotion() ?? false
  let elapsedMs: number | null = null

  if (enabled) {
    if (launch?.stage === "closed") {
      elapsedMs = PLATFORM_CLOSING_DURATION_MS
    } else if (ending && launch.startedAt !== null) {
      elapsedMs =
        paused && typeof extensionState?.pause?.remainingMs === "number"
          ? PLATFORM_CLOSING_DURATION_MS - extensionState.pause.remainingMs
          : now - launch.startedAt
    } else if (authoredStartedAt !== null) {
      const sceneElapsedMs = extensionState?.extras.sceneElapsedMs
      elapsedMs =
        paused && typeof sceneElapsedMs === "number"
          ? sceneElapsedMs
          : now - authoredStartedAt
    }
  }

  if (!launch && authoredStartedAt === null) {
    return (
      <PlatformClosingPlayback
        startedAt={needsLocalClosing ? localStartedAt : null}
        reducedMotion={reducedMotion}
      >
        {children}
      </PlatformClosingPlayback>
    )
  }

  return (
    <PlatformClosingBoundary
      elapsedMs={elapsedMs}
      reducedMotion={reducedMotion}
      prelude={
        themeId === "birthday-spotlight" &&
        heldTribute.current &&
        elapsedMs !== null ? (
          <BirthdayTributeSweep elapsedMs={elapsedMs} paused={paused} />
        ) : undefined
      }
    >
      {children}
    </PlatformClosingBoundary>
  )
}
