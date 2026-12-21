import {
  createContext,
  createElement,
  useContext,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ComponentType,
  type Ref,
} from "react"
import { createPortal } from "react-dom"
import { STATUS } from "@razzia/common/types/game/status"
import {
  RAZZIA_THEME_ID,
  backgroundFillImage,
  type ExtensionStateEnvelope,
  type ResolvedShowTheme,
  type ShowThemeSlotId,
} from "../../core"
import { themeAdapterAsset } from "./context"
import { resolveThemeBackdrop } from "../../core/show-themes/resolve"
import { themeSlotForSceneKind } from "./scene"
import { BackgroundTreatmentLayers } from "../background/BackgroundTreatmentLayers"

const Layers = createContext<{ target: HTMLElement | null; enabled: boolean }>({
  target: null,
  enabled: false,
})

interface ViewportSlotEnvelope extends Omit<ExtensionStateEnvelope, "extras"> {
  extras?: ExtensionStateEnvelope["extras"]
}

export function viewportSlot(
  envelope: ExtensionStateEnvelope | null,
  status?: string,
): ShowThemeSlotId

export function viewportSlot(
  envelope: ViewportSlotEnvelope | null,
  status?: string,
): ShowThemeSlotId {
  if (envelope?.phase === "scene") {
    const scene = envelope.extras?.currentScene as { kind?: string } | undefined

    return themeSlotForSceneKind(scene?.kind ?? "interlude")
  }

  if (status === STATUS.SHOW_ROOM || envelope?.phase === "lobby") {
    return "lobby"
  }

  if (status === STATUS.SELECT_ANSWER) {
    return "voting"
  }

  if (status === STATUS.SHOW_RESPONSES || status === STATUS.SHOW_RESULT) {
    return "resultsReveal"
  }

  if (status === STATUS.SHOW_LEADERBOARD) {
    return "leaderboard"
  }

  if (status === STATUS.FINISHED || status === STATUS.SUMMARY) {
    return "closing"
  }

  return status ? "question" : "firstPaint"
}

/** Uses selected show tokens, never platform/editor variables or a video clone. */
export function showViewportStyle(
  theme: ResolvedShowTheme,
  envelope: ExtensionStateEnvelope | null,
  status?: string,
): CSSProperties | undefined {
  if (theme.definition.id === RAZZIA_THEME_ID) {
    return undefined
  }

  const slotName = viewportSlot(envelope, status),
    slot = theme.slots[slotName]
  const backdrop = resolveThemeBackdrop(theme, slotName)
  const fillImage = backgroundFillImage(backdrop.fill)
  const url = backdrop.fill
    ? undefined
    : (backdrop.url ??
      (slot.inheritance === "independent"
        ? undefined
        : (themeAdapterAsset(theme, "showBackdrop") ??
          themeAdapterAsset(theme, "questionBackdrop"))))

  return {
    backgroundColor: theme.definition.tokens.background,
    backgroundImage:
      fillImage ?? (url ? `url(${JSON.stringify(url)})` : "none"),
    backgroundSize: backdrop.fit,
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  }
}

export function ShowViewportFrame({
  theme,
  envelope,
  statusName,
  children,
  style,
  ref,
  ...props
}: HTMLAttributes<HTMLElement> & {
  theme: ResolvedShowTheme
  envelope: ExtensionStateEnvelope | null
  statusName?: string
  ref?: Ref<HTMLElement>
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const slotName = viewportSlot(envelope, statusName)
  const backdrop = resolveThemeBackdrop(theme, slotName)
  const fill =
    theme.definition.id === RAZZIA_THEME_ID ? undefined : backdrop.fill
  const treatment =
    theme.definition.id === RAZZIA_THEME_ID ? undefined : backdrop.treatment
  const backdropUrl = fill
    ? undefined
    : (backdrop.url ??
      (theme.slots[slotName].inheritance === "independent"
        ? undefined
        : (themeAdapterAsset(theme, "showBackdrop") ??
          themeAdapterAsset(theme, "questionBackdrop"))))

  return (
    <section
      {...props}
      ref={ref}
      style={{
        ...showViewportStyle(theme, envelope, statusName),
        ...(treatment || fill
          ? {
              position: "relative",
              isolation: "isolate",
              backgroundImage: "none",
            }
          : {}),
        ...style,
      }}
      data-theme-viewport={theme.definition.id}
    >
      {(treatment ?? fill) && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: -1,
            overflow: "hidden",
            pointerEvents: "none",
          }}
        >
          <BackgroundTreatmentLayers
            url={backdropUrl}
            fit={backdrop.fit}
            position={backdrop.position}
            overlayOpacity={backdrop.overlayOpacity}
            treatment={treatment}
            fill={fill}
            foreground={theme.definition.tokens.foreground}
          />
        </div>
      )}
      <Layers.Provider
        value={{ target, enabled: theme.definition.id !== RAZZIA_THEME_ID }}
      >
        {children}
      </Layers.Provider>
      <div
        ref={setTarget}
        data-testid="show-viewport-layers"
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 1,
          pointerEvents: "none",
          overflow: "hidden",
        }}
      />
    </section>
  )
}

/** Portal only decorative legacy backdrop children; original theme stays in place. */
export function ViewportBackdropLayer<Props extends object>({
  component,
  ...props
}: Props & { component: ComponentType<Props> }) {
  const { target, enabled } = useContext(Layers)
  const children = createElement(component, props as Props)

  if (!enabled) {
    return children
  }

  return target ? createPortal(children, target) : null
}
