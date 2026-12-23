import { atelierPhotos } from "./atelier-photos"
import { AtelierAdvance } from "./AtelierAdvance"
import {
  packageMediaLayers,
  packageMediaSlots,
} from "@razzia/extensions/presentation/package-runtime/media-slots"
import {
  memo,
  type ComponentProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
/* oxlint-disable eslint/no-nested-ternary -- A finite scene union is projected into public phase/result fields, never arbitrary server extras. */
import {
  AtelierBrush,
  PlatformOpeningHold,
  ThemeSandboxHost,
  displayLobbyDialNumbers,
  createPackageQuestionAdmission,
  createPackageSceneContinuity,
  packageQuestionContentSupported,
  packageRuntimePhase,
  packageCardsEntrance,
  packageTicketUsable,
  packageUsesSandboxForPhase,
  projectPackageClock,
  projectPackageScene,
  projectPackagePresentation,
  packageSceneImageUrls,
  projectPackageLobbyAccess,
  selectPackageFrame,
  useShowTheme,
  type ShowScene,
} from "@razzia/extensions/presentation"
import type {
  RuntimeSnapshot,
  CardStageAnimations,
  QuestionDecoration,
} from "@razzia/extensions/core"
import { themeSlotForScene } from "@razzia/extensions/presentation/show-themes/scene"
import type { BackgroundFill } from "@razzia/extensions/core/background-fill"
import { usePackageBackgroundFill } from "@razzia/extensions/presentation/package-runtime/use-package-background-fill"
import { drawsOwnRegister } from "@razzia/extensions/core/staff-scene-motion"
import { requestAuthHeaders } from "@razzia/web/lib/request-auth"
import type { PublicLobbyDirectory } from "./lobby-directory"

// Freeze only the read-only display presentation during an incomplete
// handoff. A new URL, role, room or theme always starts fresh admission.
const StageDocument = memo(
  function StageDocument(
    props: ComponentProps<typeof ThemeSandboxHost> & { holdDisplay: boolean },
  ) {
    return <ThemeSandboxHost {...props} />
  },
  (previous, next) =>
    next.holdDisplay &&
    previous.url === next.url &&
    previous.snapshot.roomId === next.snapshot.roomId &&
    previous.snapshot.role === next.snapshot.role &&
    !previous.snapshot.canResolveStoryTie &&
    !previous.snapshot.canAnswer,
)

interface CapabilityIdentity {
  key: string
  lifetime: string
}

type CapabilityState = CapabilityIdentity &
  (
    | { status: "pending" | "unavailable" }
    | { status: "ready"; url: string; issuedAt: number }
  )

/** Public fields are copied explicitly; never post raw status/envelope/extras. */
export function PackageStage({
  scene: incomingScene,
  hostPortraits,
  readingVisuals,
  roomId,
  questionId: incomingQuestionId,
  epoch: incomingEpoch,
  sequence: incomingSequence,
  role,
  paused,
  canAnswer: incomingCanAnswer,
  voteLocked,
  remainingMs: incomingRemainingMs,
  deadline: incomingDeadline,
  serverTime,
  serverClockOffset = 0,
  onSubmit,
  onResolveStoryTie,
  onFallback,
  onRuntimeStateChange,
  advancePending = false,
  backgroundPresentation: incomingBackgroundPresentation,
  backgroundUrl: incomingBackgroundUrl,
  backgroundFill: incomingBackgroundFill,
  trustedOverlay,
  outroFilm,
  trustedMedia,
  stageAnimations,
  questionDecoration,
  answerEntranceKey,
  answerEntranceElapsedMs,
  lobbyData,
  connectedCount,
  joiningLocked,
  invitation,
  phaseElapsedMs: incomingPhaseElapsedMs,
  revealStage: incomingRevealStage,
  children: nativeStage,
}: {
  scene: ShowScene
  hostPortraits?: unknown
  readingVisuals?: unknown
  roomId: string
  questionId: string
  epoch: number
  sequence: number
  role: RuntimeSnapshot["role"]
  paused: boolean
  canAnswer: boolean
  voteLocked: boolean
  remainingMs: number
  deadline: number | null
  serverTime: number
  serverClockOffset?: number
  onSubmit: (keys: number[]) => void
  onResolveStoryTie?: (candidateIndex: number) => void
  children: ReactNode
  onFallback: () => void
  advancePending?: boolean
  onRuntimeStateChange?: (state: "loading" | "active" | "fallback") => void
  backgroundPresentation?: NonNullable<
    RuntimeSnapshot["presentation"]
  >["background"]
  backgroundUrl?: string
  backgroundFill?: BackgroundFill
  trustedOverlay?: ReactNode
  outroFilm?: boolean
  trustedMedia?: ReactNode
  stageAnimations?: CardStageAnimations
  questionDecoration?: QuestionDecoration
  answerEntranceKey?: string
  answerEntranceElapsedMs?: number
  invitation?: string
  lobbyData?: PublicLobbyDirectory
  connectedCount?: number
  joiningLocked?: boolean
  phaseElapsedMs?: number
  revealStage?: "pending" | "audience" | "correct"
}) {
  const theme = useShowTheme(role)
  const { t, i18n } = useTranslation()
  const pin = theme.definition.runtime
  const sourceDigest = pin?.sourceDigest
  const [continuity] = useState(() => createPackageSceneContinuity())
  const frameScope = JSON.stringify([
    roomId,
    role,
    theme.definition.id,
    sourceDigest,
    pin?.buildDigest,
  ])
  const directQuestions =
    theme.definition.id === "yhs-atelier" ||
    theme.definition.id === "office-plot-twist-atelier"
  const atelier = directQuestions && role !== "player"
  // Every package screen keeps its document for the whole room. A document per
  // question left the display empty for seconds while the clock was running.
  const packagedDisplay = Boolean(pin) && role !== "player"
  const preparing = directQuestions && incomingScene.kind === "prepared"
  const children = preparing ? <AtelierBrush /> : nativeStage
  const { presentation, holding } = continuity.select(
    frameScope,
    {
      scene: incomingScene,
      questionId: incomingQuestionId,
      epoch: incomingEpoch,
      sequence: incomingSequence,
      remainingMs: incomingRemainingMs,
      deadline: incomingDeadline,
      backgroundUrl: incomingBackgroundUrl,
      backgroundFill: incomingBackgroundFill,
      backgroundPresentation: incomingBackgroundPresentation,
      phaseElapsedMs: incomingPhaseElapsedMs,
      revealStage: incomingRevealStage,
    },
    { holdPrepared: Boolean(pin), holdQuestionWait: packagedDisplay },
  )
  const {
    scene,
    questionId,
    epoch,
    sequence,
    remainingMs,
    deadline,
    backgroundUrl,
    backgroundFill,
    backgroundPresentation,
    phaseElapsedMs,
    revealStage,
  } = presentation
  const canAnswer = incomingCanAnswer && !holding
  const phase = packageRuntimePhase(scene, voteLocked)
  const sandboxSupported = Boolean(
    pin &&
    packageUsesSandboxForPhase(theme.definition.sandbox?.slots, phase) &&
    theme.definition.sandbox?.roles.includes(role),
  )
  const { observeViewport, result: fillImage } = usePackageBackgroundFill(
    sandboxSupported ? backgroundFill : undefined,
    Boolean(pin),
  )
  const questionFamily =
    scene.kind === "question" ||
    scene.kind === "voting" ||
    scene.kind === "results" ||
    scene.kind === "player-result" ||
    (scene.kind === "wait" && phase === "voteLocked")
  const question = "question" in scene ? scene.question : null
  const questionIdentity = JSON.stringify([frameScope, questionId])
  const [selectedFrame, setSelectedFrame] = useState<ReturnType<
    typeof selectPackageFrame
  > | null>(null)
  const frame = selectPackageFrame(
    selectedFrame,
    frameScope,
    scene.kind === "prepared"
      ? { kind: "prepared", number: scene.questionNumber }
      : questionFamily
        ? {
            kind: "question",
            identity: questionIdentity,
            number: question?.number,
          }
        : { kind: "other" },
  )

  if (selectedFrame !== frame) {
    setSelectedFrame(frame)
  }

  // A new question still renews admission and checks ticket age. Keep the
  // read-only display document alive within the same authenticated scope so
  // loading new portraits cannot tear down the painted canvas.
  const lifetimeKey = JSON.stringify([frame.scope, frame.generation])
  // Keep healthy frames across scenes. A failed iframe has been
  // removed by ThemeSandboxHost and cannot recover on a snapshot alone.
  // Recreate it once at the next scene, never during votes or results.
  const boundary = questionFamily ? questionIdentity : scene.key
  const [recovery, setRecovery] = useState({
    failedAt: null as string | null,
    generation: 0,
  })

  if (recovery.failedAt !== null && recovery.failedAt !== boundary) {
    setRecovery({ failedAt: null, generation: recovery.generation + 1 })
  }

  const frameKey = JSON.stringify([frame.scope, recovery.generation])
  // Project newly arriving images into the prepared document in place.
  // Unmounting it while media loads spends the root-owned reading interval
  // on another bootstrap and replaces the visible question. Cold admission
  // waits for initial assets. A missing portrait alone keeps Atelier active.
  const [mountedFrameKey, setMountedFrameKey] = useState<string | null>(null)
  const [documentMounted, setDocumentMounted] = useState(false)
  // The first document needs 1-3 seconds. The opening ends before that, so its
  // last picture stays instead of an empty stage.
  const [stageSeen, setStageSeen] = useState(false)
  const openingHold = packagedDisplay &&
    !atelier &&
    incomingScene.kind === "lobby" && (
      <PlatformOpeningHold
        done={stageSeen}
        reducedMotion={matchMedia("(prefers-reduced-motion: reduce)").matches}
      />
    )
  const observeRuntimeViewport = useCallback(
    (element: HTMLDivElement | null) => {
      observeViewport(element)
      setMountedFrameKey(element ? frameKey : null)
    },
    [observeViewport, frameKey],
  )
  // Keep the already loaded document and ticket through preparation and reading.
  const capabilityLifetime =
    frame.scene.kind === "other" ? scene.key : lifetimeKey
  const capabilityKey = `${roomId}/${sourceDigest}/${theme.definition.id}@${theme.definition.version}/${theme.definition.runtime?.buildDigest ?? ""}`
  const [capabilityState, setCapability] = useState<CapabilityState>(() => ({
    key: capabilityKey,
    lifetime: capabilityLifetime,
    status: "pending",
  }))
  let capability = capabilityState

  if (
    capability.key !== capabilityKey ||
    capability.lifetime !== capabilityLifetime
  ) {
    const nextIdentity = {
      key: capabilityKey,
      lifetime: capabilityLifetime,
    }
    const reusable =
      capability.key === capabilityKey &&
      capability.status === "ready" &&
      packageTicketUsable(
        documentMounted && mountedFrameKey === frameKey,
        serverTime - serverClockOffset - capability.issuedAt,
      )
    capability = reusable
      ? { ...capability, ...nextIdentity }
      : { ...nextIdentity, status: "pending" }
    // Admission also sees the new identity during React's discarded render.
    setCapability(capability)
  }

  const [images, setImages] = useState<Record<string, string>>({})
  const [assetState, setAssetState] = useState<{
    key: string
    unavailable: boolean
  } | null>(null)
  const questionImage =
    question?.questionImage ??
    ((scene.kind === "question" || scene.kind === "voting") &&
    scene.media?.type.toLowerCase() === "image"
      ? scene.media.url
      : undefined)
  const options = question?.options ?? []
  // The reading scene deliberately has no answer strings. Its public
  // portraits are already admitted and can load before the entrance.
  const warming = atelier && scene.kind === "question"
  const presenting = atelier && scene.kind === "voting"
  const earlyPhotos =
    warming && Array.isArray(readingVisuals)
      ? readingVisuals
          .filter(
            (v: unknown): v is { url: string; answerIndex: number } =>
              v !== null &&
              typeof v === "object" &&
              "url" in v &&
              typeof v.url === "string" &&
              "answerIndex" in v &&
              typeof v.answerIndex === "number" &&
              (!("display" in v) || v.display !== "text"),
          )
          .slice(0, 4)
          .sort((a, b) => a.answerIndex - b.answerIndex)
          .map((v) => v.url)
      : []
  const portraits = useRef<ReturnType<typeof atelierPhotos> | null>(null)
  const portraitList =
    atelier && Array.isArray(hostPortraits)
      ? hostPortraits
          .filter((v): v is string => typeof v === "string")
          .slice(0, 60)
          .join("|")
      : ""
  useEffect(() => {
    if (!atelier) {
      return
    }

    const pool = atelierPhotos()
    portraits.current = pool

    return () => {
      pool.close()
      portraits.current = null
    }
  }, [frameScope, atelier])
  useEffect(() => {
    if (portraitList) {
      void portraits.current?.warm(portraitList.split("|"))
    }
  }, [frameScope, portraitList])
  // Publish the entire set together. Unrelated overlays must not delay
  // the card entrance, and a broken connection must not freeze the clock.
  const requiredKey = presenting
    ? options
        .map((o) => o.image)
        .filter(
          (url) =>
            url &&
            /^\/media\/[a-zA-Z0-9_.-]+\.(webp|png|jpg|jpeg)$/iu.test(url),
        )
        .join("|")
    : ""
  const [expiredSet, setExpiredSet] = useState("")
  const groupKey = JSON.stringify([questionIdentity, requiredKey])
  const groupMissing =
    Boolean(requiredKey) && requiredKey.split("|").some((url) => !images[url])
  useEffect(() => {
    const pool = portraits.current

    if (!requiredKey || !pool || !groupMissing) {
      return
    }

    let active = true
    const timer = setTimeout(() => setExpiredSet(groupKey), 1000)
    void Promise.all(
      requiredKey
        .split("|")
        .map(async (url) => [url, await pool.get(url)] as const),
    ).then((items) => {
      if (!active) {
        return
      }

      setImages((old) => ({ ...old, ...Object.fromEntries(items) }))
    })

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [requiredKey, groupKey, groupMissing])
  const groupHeld = groupMissing && expiredSet !== groupKey
  const [enteredFor, setEnteredFor] = useState("")
  const entranceMs =
    theme.definition.id === "office-plot-twist-atelier" &&
    presenting &&
    enteredFor !== questionIdentity
      ? packageCardsEntrance(groupMissing, answerEntranceElapsedMs)
      : 0
  const entering = entranceMs > 0
  useEffect(() => {
    if (!presenting || groupHeld || !entering) {
      return
    }

    // The clock below changes every second and must not restart this wait.
    const timer = setTimeout(
      () => setEnteredFor(questionIdentity),
      packageCardsEntrance(groupMissing),
    )

    return () => clearTimeout(timer)
  }, [presenting, groupHeld, entering, groupMissing, questionIdentity])
  const imageKey = [
    ...new Set(
      [
        ...earlyPhotos,
        ...options.map((a) => a.image ?? ""),
        ...(scene.kind === "scene" && scene.scene.kind === "interimResults"
          ? (scene.activeSceneData?.interimResults?.options ?? []).map(
              (option) => option.imageUrl ?? "",
            )
          : []),
        ...packageSceneImageUrls(scene),
        ...[
          theme.slots[themeSlotForScene(scene)].logoAssetId,
          theme.slots[themeSlotForScene(scene)].mediaAssetId,
          theme.slots[themeSlotForScene(scene)].overlayAssetId,
        ].map(
          (id) =>
            theme.definition.assets.find(
              (asset) => asset.id === id && asset.kind === "image",
            )?.url ?? "",
        ),
        ...(theme.editableElements ?? []).map(
          (element) =>
            element.placement?.imageUrl ??
            theme.definition.assets.find(
              (asset) => asset.id === element.placement?.assetId,
            )?.url ??
            "",
        ),
        ...Object.values(theme.elements ?? {}).map(
          (element) => element.imageUrl ?? "",
        ),
        questionImage ?? "",
        backgroundFill ? "" : (backgroundUrl ?? ""),
      ].filter(Boolean),
    ),
  ].join("|")
  const imageUrls = useMemo(
    () => [...new Set(imageKey.split("|").filter(Boolean))],
    [imageKey],
  )
  const assetKey = JSON.stringify([frameScope, imageKey])
  useEffect(() => {
    if (!sourceDigest || capability.status !== "pending") {
      return
    }

    const controller = new AbortController()
    void requestAuthHeaders()
      .then(async (headers) => {
        controller.signal.throwIfAborted()
        const request = () =>
          fetch(
            `/api/packages/runtime/${sourceDigest}/${theme.definition.id}?roomId=${encodeURIComponent(roomId)}`,
            {
              headers,
              signal: controller.signal,
              redirect: "error",
              cache: "no-store",
            },
          )

        // Retry one dropped read or temporary gateway failure. Never retry
        // denied access, mutations, or a request for a departed scene.
        let response = await request().catch((error: unknown) => {
          if (
            !atelier ||
            controller.signal.aborted ||
            !(error instanceof TypeError)
          ) {
            throw error
          }

          return null
        })

        if (
          atelier &&
          (!response || [502, 503, 504].includes(response.status))
        ) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 350)
          })
          controller.signal.throwIfAborted()
          response = await request()
        }

        if (!response?.ok) {
          throw new Error("Runtime unavailable")
        }

        return response.json() as Promise<{ url: string }>
      })
      .then((result) => {
        if (!controller.signal.aborted) {
          // Ticket age uses the local clock at both ends. Server-clock calibration
          // changes snapshots, but must not age or rejuvenate a launch capability.
          const issuedAt = Date.now()
          setCapability((current) =>
            current === capability
              ? { ...capability, status: "ready", url: result.url, issuedAt }
              : current,
          )
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCapability((current) =>
            current === capability
              ? { ...capability, status: "unavailable" }
              : current,
          )
        }
      })

    return () => controller.abort()
  }, [sourceDigest, theme.definition.id, roomId, capability, atelier])
  useEffect(() => {
    if (!sourceDigest) {
      return
    }

    let alive = true
    const controller = new AbortController()
    void Promise.all(
      imageUrls.map(async (image) => {
        // Only already admitted same-origin platform media is converted to data.
        if (!/^\/(media|tadazz-show)\//u.test(image)) {
          return null
        }

        if (
          portraits.current &&
          /^\/media\/[a-zA-Z0-9_.-]+\.(webp|png|jpg|jpeg)$/iu.test(image)
        ) {
          const data = await portraits.current.get(image)

          return [image, data] as [string, string]
        }

        const response = await fetch(image, {
          signal: controller.signal,
          cache: "force-cache",
        })

        if (!response.ok) {
          return null
        }

        const blob = await response.blob()

        if (
          blob.size > 5_000_000 ||
          !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
            blob.type,
          )
        ) {
          return null
        }

        const item = await new Promise<[string, string]>((resolve) => {
          const reader = new FileReader()
          reader.onload = () =>
            resolve([
              image,
              typeof reader.result === "string" ? reader.result : "",
            ])
          reader.onerror = () => resolve([image, ""])
          reader.readAsDataURL(blob)
        })

        const [, imageData] = item

        if (atelier && imageData) {
          const photo = new Image()
          photo.src = imageData
          await photo.decode()
        }

        return item
      }),
    )
      .then((items) => {
        if (alive) {
          setAssetState({
            key: assetKey,
            unavailable: items.some((item) => !item?.[1]),
          })
          setImages(
            Object.fromEntries(
              items.filter((v): v is [string, string] => Boolean(v)),
            ),
          )
        }
      })
      .catch(() => {
        if (alive) {
          setAssetState({ key: assetKey, unavailable: true })
        }
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [sourceDigest, imageUrls, assetKey, atelier])
  // Keep the previous picture until the pictures of the next screen are ready,
  // but never let one slow picture stop the show.
  const [expiredAssets, setExpiredAssets] = useState("")
  const [questionAdmission] = useState(() => createPackageQuestionAdmission())
  const capabilityPending = capability.status === "pending"
  const capabilityUnavailable = capability.status === "unavailable"
  const url = capability.status === "ready" ? capability.url : ""
  const assetsPending =
    (imageUrls.length > 0 && assetState?.key !== assetKey) ||
    fillImage.status === "pending"
  useEffect(() => {
    if (!packagedDisplay || atelier || !assetsPending) {
      return
    }

    const timer = setTimeout(() => setExpiredAssets(assetKey), 1500)

    return () => clearTimeout(timer)
  }, [packagedDisplay, atelier, assetsPending, assetKey])
  const assetsUnavailable =
    (!(atelier && questionFamily) &&
      assetState?.key === assetKey &&
      assetState.unavailable) ||
    fillImage.status === "unavailable"
  const pending =
    sandboxSupported &&
    !capabilityUnavailable &&
    !assetsUnavailable &&
    (capabilityPending || (assetsPending && mountedFrameKey !== frameKey))
  const available = Boolean(
    sandboxSupported &&
    !pending &&
    !capabilityUnavailable &&
    !assetsUnavailable &&
    url,
  )
  const content =
    "questionType" in scene
      ? {
          questionType: scene.questionType,
          mediaType: scene.questionMediaType,
        }
      : undefined
  const [runtimeFailure, setRuntimeFailure] = useState<string | null>(null)

  if (
    runtimeFailure !== null &&
    (!questionFamily || runtimeFailure !== questionIdentity)
  ) {
    setRuntimeFailure(null)
  }

  const retainingRuntimeFallback =
    questionFamily && runtimeFailure === questionIdentity
  const runtimeFallbackPending = useRef(false)
  const usingSandbox = questionFamily
    ? questionAdmission.select({
        identity: questionIdentity,
        supported: questionId
          ? packageQuestionContentSupported(content)
          : undefined,
        available,
        pending,
      })
    : available
  const awaitingSandbox =
    pending &&
    !usingSandbox &&
    (!questionFamily || packageQuestionContentSupported(content) === true)
  const runtimeStateCallback = useRef(onRuntimeStateChange)
  useLayoutEffect(() => {
    runtimeStateCallback.current = onRuntimeStateChange
  }, [onRuntimeStateChange])
  useLayoutEffect(() => {
    runtimeStateCallback.current?.(
      retainingRuntimeFallback
        ? "fallback"
        : usingSandbox
          ? "active"
          : awaitingSandbox || pending
            ? "loading"
            : "fallback",
    )
  }, [
    usingSandbox,
    awaitingSandbox,
    pending,
    retainingRuntimeFallback,
    frameKey,
  ])
  const wasSandbox = useRef(false)
  const wasAwaitingSandbox = useRef(false)
  const fallbackCallback = useRef(onFallback)
  useLayoutEffect(() => {
    fallbackCallback.current = onFallback
  }, [onFallback])
  useEffect(() => {
    if (
      !usingSandbox &&
      !awaitingSandbox &&
      (wasSandbox.current ||
        wasAwaitingSandbox.current ||
        runtimeFallbackPending.current)
    ) {
      runtimeFallbackPending.current = false
      fallbackCallback.current()
    }

    wasSandbox.current = usingSandbox
    wasAwaitingSandbox.current = awaitingSandbox
  }, [usingSandbox, awaitingSandbox])
  // An authored joining card can follow the opening film. Apply the same
  // public PIN policy as the lobby and pass only an aggregate attendance count.
  const joining =
    scene.kind === "scene" &&
    scene.scene.kind === "animation" &&
    scene.scene.preset === "phone-instructions" &&
    role !== "player" &&
    lobbyData?.joinMode !== undefined
  const snapshot = useMemo<RuntimeSnapshot>(
    () => ({
      roomId,
      questionId,
      epoch,
      sequence,
      role,
      ...projectPackageScene({
        scene,
        textWhileLoading:
          presenting && assetState?.key === assetKey && assetState.unavailable,
        voteLocked,
        serverTime,
        paused,
        images,
        backgroundUrl,
        backgroundFillImage:
          fillImage.status === "ready" ? fillImage.image : undefined,
        lobby:
          role === "player" && lobbyData
            ? {
                ...lobbyData,
                roster: undefined,
                representatives: undefined,
                recentPlayers: undefined,
              }
            : lobbyData,
        phaseElapsedMs,
        revealStage,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      }),
      ...(entering && phase === "voting" ? { phase: "answerCards" } : {}),
      ...(scene.kind === "lobby"
        ? {
            ...projectPackageLobbyAccess({
              inviteCode: scene.inviteCode,
              joinMode: lobbyData?.joinMode,
              showPin: lobbyData?.showPin,
              pinRequired: lobbyData?.pinRequired,
              showQr: lobbyData?.showQr,
              locked: joiningLocked,
              origin: window.location.origin,
            }),
            ...(connectedCount !== undefined &&
            drawsOwnRegister(theme.definition)
              ? { summary: { totalPlayers: connectedCount, totalQuestions: 0 } }
              : {}),
          }
        : {}),
      ...(joining
        ? {
            ...projectPackageLobbyAccess({
              inviteCode: invitation,
              joinMode: lobbyData.joinMode,
              showPin: lobbyData.showPin,
              pinRequired: lobbyData.pinRequired,
              showQr: lobbyData.showQr,
              locked: joiningLocked,
              origin: window.location.origin,
            }),
            joinPhoneNumber:
              lobbyData.joinMode === "web-only"
                ? undefined
                : displayLobbyDialNumbers(lobbyData),
            ...(lobbyData.roster
              ? {
                  summary: {
                    totalPlayers: lobbyData.roster.filter(
                      (row) => row.connected,
                    ).length,
                    totalQuestions: 0,
                  },
                }
              : {}),
          }
        : {}),
      presentation: projectPackagePresentation({
        theme,
        slot: themeSlotForScene(scene),
        images,
        stageAnimations,
        questionDecoration,
        scene,
        background: backgroundPresentation,
        answerEntranceKey: answerEntranceKey ?? `${roomId}:${questionId}`,
        answerEntranceElapsedMs,
      }),
      mediaSlots: packageMediaSlots({ theme, scene, questionDecoration }),
      canResolveStoryTie:
        role === "manager" &&
        phase === "interlude" &&
        !paused &&
        scene.kind === "scene" &&
        Boolean(scene.activeSceneData?.fullShow?.tieCandidates?.length) &&
        (scene.activeSceneData?.fullShow?.tieResolvedIndex ?? null) === null &&
        Boolean(onResolveStoryTie),
      locale: i18n.language,
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      serverTime,
      ...projectPackageClock(
        { phase, deadline, remainingMs },
        directQuestions && scene.kind === "voting" ? scene.seconds : null,
      ),
      paused,
      canAnswer,
      labels: {
        submit: t("game:confirm"),
        waiting: t("extensions:packages.phases.lobby"),
        results: t("extensions:packages.phases.results"),
      },
    }),
    [
      roomId,
      questionId,
      epoch,
      sequence,
      role,
      scene,
      phase,
      entering,
      directQuestions,
      presenting,
      assetKey,
      assetState,
      voteLocked,
      backgroundUrl,
      backgroundPresentation,
      fillImage,
      lobbyData,
      connectedCount,
      joiningLocked,
      invitation,
      joining,
      phaseElapsedMs,
      revealStage,
      images,
      i18n.language,
      theme,
      stageAnimations,
      questionDecoration,
      answerEntranceKey,
      answerEntranceElapsedMs,
      deadline,
      serverTime,
      remainingMs,
      paused,
      canAnswer,
      onResolveStoryTie,
      t,
    ],
  )

  // Reconnecting during the server's preparation interval has no previous
  // frame to retain. Never mount the numbered native card or an empty title.
  if (preparing && scene.kind === "prepared") {
    return (
      <div
        ref={observeViewport}
        className="relative h-full w-full"
        data-atelier-preparing=""
        aria-busy="true"
      >
        <AtelierBrush />
      </div>
    )
  }

  // Explicit unsupported slots/roles always use the existing compiled stage.
  if (!usingSandbox && !retainingRuntimeFallback) {
    if (awaitingSandbox) {
      return (
        <div
          ref={observeViewport}
          className="relative h-full w-full"
          data-testid="package-runtime-loading"
          aria-busy="true"
        >
          {atelier && <AtelierBrush />}
          {openingHold}
        </div>
      )
    }

    if (assetsUnavailable && pin) {
      return (
        <div
          ref={observeViewport}
          className="h-full w-full"
          data-testid="package-runtime-fallback"
          data-runtime-error={
            fillImage.status === "unavailable"
              ? fillImage.reason
              : "ASSET_PROJECTION_UNAVAILABLE"
          }
        >
          {children}
        </div>
      )
    }

    return pin ? (
      <div ref={observeViewport} className="relative h-full w-full">
        {children}
      </div>
    ) : (
      children
    )
  }

  return (
    <div ref={observeRuntimeViewport} className="relative h-full w-full">
      <StageDocument
        key={frameKey}
        onDocument={setDocumentMounted}
        onReady={() => setStageSeen(true)}
        holdDisplay={
          packagedDisplay &&
          !retainingRuntimeFallback &&
          (holding ||
            groupHeld ||
            (atelier && advancePending && scene.kind === "results") ||
            (assetsPending &&
              (atelier || expiredAssets !== assetKey) &&
              !presenting &&
              (scene.kind !== "question" || Boolean(questionImage)))) &&
          mountedFrameKey === frameKey
        }
        officeCanvas={theme.definition.id === "office-plot-twist-atelier"}
        atelierScene={
          atelier
            ? questionFamily
              ? "atelier-questions"
              : scene.key
            : undefined
        }
        url={url}
        snapshot={snapshot}
        title={t("extensions:packages.theme")}
        onAnswer={(ids) => onSubmit(ids.map(Number))}
        onEstimation={(value) => onSubmit([value])}
        onResolveStoryTie={onResolveStoryTie}
        minimumSnapshotMetadataVersion={
          ["lobby", "opening", "closing"].includes(phase) ||
          Boolean(snapshot.fullShow?.tieCandidates?.length) ||
          snapshot.questionType === "estimation" ||
          snapshot.media?.type === "video" ||
          snapshot.media?.type === "lottie" ||
          snapshot.media?.type === "audio"
            ? 3
            : undefined
        }
        outroFilm={outroFilm}
        trustedMedia={trustedMedia}
        trustedMediaSlots={packageMediaLayers({
          theme,
          scene,
          questionDecoration,
          paused,
          elapsedMs:
            scene.kind === "voting" ? answerEntranceElapsedMs : phaseElapsedMs,
        })}
        onAudioCue={(cue) => {
          // The frame requests only presentation effects; music/timer/result cues
          // are driven by existing core events, never by an uploaded renderer.
          if (
            role !== "player" ||
            !canAnswer ||
            paused ||
            cue !== "answerSelected"
          ) {
            return
          }

          window.dispatchEvent(
            new CustomEvent("tadazz:sfx", {
              detail: {
                name: "answer-selected",
                identity: `${roomId}:${questionId}:${epoch}:package-selection`,
              },
            }),
          )
        }}
        onFallback={() => {
          setStageSeen(true)
          setRecovery((previous) => ({ ...previous, failedAt: boundary }))

          runtimeStateCallback.current?.("fallback")

          if (questionFamily) {
            if (questionAdmission.reject(questionIdentity)) {
              // Notify the host after its replacement native stage mounts.
              runtimeFallbackPending.current = true
              // Keep the failed host and its native fallback mounted for this
              // question, preserving the error and the replacement stage ref.
              setRuntimeFailure(questionIdentity)
            }

            return
          }

          onFallback()
        }}
        fallback={children}
        overlay={trustedOverlay}
      />
      {openingHold}
      {atelier && (
        <AtelierAdvance
          active={advancePending || (holding && !voteLocked)}
          reducedMotion={snapshot.reducedMotion}
        />
      )}
    </div>
  )
}
