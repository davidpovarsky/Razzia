import {
  PLATFORM_CLOSING_DURATION_MS,
  birthdayTransitionSchema,
  isManualBirthdayTribute,
  isStaffClosingPrelude,
  readPlatformOpening,
  readTerminalFinaleStartedAt,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import {
  BirthdayTributeSweep,
  StaffPartyClosingSweep,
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
  themeVersion?: string
}>

export function PlatformGameClosing(props: Props) {
  return props.role === "player" ? props.children : <HostClosing {...props} />
}

function HostClosing({
  children,
  extensionState,
  legacyFinished,
  themeId,
  themeVersion,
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
  const closingPrelude = useMemo(() => {
    if (!step || typeof step !== "object") {
      return null
    }

    const scene = (step as { scene?: Record<string, unknown> }).scene
    if (!scene || typeof scene.kind !== "string") {
      return null
    }

    const caption = {
      kind: scene.kind,
      title: typeof scene.title === "string" ? scene.title : undefined,
      subtitle: typeof scene.subtitle === "string" ? scene.subtitle : undefined,
      description:
        typeof scene.description === "string" ? scene.description : undefined,
    }
    if (
      isStaffClosingPrelude(
        themeId && themeVersion
          ? { id: themeId, version: themeVersion }
          : undefined,
        {
          ...caption,
          mediaUrl:
            typeof scene.mediaUrl === "string" ? scene.mediaUrl : undefined,
        },
      )
    ) {
      return "staff"
    }

    if (themeId !== "birthday-spotlight" || scene.kind !== "transition") {
      return null
    }

    const birthday = birthdayTransitionSchema.safeParse(scene.birthday)
    return birthday.success &&
      isManualBirthdayTribute({
        ...caption,
        advance: typeof scene.advance === "string" ? scene.advance : undefined,
        birthday: birthday.data,
      })
      ? "birthday"
      : null
  }, [step, themeId, themeVersion])
  const heldPrelude = useRef<"birthday" | "staff" | null>(null)
  const phase = extensionState?.phase
  useLayoutEffect(() => {
    // Preserve the outgoing caption while the terminal envelope hands off to
    // the curtain clock, even if the timeline step is already gone.
    if (
      closingPrelude ||
      (!enabled && (step || (phase !== "scene" && phase !== "finished")))
    ) {
      heldPrelude.current = closingPrelude
    }
  }, [enabled, closingPrelude, phase, step])

  const prelude = closingPrelude ?? heldPrelude.current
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
        elapsedMs === null ? undefined : prelude === "staff" ? (
          <StaffPartyClosingSweep elapsedMs={elapsedMs} paused={paused} />
        ) : prelude === "birthday" ? (
          <BirthdayTributeSweep elapsedMs={elapsedMs} paused={paused} />
        ) : undefined
      }
    >
      {children}
    </PlatformClosingBoundary>
  )
}
