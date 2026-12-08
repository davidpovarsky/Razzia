import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type HTMLAttributes,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type OutputHTMLAttributes,
  type CSSProperties,
  type PropsWithChildren,
  type ReactNode,
} from "react"
import { QRCodeSVG } from "qrcode.react"
import { PlatformButton } from "../platform-controls"
import type { RuntimeSnapshot } from "../../core/packages/protocol"
import type { StageAnimationPreset } from "../../core/card-appearance"
import { themeControlLabels } from "./sdk-labels"
import {
  presentationLanguageDirection,
  presentationLanguageTag,
} from "../../core/presentation-language"
import { BackgroundTreatmentLayers } from "../background/BackgroundTreatmentLayers"
import { elementStyleCss } from "../show-themes/element-style"
import {
  useThemeSDK,
  useThemeSnapshot,
  useThemeRuntime,
  useAnswerSelection,
  type ThemeMediaRect,
  type ThemeElementAction,
} from "./sdk-context"
import {
  useSDKMotion,
  useThemeAnimation,
  type ThemeAnimationOptions,
} from "./sdk-motion"

export function themeTokenStyle(snapshot: RuntimeSnapshot): CSSProperties {
  const tokens = snapshot.presentation?.tokens

  if (!tokens) {
    return {}
  }

  return {
    "--show-theme-background": tokens.background,
    "--show-theme-foreground": tokens.foreground,
    "--show-theme-accent": tokens.accent,
    "--show-theme-font":
      tokens.fontId === "rubik"
        ? '"Rubik Variable", sans-serif'
        : 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
    ...Object.fromEntries(
      Object.entries(tokens.palette).map(([key, value]) => [
        `--show-theme-${key}`,
        value,
      ]),
    ),
  } as CSSProperties
}

export function ThemeRuntimeBoundary({ children }: PropsWithChildren) {
  const runtime = useThemeRuntime()
  const { snapshot } = runtime
  const root = useRef<HTMLDivElement>(null)
  const hover = useRef({ id: "", at: 0 })
  const selected = useRef<{ id: string; element: HTMLElement } | null>(null)
  const measureObserver = useRef<ResizeObserver | null>(null)
  const measureTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  const measured = useRef({ key: "", at: 0 })
  const sendMeasurement = () => {
    measureTimer.current = undefined
    const { current } = selected

    if (!snapshot.presentation?.editing || !current) {
      return
    }

    const rect = current.element.isConnected
      ? normalizedMediaRect(
          current.element.getBoundingClientRect(),
          innerWidth,
          innerHeight,
        )
      : null
    const key = current.id + JSON.stringify(rect)

    if (key !== measured.current.key) {
      measured.current = { key, at: performance.now() }
      runtime.selectElement(current.id, rect, "measure")
    }
  }
  const scheduleMeasurement = () => {
    if (measureTimer.current !== undefined) {
      return
    }

    measureTimer.current = setTimeout(
      sendMeasurement,
      Math.max(0, 100 - (performance.now() - measured.current.at)),
    )
  }
  useLayoutEffect(() => {
    if (!snapshot.presentation?.editing) {
      return
    }

    const observer = new ResizeObserver(scheduleMeasurement)
    measureObserver.current = observer
    window.addEventListener("resize", scheduleMeasurement)

    return () => {
      observer.disconnect()
      measureObserver.current = null

      if (measureTimer.current !== undefined) {
        clearTimeout(measureTimer.current)
      }

      measureTimer.current = undefined
      window.removeEventListener("resize", scheduleMeasurement)
    }
  }, [snapshot.presentation?.editing, runtime.selectElement])
  useLayoutEffect(() => {
    if (snapshot.presentation?.editing && selected.current) {
      scheduleMeasurement()
    }
  })

  const styleNonce =
    typeof document === "undefined"
      ? undefined
      : document.querySelector<HTMLMetaElement>(
          'meta[name="tadazz-style-nonce"]',
        )?.content
  const scope = useId().replace(/[^a-zA-Z0-9_-]/gu, "")
  const css = useMemo(
    () =>
      elementStyleCss(
        scope,
        snapshot.presentation?.elements,
        snapshot.presentation?.editableElements,
      ),
    [
      scope,
      snapshot.presentation?.elements,
      snapshot.presentation?.editableElements,
    ],
  )
  useSDKMotion(root, snapshot)
  const select = (target: EventTarget, action: ThemeElementAction) => {
    if (!snapshot.presentation?.editing || !(target instanceof Element)) {
      return false
    }

    const element = target.closest<HTMLElement>("[data-studio-element]")

    if (!element || !root.current?.contains(element)) {
      return false
    }

    const id = element.dataset.studioElement

    if (!id) {
      return false
    }

    const rect = normalizedMediaRect(
      element.getBoundingClientRect(),
      innerWidth,
      innerHeight,
    )

    if (["select", "edit", "menu"].includes(action)) {
      selected.current = { id, element }
      measured.current = {
        key: id + JSON.stringify(rect),
        at: performance.now(),
      }
      measureObserver.current?.disconnect()
      measureObserver.current?.observe(element)
    }

    runtime.selectElement(id, rect, action)

    return true
  }

  return (
    <div
      ref={root}
      lang={presentationLanguageTag(snapshot.locale)}
      dir={presentationLanguageDirection(snapshot.locale)}
      data-studio-theme-scope={scope}
      onPointerDownCapture={(event) => {
        if (select(event.target, "select")) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onDoubleClickCapture={(event) => {
        if (select(event.target, "edit")) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onContextMenuCapture={(event) => {
        if (select(event.target, "menu")) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onPointerOverCapture={(event) => {
        const now = performance.now()

        if (now - hover.current.at < 200) {
          return
        }

        const id =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("[data-studio-element]")
                ?.dataset.studioElement
            : undefined

        if (id && id !== hover.current.id && select(event.target, "hover")) {
          hover.current = { id, at: now }
        }
      }}
      onPointerLeave={() => {
        if (snapshot.presentation?.editing && hover.current.id) {
          runtime.selectElement(hover.current.id, null, "leave")
        }

        hover.current.id = ""
      }}
      onClickCapture={(event) => {
        if (snapshot.presentation?.editing) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      data-tadazz-runtime-phase={snapshot.phase}
      data-tadazz-runtime-paused={snapshot.paused ? "true" : "false"}
      data-tadazz-runtime-reduced={snapshot.reducedMotion ? "true" : "false"}
      style={{ display: "contents", ...themeTokenStyle(snapshot) }}
    >
      <style nonce={styleNonce}>
        {`${css}\n` +
          `[data-studio-theme-scope="${
            scope
          }"][data-tadazz-runtime-paused="true"] *{animation-play-state:paused!important}\n` +
          `[data-studio-theme-scope="${
            scope
          }"][data-tadazz-runtime-reduced="true"] *{animation:none!important;transition:none!important}\n`}
      </style>
      {children}
    </div>
  )
}

export function ThemeStage({
  children,
  style,
  background = true,
  ...props
}: HTMLAttributes<HTMLDivElement> & { background?: boolean }) {
  const snapshot = useThemeSnapshot()
  const rtl = presentationLanguageDirection(snapshot.locale) === "rtl"

  return (
    <div
      {...props}
      lang={props.lang ?? presentationLanguageTag(snapshot.locale)}
      dir={props.dir ?? (rtl ? "rtl" : "ltr")}
      style={{ position: "relative", isolation: "isolate", ...style }}
      data-tadazz-stage=""
      data-scene-paused={snapshot.paused ? "true" : "false"}
      data-reduced-motion={snapshot.reducedMotion ? "true" : "false"}
      data-runtime-phase={snapshot.phase}
    >
      {background ? <ThemeBackground /> : null}
      {children}
    </div>
  )
}

/** Reuses the native backdrop, image fit, filter and contrast layers. */
export function ThemeBackground({
  style,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  const snapshot = useThemeSnapshot()
  const settings = snapshot.presentation?.background

  return (
    <div
      {...props}
      aria-hidden="true"
      data-studio-element="background"
      style={{
        position: "absolute",
        inset: 0,
        zIndex: -1,
        pointerEvents: snapshot.presentation?.editing ? "auto" : "none",
        ...style,
      }}
    >
      <BackgroundTreatmentLayers
        url={snapshot.backgroundImage}
        fit={settings?.fit}
        position={settings?.position}
        overlayOpacity={settings?.overlayOpacity}
        treatment={settings?.treatment}
        foreground={snapshot.presentation?.tokens?.foreground}
        reducedMotion={snapshot.reducedMotion}
      />
    </div>
  )
}

export function useThemeElement(elementId: string) {
  const runtime = useThemeSDK()
  const { presentation } = runtime.snapshot
  const declaration = presentation?.editableElements?.find(
    (element) => element.id === elementId,
  )
  const style = declaration ? presentation?.elements?.[elementId] : undefined
  const reference =
    style?.imageUrl ??
    declaration?.placement?.imageUrl ??
    declaration?.placement?.assetId
  let image = reference ? presentation?.images?.[reference] : undefined

  if (!image && reference) {
    try {
      image = runtime.asset(reference)
    } catch {
      /* Undeclared assets stay unavailable. */
    }
  }

  return {
    declaration,
    style,
    image,
    attributes: declaration
      ? {
          "data-theme-element": elementId,
          "data-studio-element": declaration.locked ? undefined : elementId,
          "data-theme-element-effect": style?.effect,
        }
      : {},
  }
}

export function ThemeElement({
  elementId,
  image = false,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { elementId: string; image?: boolean }) {
  const element = useThemeElement(elementId)

  return (
    <div {...props} {...element.attributes}>
      {image && element.image ? (
        <img
          src={element.image}
          alt=""
          draggable={false}
          data-theme-motion-target=""
          style={{ width: "100%", height: "100%", objectFit: "contain" }}
        />
      ) : (
        children
      )}
    </div>
  )
}

export function ThemeDecorations() {
  const snapshot = useThemeSnapshot()
  const phaseSlot =
    snapshot.phase === "voteLocked" ? "voteLock" : snapshot.phase
  const slot =
    snapshot.presentation?.slot ??
    (phaseSlot === "results" ? "resultsReveal" : phaseSlot)

  return (
    <>
      {snapshot.presentation?.editableElements?.map((element) => {
        const { placement } = element

        if (
          !placement ||
          !placement.slots.includes(slot) ||
          (placement.roles && !placement.roles.includes(snapshot.role))
        ) {
          return null
        }

        return (
          <ThemeElement
            key={element.id}
            elementId={element.id}
            image
            aria-hidden="true"
            style={{
              position: "absolute",
              left: `${placement.x}%`,
              top: `${placement.y}%`,
              width: `${placement.width}%`,
              height: `${placement.height}%`,
              pointerEvents: "none",
            }}
          />
        )
      })}
    </>
  )
}

function answerView(snapshot: RuntimeSnapshot, answerId: string) {
  const index = snapshot.answers.findIndex((answer) => answer.id === answerId)

  return { index, answer: index >= 0 ? snapshot.answers.at(index) : undefined }
}

function answerAttributes(snapshot: RuntimeSnapshot, answerId: string) {
  const { answer, index } = answerView(snapshot, answerId)
  const result =
    snapshot.phase === "results" || snapshot.phase === "personalResult"
  const correctness =
    result &&
    snapshot.revealStage !== "pending" &&
    snapshot.revealStage !== "audience"
      ? answer?.correct
      : undefined

  return {
    "data-studio-element": index >= 0 ? `answer:${index}` : undefined,
    "data-tadazz-answer": answerId,
    "data-answer-index": index,
    "data-correct": correctness === undefined ? undefined : String(correctness),
    "data-result-stage": result ? snapshot.revealStage : undefined,
  }
}

export function AnswerCard({
  answerId,
  children,
  style,
  ...props
}: HTMLAttributes<HTMLDivElement> & { answerId: string }) {
  const snapshot = useThemeSnapshot()
  const { answer } = answerView(snapshot, answerId)

  if (!answer) {
    return null
  }

  return (
    <div
      {...props}
      {...answerAttributes(snapshot, answerId)}
      style={
        {
          "--tadazz-answer-percent": `${answer.percent ?? 0}%`,
          ...style,
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}

export function AnswerBadge({
  answerId,
  children,
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { answerId: string }) {
  const { index, answer } = answerView(useThemeSnapshot(), answerId)

  if (!answer) {
    return null
  }

  return (
    <span
      {...props}
      className={["answer-index", className].filter(Boolean).join(" ")}
      data-tadazz-answer-badge={answerId}
      data-studio-element={`answer-badge:${index}`}
    >
      {children ?? index + 1}
    </span>
  )
}

export function AnswerContent({
  answerId,
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { answerId: string }) {
  const snapshot = useThemeSnapshot()
  const { answer } = answerView(snapshot, answerId)

  if (!answer) {
    return null
  }

  return (
    <div
      {...props}
      className={["answer-figure", className].filter(Boolean).join(" ")}
      data-tadazz-answer-content={answerId}
    >
      {children ?? (
        <>
          {answer.image && answer.display !== "text" ? (
            <img
              src={answer.image}
              alt={
                answer.alt ?? (answer.display === "image" ? answer.label : "")
              }
              data-image-treatment={answer.imageTreatment}
              style={{
                objectFit:
                  snapshot.presentation?.tokens?.imageSizing === "square-cover"
                    ? "cover"
                    : "contain",
                aspectRatio: "1",
                ...(answer.imageTreatment === "silhouette"
                  ? { filter: "brightness(0)" }
                  : {}),
              }}
            />
          ) : null}
          {answer.display !== "image" || !answer.image ? (
            <span>{answer.label}</span>
          ) : null}
        </>
      )}
    </div>
  )
}

export function AnswerButton({
  answerId,
  children,
  onClick,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { answerId: string }) {
  const snapshot = useThemeSnapshot()
  const selection = useAnswerSelection()
  const labels = themeControlLabels(snapshot.locale, snapshot.presentationCopy)
  const { answer } = answerView(snapshot, answerId)

  if (!answer) {
    return null
  }

  return (
    <PlatformButton
      type="button"
      {...props}
      {...answerAttributes(snapshot, answerId)}
      disabled={
        disabled ||
        !snapshot.canAnswer ||
        snapshot.paused ||
        snapshot.role !== "player" ||
        snapshot.phase !== "voting"
      }
      aria-label={
        props["aria-label"] ??
        answer.label +
          (selection.selected.includes(answerId) ? `, ${labels.selected}` : "")
      }
      aria-pressed={
        props["aria-pressed"] ?? selection.selected.includes(answerId)
      }
      onClick={(event) => {
        if (onClick) {
          onClick(event)
        } else {
          selection.toggle(answerId)
        }
      }}
    >
      {children ?? (
        <>
          <AnswerBadge answerId={answerId} />
          <AnswerContent answerId={answerId} />
        </>
      )}
    </PlatformButton>
  )
}

export function SubmitButton({
  children,
  disabled,
  onClick,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  const snapshot = useThemeSnapshot()
  const selection = useAnswerSelection()

  return (
    <PlatformButton
      type="button"
      {...props}
      disabled={disabled || !selection.canSubmit}
      onClick={(event) => {
        if (onClick) {
          onClick(event)
        } else {
          selection.submit()
        }
      }}
    >
      {children ?? snapshot.labels.submit}
    </PlatformButton>
  )
}

export function EstimationInput({
  disabled,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const snapshot = useThemeSnapshot()
  const config = snapshot.estimation
  const labels = themeControlLabels(snapshot.locale, snapshot.presentationCopy)

  if (snapshot.questionType !== "estimation" || !config) {
    return null
  }

  return (
    <input
      type={config.inputMode === "slider" ? "range" : "number"}
      {...props}
      aria-label={props["aria-label"] ?? labels.estimate}
      aria-description={
        props["aria-description"] ??
        labels.estimationRange(config.min, config.max)
      }
      min={config.min}
      max={config.max}
      step={config.step}
      disabled={
        disabled ||
        !snapshot.canAnswer ||
        snapshot.paused ||
        snapshot.role !== "player" ||
        snapshot.phase !== "voting"
      }
      data-tadazz-estimation=""
    />
  )
}

export function QuestionTitle({
  children,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  const snapshot = useThemeSnapshot()

  return (
    <h1 {...props} data-tadazz-question="" data-studio-element="title">
      {children ?? snapshot.question}
    </h1>
  )
}

export function Timer({
  format,
  children,
  ...props
}: OutputHTMLAttributes<HTMLOutputElement> & {
  format?: (seconds: number) => ReactNode
}) {
  const snapshot = useThemeSnapshot()
  const seconds = Math.max(0, Math.ceil(snapshot.remainingMs / 1000))
  const labels = themeControlLabels(snapshot.locale, snapshot.presentationCopy)

  return (
    <output
      {...props}
      role="timer"
      aria-label={props["aria-label"] ?? labels.time}
      aria-valuetext={labels.seconds(seconds)}
      aria-live="off"
      data-studio-element="timer"
      data-remaining-ms={snapshot.remainingMs}
      data-paused={snapshot.paused ? "true" : "false"}
    >
      {children ?? (format ? format(seconds) : seconds)}
    </output>
  )
}

export function ResultMeter({
  answerId,
  children,
  style,
  ...props
}: HTMLAttributes<HTMLDivElement> & { answerId: string }) {
  const snapshot = useThemeSnapshot()
  const { answer } = answerView(snapshot, answerId)

  if (answer?.percent === undefined || snapshot.revealStage === "pending") {
    return null
  }

  const percent = Math.max(0, Math.min(100, answer.percent))

  return (
    <div
      {...props}
      role="meter"
      aria-label={
        props["aria-label"] ?? `${answer.label} — ${snapshot.labels.results}`
      }
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      data-tadazz-result={answerId}
      style={
        { "--tadazz-answer-percent": `${percent}%`, ...style } as CSSProperties
      }
    >
      {children ?? `${Math.round(percent)}%`}
    </div>
  )
}

/** A full-card result surface. Its host card supplies position, color and artwork. */
export function ResultFill({
  answerId,
  style,
  ...props
}: HTMLAttributes<HTMLDivElement> & { answerId: string }) {
  const snapshot = useThemeSnapshot()
  const { answer } = answerView(snapshot, answerId)

  if (answer?.percent === undefined || snapshot.revealStage === "pending") {
    return null
  }

  const percent = Math.max(0, Math.min(100, answer.percent))
  const rtl = presentationLanguageDirection(snapshot.locale) === "rtl"

  return (
    <div
      {...props}
      aria-hidden="true"
      data-tadazz-result-fill={answerId}
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: "inherit",
        pointerEvents: "none",
        background: "var(--tadazz-result-color, currentColor)",
        opacity: "var(--tadazz-result-opacity, .18)",
        clipPath: rtl
          ? `inset(0 0 0 ${100 - percent}%)`
          : `inset(0 ${100 - percent}% 0 0)`,
        ...style,
      }}
    />
  )
}

export function Leaderboard({
  children,
  ...props
}: Omit<HTMLAttributes<HTMLOListElement>, "children"> & {
  children?: (
    leader: RuntimeSnapshot["leaders"][number],
    index: number,
  ) => ReactNode
}) {
  const snapshot = useThemeSnapshot()
  const labels = themeControlLabels(snapshot.locale, snapshot.presentationCopy)

  return (
    <ol
      {...props}
      aria-label={props["aria-label"] ?? labels.leaderboard}
      data-studio-element="leaderboard"
    >
      {snapshot.leaders.map((leader, index) => (
        <li key={`${leader.rank}:${index}`} data-rank={leader.rank}>
          {children ? (
            children(leader, index)
          ) : (
            <>
              <span>{labels.rank(leader.rank)}</span>{" "}
              <span>{leader.label}</span>{" "}
              <span>{labels.points(leader.score)}</span>
            </>
          )}
        </li>
      ))}
    </ol>
  )
}

export function RoomJoin({
  showQR = true,
  qrSize = 160,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { showQR?: boolean; qrSize?: number }) {
  const runtime = useThemeSDK()
  const { snapshot } = runtime
  const labels = themeControlLabels(snapshot.locale, snapshot.presentationCopy)

  return (
    <div
      {...props}
      aria-label={props["aria-label"] ?? labels.join}
      data-tadazz-room-join=""
    >
      {children ?? (
        <>
          {snapshot.joinUrl && showQR ? (
            <QRCodeSVG
              value={snapshot.joinUrl}
              size={qrSize}
              title={labels.qr}
              role="img"
              aria-label={labels.qr}
            />
          ) : null}
          {snapshot.joinUrl ? (
            <a
              href={snapshot.joinUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                event.preventDefault()
                runtime.openJoinLink()
              }}
            >
              {snapshot.joinUrl}
            </a>
          ) : null}
          {snapshot.joinCode ? (
            <output dir="ltr" aria-label={labels.pin} data-tadazz-join-code="">
              {snapshot.joinCode}
            </output>
          ) : null}
          {snapshot.joinPhoneNumber ? (
            <span dir="ltr" aria-label={labels.phone} data-tadazz-join-phone="">
              {snapshot.joinPhoneNumber}
            </span>
          ) : null}
          {snapshot.lobbyInstructions?.map((instruction, index) => (
            <p key={index}>{instruction}</p>
          ))}
        </>
      )}
    </div>
  )
}

export function normalizedMediaRect(
  rect: Pick<DOMRect, "left" | "top" | "right" | "bottom">,
  width: number,
  height: number,
): ThemeMediaRect | null {
  if (
    !(width > 0 && height > 0) ||
    ![width, height, rect.left, rect.top, rect.right, rect.bottom].every(
      Number.isFinite,
    )
  ) {
    return null
  }

  const x = Math.max(0, Math.min(1, rect.left / width))
  const y = Math.max(0, Math.min(1, rect.top / height))
  const right = Math.max(x, Math.min(1, rect.right / width))
  const bottom = Math.max(y, Math.min(1, rect.bottom / height))

  if (right <= x || bottom <= y) {
    return null
  }

  return { x, y, width: right - x, height: bottom - y }
}

/** The host's media player paints in this slot; it keeps native playback and completion control. */
export function ThemeMedia({
  children,
  mediaKey,
  assetId,
  ...props
}: HTMLAttributes<HTMLDivElement> & { mediaKey?: string; assetId?: string }) {
  const runtime = useThemeRuntime()
  const media =
    mediaKey || assetId
      ? [runtime.snapshot.media, ...(runtime.snapshot.mediaSlots ?? [])].find(
          (item) =>
            item &&
            (mediaKey ? item.key === mediaKey : item.assetId === assetId),
        )
      : runtime.snapshot.media
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current

    if (!node || !media) {
      return
    }

    let frame = 0,
      lastSample = -Infinity,
      lastRect = ""
    const sample = (at: number) => {
      if (at - lastSample >= 100) {
        lastSample = at
        let visible = true
        for (
          let element: HTMLElement | null = node;
          element;
          element = element.parentElement
        ) {
          const style = getComputedStyle(element)

          if (
            style.visibility === "hidden" ||
            style.display === "none" ||
            Number(style.opacity) < 0.01
          ) {
            visible = false

            break
          }
        }
        const rect = visible
          ? normalizedMediaRect(
              node.getBoundingClientRect(),
              innerWidth,
              innerHeight,
            )
          : null
        const serialized = JSON.stringify(rect)

        if (serialized !== lastRect) {
          lastRect = serialized
          runtime.reportMediaLayout(media.key, rect)
        }
      }

      frame = requestAnimationFrame(sample)
    }
    frame = requestAnimationFrame(sample)

    return () => {
      cancelAnimationFrame(frame)
      runtime.reportMediaLayout(media.key, null)
    }
  }, [media?.key, runtime.reportMediaLayout])

  return (
    <div
      {...props}
      ref={ref}
      data-studio-element="media"
      data-tadazz-media={media?.key}
      data-tadazz-media-type={media?.type}
    >
      {children}
    </div>
  )
}

export function ThemeQuestionDecoration(props: HTMLAttributes<HTMLDivElement>) {
  const decoration = useThemeSnapshot().presentation?.questionDecoration

  if (!decoration?.enabled || decoration.preset === "none") {
    return null
  }

  if (decoration.preset === "lottie") {
    return decoration.lottieKey ? (
      <ThemeMedia {...props} mediaKey={decoration.lottieKey} />
    ) : null
  }

  return (
    <div
      {...props}
      aria-hidden="true"
      data-tada-underline={decoration.preset}
      className={[`tada-underline-${decoration.preset}`, props.className]
        .filter(Boolean)
        .join(" ")}
      style={
        {
          "--color-primary": decoration.color ?? "var(--show-theme-accent)",
          ...props.style,
        } as CSSProperties
      }
    />
  )
}

type StoryTieCandidate = NonNullable<
  NonNullable<RuntimeSnapshot["fullShow"]>["tieCandidates"]
>[number]

/** Manager choice among the host's published tied options; the engine resolves the result. */
export function StoryTieChoices({
  children,
  ...props
}: Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children?: (candidate: StoryTieCandidate, index: number) => ReactNode
}) {
  const runtime = useThemeSDK()
  const { snapshot } = runtime
  const candidates = snapshot.fullShow?.tieCandidates

  if (!candidates?.length) {
    return null
  }

  const allowed =
    snapshot.canResolveStoryTie === true &&
    snapshot.role === "manager" &&
    snapshot.phase === "interlude" &&
    !snapshot.paused &&
    (snapshot.fullShow?.tieResolvedIndex ?? null) === null

  return (
    <div
      {...props}
      role="group"
      aria-label={props["aria-label"] ?? snapshot.title}
      data-tadazz-story-tie=""
    >
      {candidates.map((candidate, index) => (
        <PlatformButton
          type="button"
          key={index}
          disabled={!allowed || candidate.answerIndex === undefined}
          aria-pressed={snapshot.fullShow?.tieResolvedIndex === index}
          onClick={() => runtime.resolveStoryTie(index)}
        >
          {children ? (
            children(candidate, index)
          ) : (
            <>
              {candidate.imageUrl ? (
                <img src={candidate.imageUrl} alt={candidate.alt ?? ""} />
              ) : null}
              <span>{candidate.label}</span>
            </>
          )}
        </PlatformButton>
      ))}
    </div>
  )
}

export function ThemeMotion({
  preset,
  durationMs,
  delayMs,
  motionKey,
  elapsedMs,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  preset: StageAnimationPreset
  durationMs?: number
  delayMs?: number
  motionKey?: string
  elapsedMs?: number
}) {
  const snapshot = useThemeSnapshot()
  const root = useRef<HTMLDivElement>(null)
  const options: ThemeAnimationOptions = {
    durationMs,
    delayMs,
    key: motionKey,
    elapsedMs,
  }
  useThemeAnimation(root, snapshot, { preset, ...options })

  return (
    <div {...props} ref={root} data-tadazz-motion={preset}>
      {children}
    </div>
  )
}
