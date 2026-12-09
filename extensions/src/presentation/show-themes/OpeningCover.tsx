import { useState, type CSSProperties } from "react"
import type { OpeningCover as OpeningCoverDefinition } from "../../core/show-themes/opening-cover"
import type { OpeningCoverTextArea } from "../../core/show-themes/opening-cover-schema"
import { StageFitText } from "../stage-fit-text"

const textShadows = {
  none: "none",
  "raised-gold":
    "0 2px 0 #fff0c9, 1px 4px 0 #a66d24, 2px 7px 0 #754412, 3px 10px 0 #43250d, 0 14px 18px #081027b3",
  soft: "0 2px 0 #fff0c966, 1px 4px 6px #291308a3",
}

function textStyle(area: OpeningCoverTextArea): CSSProperties {
  return {
    position: "absolute",
    left: `${area.x}%`,
    top: `${area.y}%`,
    width: `${area.width}%`,
    height: `${area.height}%`,
    color: area.color,
    fontFamily:
      area.font === "celebration-serif"
        ? 'Georgia, "Times New Roman", serif'
        : 'var(--show-theme-font, "Rubik Variable", Rubik, sans-serif)',
    fontSize: area.fontSize,
    fontWeight: area.fontWeight,
    fontStyle: area.italic ? "italic" : "normal",
    textAlign: area.textAlign,
    textTransform: area.uppercase ? "uppercase" : "none",
    lineHeight: area.lineHeight,
    letterSpacing:
      area.letterSpacing === undefined ? undefined : `${area.letterSpacing}em`,
    textShadow: area.relief ? textShadows[area.relief] : "none",
  }
}

// One original-art composition on the canonical stage.
// Text remains real Studio-editable DOM; an unavailable image never hides it.
//
export function OpeningCover({
  cover,
  title,
  subtitle,
}: {
  cover: OpeningCoverDefinition
  title?: string
  subtitle?: string
}) {
  const [loadedUrl, setLoadedUrl] = useState<string>()
  const [failedUrl, setFailedUrl] = useState<string>()
  const failed = failedUrl === cover.url
  const loadedState = loadedUrl === cover.url ? "ready" : "loading"
  const leadingWord = cover.layout.titleLeadingWord
  const words = title?.trim().split(/\s+/u) ?? []
  const titleParts =
    leadingWord && words.length > 1
      ? { leading: words[0], rest: words.slice(1).join(" ") }
      : undefined
  const fitTextStyle: CSSProperties = {
    width: "100%",
    height: "100%",
    margin: 0,
    fontSize: "inherit",
    fontWeight: "inherit",
    lineHeight: "inherit",
    display: "flex",
    alignItems: "center",
  }

  return (
    <section
      className="tdz-opening-cover"
      data-testid="theme-opening-cover"
      data-opening-theme={cover.themeId}
      data-opening-version={cover.themeVersion}
      data-opening-asset={cover.assetId}
      data-artwork-state={failed ? "error" : loadedState}
      aria-label={title}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        backgroundColor: cover.layout.fallbackColor,
      }}
    >
      {!failed && (
        <img
          src={cover.url}
          alt=""
          draggable={false}
          data-studio-element="background"
          onLoad={() => setLoadedUrl(cover.url)}
          onError={() => setFailedUrl(cover.url)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
      )}
      {title && (
        <h2
          data-studio-element="title"
          style={{ ...textStyle(cover.layout.title), margin: 0 }}
        >
          {titleParts && leadingWord ? (
            <>
              <StageFitText
                className="tdz-opening-cover-title-leading"
                text={`${titleParts.leading} `}
                minFontSize={24}
                style={{
                  ...fitTextStyle,
                  height: `${leadingWord.heightPercent}%`,
                  fontSize: `${leadingWord.scale}em`,
                }}
              />
              <StageFitText
                className="tdz-opening-cover-title"
                text={titleParts.rest}
                minFontSize={24}
                style={{
                  ...fitTextStyle,
                  height: `${100 - leadingWord.heightPercent}%`,
                }}
              />
            </>
          ) : (
            <StageFitText
              className="tdz-opening-cover-title"
              text={title}
              minFontSize={24}
              style={fitTextStyle}
            />
          )}
        </h2>
      )}
      {subtitle && cover.layout.subtitle && (
        <div
          data-studio-element="subtitle"
          style={textStyle(cover.layout.subtitle)}
        >
          <StageFitText
            className="tdz-opening-cover-subtitle"
            text={subtitle}
            minFontSize={24}
            style={{
              width: "100%",
              height: "100%",
              margin: 0,
              fontSize: "inherit",
              fontWeight: "inherit",
              lineHeight: "inherit",
              display: "flex",
              alignItems: "center",
            }}
          />
        </div>
      )}
    </section>
  )
}
