// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import { STATUS, type Status } from "@razzia/common/types/game/status"
import { type ExtensionStateEnvelope } from "@razzia/extensions/core"
import type { HostCommandInput } from "./host-command-channel"
import { useHostGameCommand } from "./use-host-game-command"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

export const DOUBLE_PRESS_WINDOW_MS = 500

export type PresentationShortcut =
  "next" | "previous" | "end-timer" | "pause-toggle" | "restart" | "exit"

export function shouldIgnorePresentationShortcut(
  event: KeyboardEvent,
): boolean {
  if (
    event.repeat ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  ) {
    return true
  }

  // Entering native fullscreen can briefly move focus outside Radix's trap.
  // An open modal still owns the keyboard during that focus handoff.
  if (
    typeof document !== "undefined" &&
    document.querySelector?.(
      "[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']",
    )
  ) {
    return true
  }

  const active =
    (event.target as HTMLElement | null) ??
    (typeof document !== "undefined"
      ? (document.activeElement as HTMLElement | null)
      : null)

  if (!active) {
    return false
  }

  const tag = active.tagName?.toUpperCase()

  if (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A" ||
    active.isContentEditable
  ) {
    return true
  }

  return Boolean(
    active.closest?.(
      "dialog, [role='dialog'], [role='alertdialog'], [data-state='open'], [data-radix-portal]",
    ),
  )
}

export function resolvePresentationShortcut(
  event: Pick<KeyboardEvent, "key" | "shiftKey"> &
    Partial<Pick<KeyboardEvent, "code">>,
): PresentationShortcut | null {
  if (event.key === "Escape") {
    return "exit"
  }

  if (event.shiftKey) {
    return null
  }

  if (event.key.toLowerCase() === "r" || event.code === "KeyR") {
    return "restart"
  }

  if (event.key === "ArrowRight") {
    return "next"
  }

  if (event.key === "ArrowLeft") {
    return "previous"
  }

  if (event.key === "Enter") {
    return "end-timer"
  }

  if (event.key === " ") {
    return "pause-toggle"
  }

  return null
}

export function isDoublePress(
  previous: {
    chord: string
    until: number
    scope?: string
  } | null,
  press: { chord: string; scope?: string },
  now: number,
): boolean {
  return (
    previous?.chord === press.chord &&
    previous.until >= now &&
    previous.scope === press.scope
  )
}

export interface HostPresentationCommandOptions {
  enabled: boolean
  statusName: Status | undefined
  extensionState: ExtensionStateEnvelope | null
  currentQuestion: number
  onExit: () => void
  onAdvanceFallback?: () => void
}

/** Keyboard controller remains mounted even while every visual host control is absent. */
export function useHostPresentationCommands({
  enabled,
  statusName,
  extensionState,
  currentQuestion,
  onExit,
  onAdvanceFallback,
}: HostPresentationCommandOptions): void {
  const { isConnected, connectionGeneration, sendCommand } = useHostGameCommand(
    extensionState?.gameId,
  )
  const confirmationRef = useRef<{
    chord: string
    until: number
    scope: string
  } | null>(null)
  const latestRef = useRef({
    enabled,
    statusName,
    extensionState,
    currentQuestion,
    onExit,
    onAdvanceFallback,
    isConnected,
    connectionGeneration,
    sendCommand,
  })
  useLayoutEffect(() => {
    latestRef.current = {
      enabled,
      statusName,
      extensionState,
      currentQuestion,
      onExit,
      onAdvanceFallback,
      isConnected,
      connectionGeneration,
      sendCommand,
    }
  })
  useEffect(() => {
    if (!enabled) {
      confirmationRef.current = null
    }
  }, [enabled])
  useEffect(() => {
    const send = (command: HostCommandInput) => {
      latestRef.current.sendCommand(command)
    }
    const confirmDestructive = (chord: string, scope: string): boolean => {
      const now = Date.now()
      const pending = confirmationRef.current

      if (isDoublePress(pending, { chord, scope }, now)) {
        confirmationRef.current = null

        return true
      }

      confirmationRef.current = {
        chord,
        scope,
        until: now + DOUBLE_PRESS_WINDOW_MS,
      }

      return false
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const { current } = latestRef

      if (!current.enabled || shouldIgnorePresentationShortcut(event)) {
        if (!event.repeat) {
          confirmationRef.current = null
        }

        return
      }

      const chord = `${event.shiftKey ? "Shift+" : ""}${event.key}`
      const shortcut = resolvePresentationShortcut(event)

      if (!shortcut) {
        confirmationRef.current = null

        return
      }

      event.preventDefault()
      event.stopPropagation()

      if (shortcut === "exit") {
        current.onExit()

        return
      }

      if (!current.isConnected) {
        confirmationRef.current = null

        return
      }

      const state = current.extensionState

      if (!state) {
        confirmationRef.current = null

        return
      }

      // Validate authority scope at each press, before any passive effect could run.
      // Presence/clock seq updates alone do not interrupt a valid physical pair.
      const scope = JSON.stringify([
        state.gameId,
        state.epoch,
        current.connectionGeneration,
      ])

      if (!confirmDestructive(chord, scope)) {
        return
      }

      const { epoch } = state
      const paused = Boolean(state.pause?.paused)
      const isScene = state.phase === "scene"
      const isInterlude = state.phase === "interlude"

      if (shortcut === "pause-toggle") {
        send({
          action: paused ? "RESUME_GAME" : "PAUSE_GAME",
          payload: { epoch },
        })

        return
      }

      if (shortcut === "restart") {
        if (
          current.currentQuestion > 0 &&
          ((
            [
              STATUS.SHOW_QUESTION,
              STATUS.SELECT_ANSWER,
              STATUS.SHOW_RESPONSES,
            ] as readonly string[]
          ).includes(current.statusName ?? "") ||
            state.phase === "responses")
        ) {
          send({
            action: "REPLAY_FROM_CHECKPOINT",
            payload: {
              epoch,
              questionIndex: current.currentQuestion - 1,
              confirmed: true,
            },
          })
        }

        return
      }

      if (paused) {
        return
      }

      if (shortcut === "end-timer") {
        if (current.statusName === STATUS.SELECT_ANSWER) {
          send({
            action: "END_ANSWER_TIMER",
            payload: {
              epoch,
              questionIndex: Math.max(0, current.currentQuestion - 1),
            },
          })
        }

        return
      }

      if (shortcut === "next") {
        if (
          current.statusName === STATUS.SELECT_ANSWER &&
          state.phase !== "responses" &&
          !isScene
        ) {
          send({
            action: "SKIP_QUESTION",
            payload: {
              epoch,
              questionIndex: Math.max(0, current.currentQuestion - 1),
              reason: "Double-press next question",
            },
          })

          return
        }

        if (isInterlude) {
          send({
            action: "END_OR_SKIP_INTERLUDE",
            payload: { epoch, reason: "manual" },
          })
        } else if (
          isScene ||
          state.phase === "responses" ||
          current.statusName === STATUS.SHOW_ROOM ||
          current.statusName === STATUS.SHOW_RESPONSES ||
          current.statusName === STATUS.SHOW_LEADERBOARD
        ) {
          send({
            action: "NEXT_SCREEN",
            payload: { epoch, phase: state.phase },
          })
        } else if (!state.gameId) {
          current.onAdvanceFallback?.()
        }

        return
      }

      if (shortcut === "previous") {
        const canPrevious = state.extras.canPrevious === true

        if (canPrevious) {
          send({
            action: "PREVIOUS_SCREEN",
            payload: { epoch, phase: state.phase, confirmed: true },
          })
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown, {
      capture: true,
    })

    return () => {
      window.removeEventListener("keydown", handleKeyDown, {
        capture: true,
      })
    }
  }, [])
}

export function useHostPresentation(enabled: boolean) {
  const [isPresenting, setIsPresenting] = useState(false)
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const targetRef = useRef<HTMLElement | null>(null)
  const enterAttemptRef = useRef(0)
  const exitPromiseRef = useRef<Promise<void> | null>(null)
  const exit = useCallback(() => {
    enterAttemptRef.current += 1
    targetRef.current = null
    setIsPending(false)
    setIsPresenting(false)
    setError(null)

    if (document.fullscreenElement) {
      // Chrome may paint the restored toolbar before the native exit event.
      // A new enter must wait for that event or the old exit cancels it later.
      const exiting = new Promise<void>((resolve) => {
        const complete = () => {
          if (document.fullscreenElement) {
            return
          }

          document.removeEventListener("fullscreenchange", complete)
          resolve()
        }
        document.addEventListener("fullscreenchange", complete)
        void document
          .exitFullscreen()
          .then(() => {
            if (!document.fullscreenElement) {
              requestAnimationFrame(complete)
            }
          })
          .catch(() => {
            document.removeEventListener("fullscreenchange", complete)
            resolve()
          })
      })
      exitPromiseRef.current = exiting
      void exiting.then(() => {
        if (exitPromiseRef.current === exiting) {
          exitPromiseRef.current = null
        }
      })
    }
  }, [])
  const enter = useCallback(
    async (target: HTMLElement | null) => {
      if (!enabled || !target?.requestFullscreen) {
        setIsPending(false)
        setError("fullscreen-unavailable")

        return false
      }

      const attempt = enterAttemptRef.current + 1
      enterAttemptRef.current = attempt
      setError(null)
      setIsPending(true)

      try {
        await exitPromiseRef.current

        if (attempt !== enterAttemptRef.current) {
          return false
        }

        targetRef.current = target
        await target.requestFullscreen()

        if (attempt !== enterAttemptRef.current) {
          if (
            targetRef.current === null &&
            document.fullscreenElement === target
          ) {
            await document.exitFullscreen().catch(() => undefined)
          }

          return false
        }

        if (document.fullscreenElement !== target) {
          setIsPending(false)
          setError("fullscreen-denied")

          return false
        }

        setIsPending(false)
        setIsPresenting(true)
        target.tabIndex = -1
        target.focus({
          preventScroll: true,
        })

        return true
      } catch {
        setIsPresenting(false)
        setError("fullscreen-denied")
        setIsPending(false)

        return false
      }
    },
    [enabled],
  )
  useEffect(() => {
    const change = () => {
      const active = Boolean(
        targetRef.current && document.fullscreenElement === targetRef.current,
      )
      setIsPending(false)
      setIsPresenting(active)

      if (active) {
        // Host chrome disappears after the fullscreen event. Refit the 16:9
        // stage on the following painted frame, once its viewport has expanded.
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            window.dispatchEvent(new Event("resize")),
          ),
        )
      }

      if (!active) {
        targetRef.current = null
      }
    }
    const failed = () => {
      setIsPending(false)
      setIsPresenting(false)
      setError("fullscreen-denied")
    }
    document.addEventListener("fullscreenchange", change)
    document.addEventListener("fullscreenerror", failed)

    return () => {
      document.removeEventListener("fullscreenchange", change)
      document.removeEventListener("fullscreenerror", failed)
    }
  }, [])

  return {
    isPresenting,
    isPending,
    error,
    enter,
    exit,
  }
}
