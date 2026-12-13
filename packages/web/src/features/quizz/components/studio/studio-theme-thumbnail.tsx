import { memo, useEffect, useRef, useState, type ComponentProps } from "react"
import type { TimelineItem, TimelineItemKind } from "@razzia/extensions/core"
import { LiveEditorStagePreview } from "@razzia/extensions/presentation"
import { studioThumbnailFrame } from "./studio-theme-thumbnail-model"

export interface StudioThemeThumbnailProps {
  source: unknown
  authoredKey: string
  kind: TimelineItemKind
  locale?: string
  timeline?: readonly TimelineItem[]
  title?: string
  activeSceneData?: ComponentProps<
    typeof LiveEditorStagePreview
  >["activeSceneData"]
  phase?: string
  className?: string
  appearance?: ComponentProps<typeof LiveEditorStagePreview>["appearance"]
  appearances?: ComponentProps<typeof LiveEditorStagePreview>["appearances"]
  packageContext?: ComponentProps<
    typeof LiveEditorStagePreview
  >["packageContext"]
  themeRegistry?: ComponentProps<typeof LiveEditorStagePreview>["themeRegistry"]
  admission?: {
    status: "ready" | "loading" | "unavailable"
    reason?: string
  }
}

/**
 * The real show stage at a fixed logical viewport. Visibility bounds the number
 * of mounted stages; these previews have no room, persistence or audio owner.
 */
export const StudioThemeThumbnail = memo(function StudioThemeThumbnail({
  source,
  authoredKey,
  kind,
  locale = "en",
  timeline,
  title,
  activeSceneData,
  phase,
  className,
  appearance,
  appearances,
  packageContext,
  themeRegistry,
  admission,
}: StudioThemeThumbnailProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === "undefined",
  )
  const [scale, setScale] = useState(0)
  const timing = studioThumbnailFrame({
    source,
    authoredKey,
    kind,
    phase,
  })
  const hebrew = locale.split("-")[0] === "he"
  const admissionPending = admission?.status === "loading"

  useEffect(() => {
    const element = viewport.current

    if (!element) {
      return
    }

    const measure = () => setScale(element.clientWidth / 1280)
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(element)
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => setVisible(entries.at(0)?.isIntersecting ?? false),
            { rootMargin: "160px 0px", threshold: 0 },
          )

    if (observer) {
      observer.observe(element)
    }

    return () => {
      resize.disconnect()
      observer?.disconnect()
    }
  }, [])

  const loadingMessage = hebrew ? "טוען את ערכת הנושא…" : "Loading the theme…"
  const unavailableMessage = hebrew
    ? "תצוגת ערכת הנושא אינה זמינה"
    : "Theme preview is unavailable"

  const unavailable = (
    <div
      data-studio-thumbnail-unavailable={admissionPending ? undefined : true}
      data-studio-thumbnail-loading={admissionPending || undefined}
      style={{
        display: "grid",
        placeContent: "center",
        gap: 20,
        height: "100%",
        textAlign: "center",
        padding: 72,
        color: "#625a70",
        background: "#eeebf4",
        fontSize: 42,
        lineHeight: 1.4,
      }}
    >
      <strong>{title || (hebrew ? "מסך חדש" : "New screen")}</strong>
      <span>{admissionPending ? loadingMessage : unavailableMessage}</span>
    </div>
  )

  return (
    <div
      ref={viewport}
      className={className}
      data-studio-theme-thumbnail={kind}
      data-studio-thumbnail-key={authoredKey}
      data-studio-thumbnail-mounted={visible}
      data-studio-thumbnail-admission={admission?.status ?? "ready"}
      aria-hidden="true"
      inert
      style={{
        width: "100%",
        aspectRatio: "16 / 9",
        position: "relative",
        overflow: "hidden",
        pointerEvents: "none",
        background: "#eeebf4",
        contain: "layout paint",
        isolation: "isolate",
      }}
    >
      {visible && scale > 0 && (
        <div
          style={{
            width: 1280,
            height: 720,
            position: "absolute",
            left: 0,
            top: 0,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          {admission && admission.status !== "ready" ? (
            unavailable
          ) : (
            <LiveEditorStagePreview
              source={source}
              authoredKey={authoredKey}
              phase={timing.phase}
              locale={locale}
              timeline={timeline}
              activeSceneData={activeSceneData}
              elapsedMs={0}
              deadlineMs={timing.deadlineMs}
              paused
              staticPreview
              mediaRevealed
              appearance={appearance}
              appearances={appearances}
              packageContext={packageContext}
              themeRegistry={themeRegistry}
            >
              {unavailable}
            </LiveEditorStagePreview>
          )}
        </div>
      )}
    </div>
  )
})
