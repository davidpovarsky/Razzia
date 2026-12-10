import type { CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import type { OpeningCoverTextArea } from "../../core/show-themes/opening-cover-schema"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import {
  PERFECT_PAIR_CHAPTER_VERSION,
  type PerfectPairChapterArt,
} from "../../core/show-themes/perfect-pair-chapter-art"
import { StageFitText } from "../stage-fit-text"

/** Same percentage geometry/font contract as native opening cover text.
 * The existing backdrop owns all media, authored fill and treatment layers.
 */
function areaStyle(area: OpeningCoverTextArea): CSSProperties {
  return {
    position: "absolute",
    left: area.x + "%",
    top: area.y + "%",
    width: area.width + "%",
    height: area.height + "%",
    margin: 0,
    minWidth: 0,
    minHeight: 0,
    maxWidth: "none",
    padding: 0,
    border: 0,
    background: "none",
    boxShadow: "none",
    color: area.color,
    fontFamily:
      area.font === "celebration-serif"
        ? 'Georgia, "Times New Roman", serif'
        : 'var(--show-theme-font, "Rubik Variable", Rubik, sans-serif)',
    fontSize: area.fontSize,
    fontWeight: area.fontWeight,
    fontStyle: area.italic ? "italic" : "normal",
    lineHeight: area.lineHeight,
    textAlign: area.textAlign,
    textTransform: area.uppercase ? "uppercase" : "none",
    letterSpacing:
      area.letterSpacing === undefined ? "normal" : area.letterSpacing + "em",
    textShadow:
      area.relief === "soft"
        ? "0 2px 0 #fff0c966, 1px 4px 6px #291308a3"
        : "none",
  }
}

const fitStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  minWidth: 0,
  minHeight: 0,
  maxWidth: "none",
  margin: 0,
  fontSize: "inherit",
  fontWeight: "inherit",
  lineHeight: "inherit",
  display: "flex",
  alignItems: "center",
}

export function PerfectPairChapterText({
  chapter,
  theme,
  title,
  subtitle,
  eyebrow,
  testId,
}: {
  chapter: PerfectPairChapterArt
  theme: ResolvedShowTheme
  title?: string
  subtitle?: string
  eyebrow?: string
  testId: string
}) {
  const { i18n } = useTranslation()
  const locale = (i18n.resolvedLanguage || i18n.language || "en").split("-")[0]
  const chapterLabel = chapter.eyebrow
    ? (eyebrow ??
      chapter.eyebrow.labels[locale as keyof typeof chapter.eyebrow.labels] ??
      chapter.eyebrow.labels.en)
    : undefined
  const fitKey = (element: string, area: OpeningCoverTextArea) =>
    JSON.stringify([
      theme.definition.id,
      theme.definition.version,
      chapter.variantId,
      theme.definition.tokens.fontId,
      area,
      theme.elements?.[element],
    ])

  return (
    <section
      className="pp-chapter-text"
      data-testid={testId}
      data-perfect-pair-chapter={chapter.key}
      data-perfect-pair-chapter-version={PERFECT_PAIR_CHAPTER_VERSION}
      data-theme-variant={chapter.variantId}
      data-theme-scene-text={theme.definition.id}
      data-theme-scene-version={theme.definition.version}
      style={{ position: "absolute", inset: 0 }}
    >
      {chapterLabel && chapter.eyebrow && (
        <div
          data-pp-chapter-text="eyebrow"
          style={areaStyle(chapter.eyebrow.area)}
        >
          <StageFitText
            key={fitKey("eyebrow", chapter.eyebrow.area)}
            className="pp-chapter-eyebrow"
            text={chapterLabel}
            minFontSize={24}
            style={fitStyle}
          />
        </div>
      )}
      {title && (
        <h2
          className="pp-chapter-heading"
          data-pp-chapter-text="title"
          data-studio-element="title"
          dir="auto"
          style={areaStyle(chapter.title)}
        >
          <StageFitText
            key={fitKey("title", chapter.title)}
            className="pp-chapter-title"
            text={title}
            minFontSize={32}
            style={fitStyle}
          />
        </h2>
      )}
      {subtitle && (
        <div
          data-pp-chapter-text="subtitle"
          data-studio-element="subtitle"
          dir="auto"
          style={areaStyle(chapter.subtitle)}
        >
          <StageFitText
            key={fitKey("subtitle", chapter.subtitle)}
            className="pp-chapter-subtitle"
            text={subtitle}
            minFontSize={24}
            style={fitStyle}
          />
        </div>
      )}
    </section>
  )
}
