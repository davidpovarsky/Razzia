import { RuntimePosterCapture, registerRuntimeCapture } from "./runtime-capture"
import {
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  RendererMessageGuard,
  packageChoiceAnswerAllowed,
  packageEditableElementAllowed,
  packageEstimationAnswerAllowed,
  packageStoryTieAllowed,
  type RuntimeMediaRect,
  type RuntimeElementSelectionAction,
  type RuntimeSnapshotMetadataVersion,
  runtimeSnapshotForCapabilities,
  runtimeSnapshotSchema,
  type RuntimeSnapshot,
} from "../../core/packages/protocol"
import { projectThemePresentationCopy } from "../../core/presentation-copy"
import type { ShowThemeDefinition } from "../../core/show-themes/definition"

export function ThemeSandboxHost({
  url,
  snapshot: sourceSnapshot,
  themeDefinition,
  onAnswer,
  onEstimation,
  onSelectElement,
  onResolveStoryTie,
  allowPosterCapture = false,
  trustedMedia,
  trustedMediaSlots,
  minimumSnapshotMetadataVersion,
  onAudioCue,
  onReady,
  onFallback,
  fallback,
  overlay,
  title,
}: {
  url: string
  snapshot: RuntimeSnapshot
  themeDefinition?: Pick<ShowThemeDefinition, "localizations">
  onAnswer: (ids: string[]) => void
  onEstimation?: (value: number) => void
  onResolveStoryTie?: (candidateIndex: number) => void
  /** Read-only application previews may request pixels through the trusted bridge. */
  allowPosterCapture?: boolean
  onSelectElement?: (
    elementId: string,
    rect?: RuntimeMediaRect | null,
    action?: RuntimeElementSelectionAction,
  ) => void
  /** Trusted native media rendered in the SDK's declared viewport slot. */
  trustedMedia?: ReactNode
  trustedMediaSlots?: Readonly<Record<string, ReactNode>>
  minimumSnapshotMetadataVersion?: RuntimeSnapshotMetadataVersion
  onAudioCue?: (id: string) => void
  /** Fires once after the frame's authenticated READY, not its load event. */
  onReady?: () => void
  fallback: ReactNode
  overlay?: ReactNode
  title: string
  onFallback?: () => void
}) {
  const snapshot = useMemo(() => {
    if (!themeDefinition) {
      return sourceSnapshot
    }

    const { presentationCopy: _oldCopy, ...state } = sourceSnapshot
    const presentationCopy = projectThemePresentationCopy(
      themeDefinition,
      sourceSnapshot.locale,
    )

    return presentationCopy ? { ...state, presentationCopy } : state
  }, [sourceSnapshot, themeDefinition])
  const frame = useRef<HTMLIFrameElement>(null)
  const current = useRef({
    snapshot,
    onAnswer,
    onEstimation,
    onResolveStoryTie,
    onSelectElement,
    minimumSnapshotMetadataVersion,
    onAudioCue,
    onReady,
    onFallback,
  })
  useLayoutEffect(() => {
    current.current = {
      snapshot,
      onAnswer,
      onEstimation,
      onResolveStoryTie,
      onSelectElement,
      minimumSnapshotMetadataVersion,
      onAudioCue,
      onReady,
      onFallback,
    }
  }, [
    snapshot,
    onAnswer,
    onEstimation,
    onResolveStoryTie,
    onSelectElement,
    minimumSnapshotMetadataVersion,
    onAudioCue,
    onReady,
    onFallback,
  ])
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [metadataVersion, setMetadataVersion] = useState<
    RuntimeSnapshotMetadataVersion | undefined
  >()
  const [mediaLayouts, setMediaLayouts] = useState<
    Record<string, RuntimeMediaRect>
  >({})
  const [joinFallbackHref, setJoinFallbackHref] = useState("")
  const [failureCode, setFailureCode] = useState("")
  const fail = useCallback((code: string) => {
    setFailureCode(code)
    setFailed(true)
  }, [])
  useEffect(() => {
    if (failed) {
      current.current.onFallback?.()
    }
  }, [failed])
  const connection = useRef<{
    channel: string
    sequence: number
    ready: boolean
    loaded: boolean
    lastHealth: number
    snapshotMetadataVersion?: RuntimeSnapshotMetadataVersion
    notified: boolean
    negotiationTimer?: ReturnType<typeof setTimeout>
  } | null>(null)
  const [captures] = useState(
    () =>
      new RuntimePosterCapture((message) => {
        const target = frame.current?.contentWindow

        if (!connection.current?.ready || !target) {
          throw new Error("Preview capture frame unavailable")
        }

        target.postMessage(message, "*")
      }),
  )
  useLayoutEffect(() => {
    const { origin } = new URL(url)

    if (origin === window.location.origin) {
      return
    }

    // Parent policy also constrains child-initiated navigation. sandbox alone
    // prevents top navigation but does not prohibit navigation of its own frame.
    const policy = document.createElement("meta")
    policy.httpEquiv = "Content-Security-Policy"
    policy.content = `frame-src ${origin}`
    document.head.appendChild(policy)

    return () => policy.remove()
  }, [url])
  const send = useCallback(
    (bootstrap = false) => {
      const state = connection.current

      if (!state || !frame.current?.contentWindow) {
        return
      }

      captures.reset()

      const parsed = runtimeSnapshotSchema.safeParse(current.current.snapshot)

      if (
        !parsed.success ||
        JSON.stringify(current.current.snapshot).length > 8_000_000
      ) {
        fail("SNAPSHOT_INVALID")

        return
      }

      const publicState = runtimeSnapshotForCapabilities(
        parsed.data,
        state.snapshotMetadataVersion,
      )
      state.sequence += 1
      frame.current.contentWindow.postMessage(
        {
          v: 1,
          channel: state.channel,
          roomId: publicState.roomId,
          questionId: publicState.questionId,
          role: publicState.role,
          sequence: state.sequence,
          epoch: publicState.epoch,
          type: bootstrap ? "BOOTSTRAP" : "STATE_SNAPSHOT",
          snapshot: publicState,
          ...(bootstrap ? { assetMap: {} } : {}),
        },
        "*",
      )
    },
    [captures, fail],
  )
  useLayoutEffect(() => {
    const { origin } = new URL(url)

    if (
      origin === window.location.origin ||
      !["https:", "http:"].includes(new URL(url).protocol)
    ) {
      fail("ORIGIN_INVALID")

      return
    }

    setFailed(false)
    setReady(false)
    setMetadataVersion(undefined)
    setMediaLayouts({})
    setJoinFallbackHref("")
    const channel = Array.from(
      crypto.getRandomValues(new Uint8Array(32)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("")
    const guard = new RendererMessageGuard(channel)
    const connectionState: NonNullable<typeof connection.current> = {
      channel,
      sequence: 0,
      ready: false,
      loaded: false,
      lastHealth: Date.now(),
      notified: false,
    }
    connection.current = connectionState
    const createdAt = Date.now()
    const notifyReady = () => {
      if (!connectionState.ready || connectionState.notified) {
        return
      }

      const required = current.current.minimumSnapshotMetadataVersion

      if (
        required &&
        (connectionState.snapshotMetadataVersion ?? 0) < required
      ) {
        connectionState.negotiationTimer ??= setTimeout(() => {
          fail("SDK_CAPABILITY_UNSUPPORTED")
        }, 500)

        return
      }

      clearTimeout(connectionState.negotiationTimer)
      connectionState.negotiationTimer = undefined
      connectionState.notified = true
      setReady(true)
      current.current.onReady?.()
    }
    const listener = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== "null"
      ) {
        return
      }

      const active = current.current.snapshot

      if (
        captures.accept(event.data, {
          channel: connectionState.channel,
          roomId: active.roomId,
          questionId: active.questionId,
          role: active.role,
          epoch: active.epoch,
        })
      ) {
        return
      }

      const data = guard.accept(
        event.data,
        current.current.snapshot,
        Date.now(),
      )

      if (!data) {
        return
      }

      if (data.type === "READY") {
        connectionState.ready = true
        connectionState.loaded = true
        connectionState.lastHealth = Date.now()
        send()

        notifyReady()
      } else if (data.type === "RENDER_HEALTH") {
        connectionState.loaded = true
        connectionState.lastHealth = Date.now()
      } else if (data.type === "RUNTIME_CAPABILITIES") {
        connectionState.snapshotMetadataVersion = Math.max(
          connectionState.snapshotMetadataVersion ?? 1,
          data.snapshotMetadataVersion,
        ) as RuntimeSnapshotMetadataVersion
        setMetadataVersion(connectionState.snapshotMetadataVersion)

        if (connectionState.ready) {
          send()
          notifyReady()
        }
      } else if (data.type === "JOIN_INTENT") {
        const { snapshot: activeSnapshot } = current.current
        const { userActivation } = navigator as {
          userActivation?: UserActivation
        }

        if (
          (connectionState.snapshotMetadataVersion ?? 0) < 3 ||
          activeSnapshot.phase !== "lobby" ||
          !activeSnapshot.joinUrl ||
          !userActivation?.isActive
        ) {
          return
        }

        const target = new URL(activeSnapshot.joinUrl, window.location.origin)

        if (
          target.origin !== window.location.origin ||
          target.pathname !== "/game" ||
          target.search ||
          target.hash
        ) {
          return
        }

        const opened = window.open(target.href, "_blank", "noopener,noreferrer")

        // The fallback remains a real host link when browser popup policy blocks a message-triggered open.
        if (!opened) {
          setJoinFallbackHref(target.href)
        }
      } else if (data.type === "RUNTIME_ERROR") {
        fail("RENDER_FAILED")
      } else if (data.type === "ANSWER_INTENT") {
        const s = current.current.snapshot

        if (
          data.questionId === s.questionId &&
          packageChoiceAnswerAllowed(s, data.optionIds)
        ) {
          current.current.onAnswer(data.optionIds)
        }
      } else if (data.type === "ESTIMATION_ANSWER_INTENT") {
        if (
          (connectionState.snapshotMetadataVersion ?? 0) >= 3 &&
          packageEstimationAnswerAllowed(current.current.snapshot, data.value)
        ) {
          current.current.onEstimation?.(data.value)
        }
      } else if (data.type === "STORY_TIE_INTENT") {
        if (
          (connectionState.snapshotMetadataVersion ?? 0) >= 3 &&
          packageStoryTieAllowed(current.current.snapshot, data.candidateIndex)
        ) {
          current.current.onResolveStoryTie?.(data.candidateIndex)
        }
      } else if (data.type === "ELEMENT_SELECT") {
        if (
          (connectionState.snapshotMetadataVersion ?? 0) >= 3 &&
          packageEditableElementAllowed(
            current.current.snapshot,
            data.elementId,
          )
        ) {
          current.current.onSelectElement?.(
            data.elementId,
            data.rect,
            data.action,
          )
        }
      } else if (
        data.type === "MEDIA_LAYOUT" ||
        data.type === "MEDIA_LAYOUT_BATCH"
      ) {
        if ((connectionState.snapshotMetadataVersion ?? 0) < 3) {
          return
        }

        const { snapshot: activeSnapshot } = current.current
        const admitted = new Set(
          [
            activeSnapshot.media?.key,
            ...(activeSnapshot.mediaSlots ?? []).map((slot) => slot.key),
          ].filter(Boolean),
        )
        const layouts = data.type === "MEDIA_LAYOUT" ? [data] : data.layouts
        setMediaLayouts((previous) => {
          const next = new Map(
            Object.entries(previous).filter(([key]) => admitted.has(key)),
          )
          for (const layout of layouts) {
            if (!admitted.has(layout.mediaKey)) {
              continue
            }

            if (
              layout.rect &&
              layout.rect.width > 0 &&
              layout.rect.height > 0
            ) {
              next.set(layout.mediaKey, layout.rect)
            } else {
              next.delete(layout.mediaKey)
            }
          }

          return Object.fromEntries(next)
        })
      } else {
        current.current.onAudioCue?.(data.cueId)
      }
    }
    window.addEventListener("message", listener)
    const watch = setInterval(() => {
      if (!connectionState.ready) {
        send(true)
      }

      // Download/parsing precedes the renderer's health contract. Start its
      // five-second watchdog when the document loads (or authenticates READY),
      // and keep a separate bounded network admission deadline.
      const timeout = connectionState.loaded ? 5000 : 15000
      const since = connectionState.loaded
        ? connectionState.lastHealth
        : createdAt

      if (Date.now() - since > timeout) {
        fail("HANDSHAKE_OR_HEARTBEAT_TIMEOUT")
      }
    }, 1000)

    return () => {
      window.removeEventListener("message", listener)
      clearInterval(watch)
      clearTimeout(connectionState.negotiationTimer)
      captures.reset()
      connection.current = null
    }
  }, [url, send, fail, captures])
  useEffect(() => {
    if (connection.current?.ready) {
      send()
    }
  }, [snapshot, send])
  useLayoutEffect(() => {
    captures.reset()
  }, [captures, snapshot])
  useLayoutEffect(() => {
    const target = frame.current

    if (!allowPosterCapture || failed || !ready || !target) {
      return
    }

    const unregister = registerRuntimeCapture(target, (signal) => {
      const state = connection.current
      const active = current.current.snapshot

      if (!state?.notified) {
        throw new Error("Preview capture frame is not ready")
      }

      // The trusted capture listener sees this state before its request.
      send()

      return captures.request(
        {
          channel: state.channel,
          roomId: active.roomId,
          questionId: active.questionId,
          role: active.role,
          epoch: active.epoch,
        },
        {
          width: target.clientWidth,
          height: target.clientHeight,
        },
        signal,
      )
    })

    return () => {
      unregister()
      captures.reset()
    }
  }, [allowPosterCapture, captures, failed, ready, send])

  if (failed) {
    return (
      <div
        data-testid="package-runtime-fallback"
        data-runtime-error={failureCode}
        data-runtime-connection={
          connection.current?.ready ? "ready" : "booting"
        }
        className="h-full w-full"
      >
        {fallback}
      </div>
    )
  }

  return (
    <>
      <iframe
        ref={frame}
        src={url}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; autoplay 'none'; clipboard-read 'none'; clipboard-write 'none'"
        title={title}
        onLoad={() => {
          const state = connection.current

          if (state) {
            state.loaded = true
            state.lastHealth = Date.now()
          }

          send(true)
        }}
        onError={() => fail("FRAME_LOAD_FAILED")}
        data-testid="package-runtime-frame"
        data-runtime-metadata={metadataVersion}
        aria-busy={!ready}
        style={{
          visibility:
            minimumSnapshotMetadataVersion && !ready ? "hidden" : "visible",
        }}
        className="h-full w-full border-0"
      />
      {ready &&
        Object.entries(mediaLayouts).map(([key, rect]) => {
          const active =
            snapshot.media?.key === key ||
            snapshot.mediaSlots?.some((slot) => slot.key === key)
          const media =
            snapshot.media?.key === key
              ? trustedMedia
              : trustedMediaSlots?.[key]

          if (!active || !media) {
            return null
          }

          return (
            <div
              key={key}
              data-testid="package-runtime-media"
              data-runtime-media-key={key}
              style={{
                position: "absolute",
                left: `${String(rect.x * 100)}%`,
                top: `${String(rect.y * 100)}%`,
                width: `${String(rect.width * 100)}%`,
                height: `${String(rect.height * 100)}%`,
                overflow: "hidden",
                zIndex: 2,
              }}
            >
              {media}
            </div>
          )
        })}
      {joinFallbackHref && snapshot.phase === "lobby" && (
        <a
          href={joinFallbackHref}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute right-4 bottom-4 z-10 rounded bg-white px-4 py-2 text-black underline"
          onClick={() => setJoinFallbackHref("")}
          data-testid="package-runtime-join-link"
        >
          {new URL(joinFallbackHref).host}/game
        </a>
      )}
      {overlay}
    </>
  )
}
