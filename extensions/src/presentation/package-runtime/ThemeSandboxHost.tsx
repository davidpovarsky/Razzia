import { OfficeCanvas } from "./OfficeCanvas"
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

import { blend, dissolveMs } from "../atelier-finale"
import { AtelierBrush } from "./AtelierBrush"
import { themeControlLabels } from "./sdk-labels"
import { useOptionalShowTheme } from "../show-themes/context"
import { BackgroundTreatmentLayers } from "../background/BackgroundTreatmentLayers"
import { ScoredWinnerStage } from "../tadazz-show/WinnerCelebration"
import { scoredWinnerFromSnapshot } from "../tadazz-show/scored-winner"
import {
  preloadStaffFilmStarts,
  StaffPartyMotionLayer,
  staffMotionFor,
} from "./staff-party-motion"
import { usesStaffPartyMotion } from "../../core/staff-scene-motion"
import {
  offersStaffPhotoInvitation,
  staffStageSnapshot,
} from "../../core/staff-placeholders"

type ThemeSandboxHostProps = Omit<
  Parameters<typeof ThemeSandboxFrame>[0],
  "motionPlate"
>
type PackageWinner = NonNullable<ReturnType<typeof scoredWinnerFromSnapshot>>

function PackageWinnerStage({
  snapshot,
  winner,
  overlay,
  onReady,
  staffMotion,
}: Pick<ThemeSandboxHostProps, "snapshot" | "overlay" | "onReady"> & {
  winner: PackageWinner
  staffMotion: boolean
}) {
  const theme = useOptionalShowTheme()
  const ready = useRef(onReady)
  ready.current = onReady
  useEffect(() => {
    ready.current?.()
  }, [])
  const backdrop = snapshot.presentation?.background
  const [staffPosterUnavailable, setStaffPosterUnavailable] = useState(false)
  const suppliedStaffArt = staffMotion && !staffPosterUnavailable

  return (
    <>
      <ScoredWinnerStage
        names={winner.names}
        score={themeControlLabels(snapshot.locale).points(winner.score)}
        title={snapshot.cardTitle}
        subtitle={snapshot.scene?.subtitle}
        paused={snapshot.paused}
        reducedMotion={snapshot.reducedMotion}
        elapsedMs={snapshot.phaseElapsedMs}
        themeId={theme?.definition.id}
        suppliedArt={suppliedStaffArt ? "staff-party" : undefined}
        backdrop={
          suppliedStaffArt ? (
            <StaffPartyMotionLayer
              clip="winner"
              snapshot={snapshot}
              onPosterUnavailable={() => setStaffPosterUnavailable(true)}
            />
          ) : (
            <div style={{ position: "absolute", inset: 0, zIndex: -2 }}>
              <BackgroundTreatmentLayers
                url={snapshot.backgroundImage}
                fit={backdrop?.fit}
                position={backdrop?.position}
                treatment={backdrop?.treatment}
                overlayOpacity={backdrop?.overlayOpacity}
                reducedMotion={snapshot.reducedMotion}
              />
            </div>
          )
        }
      />
      {overlay}
    </>
  )
}

/** Scored finales are platform-owned so existing sandbox themes inherit one
 * winner reveal even if their published runtime ships older winner artwork. */
export function ThemeSandboxHost(input: ThemeSandboxHostProps) {
  const definition = useOptionalShowTheme()?.definition
  const staffParty = definition?.id === "staff-party-original"
  const snapshot = useMemo(
    () =>
      staffParty
        ? staffStageSnapshot(input.snapshot, {
            invitePhoto:
              input.creatorPreview === true &&
              offersStaffPhotoInvitation(definition?.version),
          })
        : input.snapshot,
    [staffParty, definition?.version, input.creatorPreview, input.snapshot],
  )
  const props = { ...input, snapshot }
  const { overlay, onReady } = props
  const staffMotion = usesStaffPartyMotion(definition)
  const staffClosing =
    staffMotion &&
    snapshot.phase === "closing" &&
    snapshot.cardKind === "closing"
  const priorStaffClosing = useRef<RuntimeSnapshot | null>(null)

  useLayoutEffect(() => {
    if (staffClosing) {
      priorStaffClosing.current = snapshot
    } else if (!staffMotion || snapshot.phase !== "closing") {
      priorStaffClosing.current = null
    }
  }, [snapshot, staffMotion, staffClosing])

  // The authored Staff closing follows its separate scored finale. Retain
  // that closing during terminal status updates without restarting the goblet.
  const retained = priorStaffClosing.current
  const terminalStaffClosing =
    staffMotion &&
    snapshot.phase === "closing" &&
    snapshot.cardKind === "finale" &&
    retained?.roomId === snapshot.roomId
      ? retained
      : null
  const winner =
    !props.outroFilm &&
    !staffClosing &&
    !terminalStaffClosing &&
    scoredWinnerFromSnapshot(snapshot)

  // Staff Party keeps its document behind the winner. A new document left the
  // stage empty for 1-2 seconds before the closing film.
  const stageBehindWinner = useRef<RuntimeSnapshot | null>(null)
  useLayoutEffect(() => {
    if (staffMotion && !props.outroFilm && !winner) {
      stageBehindWinner.current = snapshot
    }
  }, [snapshot, staffMotion, props.outroFilm, winner])
  const behind = stageBehindWinner.current
  const heldStage =
    winner &&
    staffMotion &&
    behind?.roomId === snapshot.roomId &&
    behind.role === snapshot.role
      ? behind
      : null

  if (winner && heldStage) {
    return (
      <StaffMotionFrame
        {...props}
        snapshot={heldStage}
        cover={
          <PackageWinnerStage
            key={`${snapshot.roomId}:${snapshot.epoch}`}
            snapshot={snapshot}
            winner={winner}
            overlay={overlay}
            onReady={onReady}
            staffMotion={staffMotion}
          />
        }
      />
    )
  }

  if (winner) {
    return (
      <PackageWinnerStage
        key={`${snapshot.roomId}:${snapshot.epoch}`}
        snapshot={snapshot}
        winner={winner}
        overlay={overlay}
        onReady={onReady}
        staffMotion={staffMotion}
      />
    )
  }

  if (staffMotion && !props.outroFilm) {
    const closingSnapshot =
      terminalStaffClosing ?? (staffClosing ? snapshot : null)
    return (
      <StaffMotionFrame
        {...props}
        snapshot={
          closingSnapshot
            ? {
                ...closingSnapshot,
                epoch: snapshot.epoch,
                sequence: snapshot.sequence,
                paused: snapshot.paused,
                reducedMotion: snapshot.reducedMotion,
                finalLeaderboard: false,
              }
            : snapshot
        }
      />
    )
  }

  return <ThemeSandboxFrame {...props} />
}

function StaffMotionFrame({
  cover,
  ...props
}: ThemeSandboxHostProps & { cover?: ReactNode }) {
  const { snapshot, onFallback } = props
  const covered = Boolean(cover)
  const [concealed, setConcealed] = useState(covered)

  if (covered && !concealed) {
    setConcealed(true)
  }

  useEffect(() => {
    if (covered || !concealed) {
      return
    }

    const id = setTimeout(() => setConcealed(false), 160)

    return () => clearTimeout(id)
  }, [covered, concealed])
  // A failure behind the winner must not replace the winner. Report it after.
  const missed = useRef(false)
  useEffect(() => {
    if (!covered && missed.current) {
      missed.current = false
      onFallback?.()
    }
  }, [covered, onFallback])
  const container = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const [missingPoster, setMissingPoster] = useState<string | null>(null)
  const [landed, setLanded] = useState<string | null>(null)
  const candidate = covered ? undefined : staffMotionFor(snapshot)
  const motionKey = `${snapshot.questionId}:${candidate}`
  // A scene that is shown again plays its film again, and its words wait again.
  if (landed !== null && landed !== motionKey) {
    setLanded(null)
  }
  const clip = wide && missingPoster !== motionKey ? candidate : undefined

  useLayoutEffect(() => {
    const element = container.current
    if (!element) {
      return
    }

    const measure = () =>
      setWide(element.clientWidth / element.clientHeight >= 1.34)
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(element)

    return () => resize.disconnect()
  }, [])

  // The winner stood on an empty wall until its first picture had loaded.
  const films = wide && snapshot.role !== "player"
  useEffect(() => {
    if (films) {
      preloadStaffFilmStarts()
    }
  }, [films])

  const presentation: RuntimeSnapshot = clip
    ? {
        ...snapshot,
        mediaSlots: [
          ...(snapshot.mediaSlots ?? []),
          { key: `staff-motion:${clip}`, type: "video", fit: "cover" },
          ...(landed === motionKey
            ? [
                {
                  key: "staff-motion:landed",
                  type: "video" as const,
                  fit: "cover" as const,
                },
              ]
            : []),
        ],
      }
    : snapshot

  return (
    <div
      ref={container}
      className="tdz-staff-motion-host"
      data-stage-concealed={concealed ? "" : undefined}
    >
      <ThemeSandboxFrame
        {...props}
        {...(covered
          ? {
              overlay: undefined,
              allowPosterCapture: false,
              onAudioCue: undefined,
              onFallback: () => {
                missed.current = true
              },
            }
          : {})}
        snapshot={presentation}
        motionPlate={
          clip ? (
            <div className="tdz-staff-motion-bed" data-own-dissolve="">
              <StaffPartyMotionLayer
                key={motionKey}
                clip={clip}
                snapshot={snapshot}
                onLanded={() => setLanded(motionKey)}
                onPosterUnavailable={() => setMissingPoster(motionKey)}
              />
            </div>
          ) : undefined
        }
      />
      {cover && <div className="tdz-staff-winner-cover">{cover}</div>}
    </div>
  )
}

function ThemeSandboxFrame({
  url,
  officeCanvas,
  atelierScene,
  snapshot,
  onAnswer,
  onEstimation,
  onSelectElement,
  onResolveStoryTie,
  allowPosterCapture = false,
  outroFilm,
  trustedMedia,
  trustedMediaSlots,
  minimumSnapshotMetadataVersion,
  onAudioCue,
  onReady,
  onDocument,
  onFallback,
  fallback,
  overlay,
  motionPlate,
  title,
}: {
  officeCanvas?: boolean
  atelierScene?: string
  url: string
  snapshot: RuntimeSnapshot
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
  outroFilm?: boolean
  trustedMedia?: ReactNode
  trustedMediaSlots?: Readonly<Record<string, ReactNode>>
  minimumSnapshotMetadataVersion?: RuntimeSnapshotMetadataVersion
  onAudioCue?: (id: string) => void
  /** Fires once after the frame's authenticated READY, not its load event. */
  onReady?: () => void
  /** Reports whether a theme document is on the page. Pass a stable function. */
  onDocument?: (mounted: boolean) => void
  fallback: ReactNode
  /** The public preview and the editor, never a live game. */
  creatorPreview?: boolean
  overlay?: ReactNode
  motionPlate?: ReactNode
  title: string
  onFallback?: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const lastFrame = useRef<HTMLCanvasElement>(null)
  const revealed = useRef(false)
  useLayoutEffect(() => {
    if (outroFilm) {
      return
    }

    revealed.current = false
    const canvas = lastFrame.current

    if (!canvas) {
      return
    }

    if (
      snapshot.phase === "closing" &&
      canvas.width > 0 &&
      !snapshot.reducedMotion
    ) {
      canvas.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 720,
        easing: "ease-in-out",
      })
    } else {
      canvas.width = 0
    }

    canvas.style.opacity = "0"
  }, [outroFilm, snapshot.phase, snapshot.reducedMotion])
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
  useLayoutEffect(() => {
    onDocument?.(!failed)

    return () => onDocument?.(false)
  }, [failed, onDocument])
  const connection = useRef<{
    channel: string
    sequence: number
    ready: boolean
    documentLoadedAt?: number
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
      lastHealth: Date.now(),
      notified: false,
    }
    connection.current = connectionState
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
    // READY and the three protocol versions arrive in consecutive tasks.
    // Project the latest snapshot once per burst, with the best supported version.
    let projection: ReturnType<typeof setTimeout> | undefined = undefined
    const scheduleProjection = () => {
      projection ??= setTimeout(() => {
        projection = undefined
        send()
        notifyReady()
      }, 0)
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
        connectionState.lastHealth = Date.now()
        scheduleProjection()
      } else if (data.type === "RENDER_HEALTH") {
        connectionState.lastHealth = Date.now()
      } else if (data.type === "RUNTIME_CAPABILITIES") {
        connectionState.snapshotMetadataVersion = Math.max(
          connectionState.snapshotMetadataVersion ?? 1,
          data.snapshotMetadataVersion,
        ) as RuntimeSnapshotMetadataVersion
        setMetadataVersion(connectionState.snapshotMetadataVersion)

        if (connectionState.ready) {
          scheduleProjection()
        }
      } else if (data.type === "JOIN_INTENT") {
        const { snapshot: activeSnapshot } = current.current
        const { userActivation } = navigator as {
          userActivation?: UserActivation
        }

        if (
          connectionState.snapshotMetadataVersion !== 3 ||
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
          connectionState.snapshotMetadataVersion === 3 &&
          packageEstimationAnswerAllowed(current.current.snapshot, data.value)
        ) {
          current.current.onEstimation?.(data.value)
        }
      } else if (data.type === "STORY_TIE_INTENT") {
        if (
          connectionState.snapshotMetadataVersion === 3 &&
          packageStoryTieAllowed(current.current.snapshot, data.candidateIndex)
        ) {
          current.current.onResolveStoryTie?.(data.candidateIndex)
        }
      } else if (data.type === "ELEMENT_SELECT") {
        if (
          connectionState.snapshotMetadataVersion === 3 &&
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
        if (connectionState.snapshotMetadataVersion !== 3) {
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
    let pendingFailure: ReturnType<typeof setTimeout> | undefined = undefined
    const watch = setInterval(() => {
      if (!connectionState.ready) {
        send(true)
      }

      // A pending browser request cannot answer the bootstrap. Start the
      // handshake deadline once the document loads; a load is not a READY.
      const timeout = connectionState.ready ? 5000 : 15000
      const since = connectionState.ready
        ? connectionState.lastHealth
        : connectionState.documentLoadedAt

      if (
        since !== undefined &&
        Date.now() - since > timeout &&
        pendingFailure === undefined
      ) {
        // WebKit may suspend both windows during a busy task. Let queued health
        // messages run before removing the frame. Never renew a stale deadline.
        pendingFailure = setTimeout(() => {
          pendingFailure = undefined
          const latest = connectionState.ready
            ? connectionState.lastHealth
            : connectionState.documentLoadedAt

          if (latest === since && Date.now() - latest > timeout) {
            fail("HANDSHAKE_OR_HEARTBEAT_TIMEOUT")
          }
        }, 0)
      }
    }, 1000)

    return () => {
      window.removeEventListener("message", listener)
      clearInterval(watch)
      clearTimeout(projection)
      clearTimeout(pendingFailure)
      clearTimeout(connectionState.negotiationTimer)
      captures.reset()
      connection.current = null
    }
  }, [url, send, fail, captures])
  // Deliver the new Atelier frame before the host paints the outgoing scene.
  useLayoutEffect(() => {
    // Keep the last painted story in the sandbox while the trusted
    // full-stage movie buffers and dissolves over it.
    if (outroFilm && !revealed.current) {
      return
    }

    if (atelierScene !== undefined && connection.current?.ready) {
      send()
    }
  }, [atelierScene, snapshot, send, outroFilm])
  useLayoutEffect(() => {
    if (atelierScene === undefined && connection.current?.ready) {
      send()
    }
  }, [atelierScene, snapshot, send])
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

  // Older themes may implement the interlude with no ThemeMedia node.
  // Keep the same keyed native video when a measured SDK slot arrives.
  const video = snapshot.media
  const visibleLayouts =
    ready &&
    metadataVersion === 3 &&
    trustedMedia &&
    snapshot.scene &&
    video?.type === "video" &&
    ["opening", "interlude", "closing"].includes(snapshot.phase) &&
    !Object.hasOwn(mediaLayouts, video.key)
      ? { ...mediaLayouts, [video.key]: { x: 0, y: 0, width: 1, height: 1 } }
      : mediaLayouts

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
      {motionPlate}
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
            state.documentLoadedAt ??= Date.now()
            send(true)
          }
        }}
        onError={() => fail("FRAME_LOAD_FAILED")}
        data-testid="package-runtime-frame"
        data-runtime-metadata={metadataVersion}
        aria-busy={!ready}
        style={{
          visibility: ready ? "visible" : "hidden",
          // Inside a dark page the browser paints a light, transparent frame
          // solid white, which hid the film behind it. The same scheme as the
          // frame's own document keeps it transparent.
          ...(motionPlate ? { colorScheme: "light" } : {}),
        }}
        className="h-full w-full border-0"
      />
      {atelierScene !== undefined && (
        <canvas
          ref={lastFrame}
          aria-hidden="true"
          width={0}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            pointerEvents: "none",
            opacity: 0,
            zIndex: 3,
          }}
        />
      )}
      {ready &&
        Object.entries(visibleLayouts).map(([key, rect]) => {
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
              data-atelier-film={outroFilm || undefined}
              onPlayingCapture={(event) => {
                const movie = event.target
                const layer = event.currentTarget

                if (!outroFilm || !(movie instanceof HTMLVideoElement)) {
                  return
                }

                function paint() {
                  if (
                    !layer.isConnected ||
                    !(movie instanceof HTMLVideoElement)
                  ) {
                    return
                  }

                  const progress = (movie.currentTime * 1000) / dissolveMs
                  layer.style.opacity = snapshot.reducedMotion
                    ? "1"
                    : String(blend(progress))

                  if (progress >= 1) {
                    if (!revealed.current) {
                      revealed.current = true
                      send()
                    }
                  } else if (
                    !movie.paused &&
                    !movie.ended &&
                    movie.readyState >= 3
                  ) {
                    requestAnimationFrame(paint)
                  }
                }
                paint()
              }}
              onErrorCapture={() => {
                if (outroFilm) {
                  revealed.current = true
                  send()
                }
              }}
              onEndedCapture={(event) => {
                const canvas = lastFrame.current
                const film = event.target

                if (
                  !outroFilm ||
                  !canvas ||
                  !(film instanceof HTMLVideoElement) ||
                  !film.videoWidth
                ) {
                  return
                }

                canvas.width = film.videoWidth
                canvas.height = film.videoHeight
                canvas.getContext("2d")?.drawImage(film, 0, 0)
                canvas.style.opacity = "1"
              }}
              onLoadStartCapture={(event) => {
                const filmElement = event.target

                if (
                  atelierScene &&
                  !outroFilm &&
                  filmElement instanceof HTMLVideoElement &&
                  filmElement.readyState < 2
                ) {
                  filmElement.style.opacity = "0"
                }
              }}
              onLoadedDataCapture={(event) => {
                const filmElement = event.target

                if (
                  atelierScene &&
                  !outroFilm &&
                  filmElement instanceof HTMLVideoElement
                ) {
                  filmElement.style.transition = snapshot.reducedMotion
                    ? "none"
                    : "opacity 200ms ease-out"
                  filmElement.style.opacity = "1"
                }
              }}
              style={{
                position: "absolute",
                opacity: outroFilm ? 0 : undefined,
                left: `${String(rect.x * 100)}%`,
                top: `${String(rect.y * 100)}%`,
                width: `${String(rect.width * 100)}%`,
                height: `${String(rect.height * 100)}%`,
                overflow: "hidden",
                zIndex: 2,
              }}
            >
              {media}
              {officeCanvas &&
                snapshot.media?.key === key &&
                snapshot.media.type === "video" &&
                snapshot.scene?.textOverlay !== false &&
                (snapshot.cardKind === "opening" ||
                  snapshot.cardKind === "media" ||
                  snapshot.phase === "opening") && (
                  <OfficeCanvas
                    title={snapshot.cardTitle ?? snapshot.title}
                    subtitle={snapshot.scene?.subtitle ?? ""}
                    reverse={snapshot.cardKind === "media"}
                    reducedMotion={snapshot.reducedMotion}
                  />
                )}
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
      {atelierScene !== undefined && (
        <AtelierBrush
          key={atelierScene}
          ready={ready}
          reducedMotion={snapshot.reducedMotion}
        />
      )}
      {overlay}
    </>
  )
}
