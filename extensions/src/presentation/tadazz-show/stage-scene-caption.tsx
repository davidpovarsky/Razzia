import type { CSSProperties, Ref } from "react"

/** Authored copy is optional; native ceremonies keep their established defaults. */
export interface StageSceneText {
  title?: string
  subtitle?: string
}

/** Shared visible copy for both native stage implementations, without owning motion. */
export function StageSceneCaption({
  text,
  variant,
  fallbackTitle,
  titleRef,
}: {
  text?: StageSceneText
  variant: "intro" | "finale"
  fallbackTitle: string
  titleRef?: Ref<HTMLDivElement>
}) {
  const title = text?.title?.trim() ? text.title : undefined
  const subtitle = text?.subtitle?.trim() ? text.subtitle : undefined
  const titleStyle: CSSProperties | undefined = title
    ? {
        fontSize: `var(--native-scene-caption-size, ${(() => {
          if (title.length > 90) {
            return 40
          }

          if (title.length > 50) {
            return 48
          }

          return 60
        })()}px)`,
        lineHeight: 1.15,
        letterSpacing: "normal",
        maxWidth: "82%",
        marginInline: "auto",
        overflowWrap: "anywhere",
        ...(variant === "finale"
          ? { top: "var(--native-finale-caption-top, 590px)" }
          : {}),
      }
    : undefined

  return (
    <>
      <div
        ref={titleRef}
        className={variant === "intro" ? "tz-intro-caption" : "tz-win-headline"}
        data-studio-element="title"
        dir="auto"
        style={titleStyle}
      >
        {title ?? fallbackTitle}
      </div>
      {subtitle ? (
        <div
          className="tz-authored-subtitle"
          data-studio-element="subtitle"
          dir="auto"
          style={{
            position: "absolute",
            left: "10%",
            right: "10%",
            bottom: variant === "intro" ? 70 : 42,
            fontSize: 32,
            fontWeight: 700,
            lineHeight: 1.25,
            textAlign: "center",
            overflowWrap: "anywhere",
            color: "var(--ap-ink, var(--og-ink, #fff3e0))",
          }}
        >
          {subtitle}
        </div>
      ) : null}
    </>
  )
}
