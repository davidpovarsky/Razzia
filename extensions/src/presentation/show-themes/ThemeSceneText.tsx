import { createContext, useContext, type CSSProperties } from "react"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import { StageFitText } from "../stage-fit-text"
import { resolvePerfectPairChapterLayout } from "../perfect-pair-chapters/chapter-layout"
import { PerfectPairChapterText } from "../perfect-pair-chapters/PerfectPairChapterText"
import { useThemeVisualSlot } from "./context"

// The stage publishes the same final backdrop data it paints. Text uses it only
// for safe placement; it never owns or replaces media/treatment layers.
const ThemeSceneBackdropContext = createContext<{
  url?: string | null
  hasFillOrTreatment: boolean
} | null>(null)

export const ThemeSceneBackdropProvider = ThemeSceneBackdropContext.Provider

/** Palette-backed native scenes share one typography contract across real players. */
export function usesThemeSceneText(
  theme: ResolvedShowTheme | null | undefined,
): theme is ResolvedShowTheme {
  return (
    theme?.definition.kind === "declarative" &&
    theme.definition.rendererId === "tadazz-classic-stage"
  )
}

const fitStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  minHeight: 0,
  margin: 0,
  fontSize: "inherit",
  fontWeight: "inherit",
  lineHeight: "inherit",
  display: "flex",
  alignItems: "center",
}

// Reuse the selected theme's fonts and palette; authored copy stays separate,
// editable DOM. Fixed logical stage slots let the existing fitter measure both
// lines and width instead of guessing from character count or language.
export function ThemeSceneText({
  theme,
  title,
  subtitle,
  eyebrow,
  interlude = false,
  testId,
  element,
  backgroundUrl,
  hasAuthoredBackground = false,
  hasAuthoredMedia = false,
  visualSlot,
}: {
  theme: ResolvedShowTheme
  title?: string
  subtitle?: string
  eyebrow?: string
  interlude?: boolean
  testId: string
  element?: "results" | "leaderboard"
  backgroundUrl?: string | null
  hasAuthoredBackground?: boolean
  hasAuthoredMedia?: boolean
  visualSlot?: ShowThemeSlotId
}) {
  const { tokens } = theme.definition
  const cover = theme.slots.opening.openingCover
  const slot = useThemeVisualSlot() ?? visualSlot ?? "interlude"
  const stageBackdrop = useContext(ThemeSceneBackdropContext)
  const effectiveBackgroundUrl = stageBackdrop
    ? stageBackdrop.url
    : backgroundUrl
  const hasBackgroundTreatment =
    stageBackdrop?.hasFillOrTreatment ?? hasAuthoredBackground
  const chapter = resolvePerfectPairChapterLayout({
    theme,
    slot,
    backgroundUrl: effectiveBackgroundUrl,
    hasFillOrTreatment: hasBackgroundTreatment,
    hasAuthoredMedia,
    assetBaseUrl:
      typeof document === "undefined" ? undefined : document.baseURI,
  })
  if (chapter && (!eyebrow || chapter.eyebrow)) {
    return (
      <PerfectPairChapterText
        chapter={chapter}
        theme={theme}
        title={title}
        subtitle={subtitle}
        eyebrow={eyebrow}
        testId={testId}
      />
    )
  }
  const visual = theme.slots[slot]
  const declaredBackdrop = theme.definition.assets.find(
    (asset) => asset.id === visual.backgroundAssetId,
  )?.url
  const defaultArtwork =
    !hasAuthoredMedia &&
    !hasBackgroundTreatment &&
    !visual.mediaUrl &&
    !visual.fill &&
    !visual.treatment &&
    visual.inheritance !== "independent" &&
    (!effectiveBackgroundUrl || effectiveBackgroundUrl === declaredBackdrop)
  const bodyFont =
    tokens.fontId === "rubik"
      ? '"Rubik Variable", Rubik, sans-serif'
      : 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif'
  const titleFont =
    cover?.title.font === "celebration-serif"
      ? 'Georgia, "Times New Roman", serif'
      : bodyFont
  // Only the measuring text node remounts when effective font/style inputs
  // change. The native scene, media, timing and editable wrapper keep identity.
  // Existing explicit !important authored font sizes retain their precedence.
  const fitKey = (id: string, font: string) =>
    JSON.stringify([
      theme.definition.id,
      theme.definition.version,
      slot,
      font,
      element ? theme.elements?.[element] : undefined,
      theme.elements?.[id],
    ])
  const rows = [
    eyebrow ? "minmax(0, .32fr)" : "",
    title ? `minmax(0, ${subtitle ? ".85" : "1"}fr)` : "",
    title && subtitle ? "2px" : "",
    subtitle ? "minmax(0, 1.15fr)" : "",
  ]
    .filter(Boolean)
    .join(" ")
  const textStyle: CSSProperties = {
    minWidth: 0,
    minHeight: 0,
    width: "100%",
    maxWidth: "none",
    height: "100%",
    margin: 0,
    color: tokens.foreground,
    letterSpacing: "normal",
    lineHeight: 1.2,
    textShadow: "none",
    textTransform: "none",
    textWrap: "balance",
  }

  return (
    <section
      className={
        interlude
          ? "interlude-panel tdz-theme-scene-text"
          : "tdz-theme-scene-text"
      }
      data-testid={testId}
      data-theme-scene-text={theme.definition.id}
      data-theme-scene-version={theme.definition.version}
      data-studio-element={element}
      style={{
        position: "absolute",
        // Theme CSS owns artwork-specific safe space; authored backgrounds
        // use a centered region. Direction never mirrors the original art.
        inset: defaultArtwork
          ? "var(--theme-scene-text-inset, 14% 12%)"
          : "14% 12%",
        display: "grid",
        gridTemplateRows: rows,
        alignItems: "stretch",
        justifyItems: "stretch",
        gap: 24,
        padding: "28px 44px",
        boxSizing: "border-box",
        color: tokens.foreground,
        fontFamily: bodyFont,
        textAlign: "center",
        borderBlock: `2px solid ${tokens.accent}`,
        background: `linear-gradient(90deg, transparent, color-mix(in srgb, ${tokens.background} 82%, transparent) 18%, color-mix(in srgb, ${tokens.background} 82%, transparent) 88%, transparent)`,
      }}
    >
      {eyebrow && (
        <div style={{ ...textStyle, fontSize: 30, fontWeight: 500 }}>
          <StageFitText
            key={fitKey("eyebrow", bodyFont)}
            className="tdz-theme-scene-eyebrow"
            text={eyebrow}
            minFontSize={24}
            style={fitStyle}
          />
        </div>
      )}
      {title && (
        <h2
          className={interlude ? "interlude-title" : "tz-x-headline"}
          data-studio-element="title"
          dir="auto"
          style={{
            ...textStyle,
            fontFamily: titleFont,
            fontSize: 110,
            fontWeight: 700,
          }}
        >
          <StageFitText
            key={fitKey("title", titleFont)}
            className="tdz-theme-scene-title"
            text={title}
            minFontSize={32}
            style={fitStyle}
          />
        </h2>
      )}
      {title && subtitle && (
        <div
          className={interlude ? "interlude-rule" : "tdz-theme-scene-rule"}
          aria-hidden="true"
          style={{
            justifySelf: "center",
            width: "42%",
            height: 2,
            margin: 0,
            borderRadius: 0,
            background: tokens.accent,
            boxShadow: "none",
          }}
        />
      )}
      {subtitle && (
        <div
          className={interlude ? "interlude-sub" : "tz-x-sub"}
          data-studio-element="subtitle"
          dir="auto"
          style={{
            ...textStyle,
            fontFamily: bodyFont,
            fontSize: 40,
            fontWeight: 500,
            lineHeight: 1.3,
          }}
        >
          <StageFitText
            key={fitKey("subtitle", bodyFont)}
            className="tdz-theme-scene-subtitle"
            text={subtitle}
            minFontSize={24}
            style={fitStyle}
          />
        </div>
      )}
    </section>
  )
}
