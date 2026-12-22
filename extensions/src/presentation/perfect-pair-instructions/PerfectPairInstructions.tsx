import { isPerfectPairTheme } from "../../core/show-themes/perfect-pair-theme"
import { useEffect, useState, type CSSProperties } from "react"
import { AnswerDevice } from "../game-instructions/AnswerDevice"
import { useTranslation } from "react-i18next"
import type { TadazzV4Data } from "../tadazz-v4/types"
import {
  supportsNativeStagePortrait,
  useNativeStageCapability,
  useNativeStageLayout,
} from "../tadazz-v4/native-stage-layout"
import { StageFitText } from "../stage-fit-text"
import {
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import { resolveInstructionBackdrop } from "./instruction-backdrop"
import "./perfect-pair-instructions.css"

const assetBase = "/tadazz-show/celebrations/perfect-pair/1.2.0/instructions"
const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"]
const cardArt = ["panel", "microphone", "trophy"].map(
  (name) => `${assetBase}/${name}.webp`,
)

/** The captions are ivory for the emerald panels, so a card must not appear
 * before its artwork. A missing or slow file never holds the scene back. */
function useCardArtReady() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    const show = () => {
      if (active) {
        setReady(true)
      }
    }
    const limit = setTimeout(show, 1500)
    void Promise.allSettled(
      cardArt.map(async (src) => {
        const image = new Image()
        image.src = src
        await image.decode()
      }),
    ).then(show)

    return () => {
      active = false
      clearTimeout(limit)
    }
  }, [])

  return ready
}

const fitStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  minHeight: 0,
  fontSize: "inherit",
  fontWeight: "inherit",
  lineHeight: "inherit",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
}

// This is the native physical-keypad illustration, not a participant control.
// Its keys deliberately do not use the generic purple pulse animation class.
function InstructionPhone() {
  return (
    <div className="pp-instructions__phone" aria-hidden="true">
      <div className="pp-instructions__speaker" />
      <div className="pp-instructions__phone-display" dir="ltr">
        1–5
      </div>
      <div className="pp-instructions__keys" dir="ltr">
        {keys.map((key, index) => (
          <span
            key={key}
            className="pp-instructions__key"
            data-answer-key={index < 5 ? "true" : undefined}
          >
            {key}
          </span>
        ))}
      </div>
      <div className="pp-instructions__chin" />
    </div>
  )
}

export function PerfectPairInstructions({
  data,
  webOnly = false,
}: {
  data: TadazzV4Data
  webOnly?: boolean
}) {
  const { t, i18n } = useTranslation("extensions")
  const theme = useOptionalShowTheme()
  const visualSlot = useThemeVisualSlot()
  const refreshed = isPerfectPairTheme(theme?.definition)
  const layout = useNativeStageLayout()
  const cardArtReady = useCardArtReady()
  const assetBaseUrl =
    typeof document === "undefined" ? undefined : document.baseURI
  const { useOriginalBackdrop, headingInk } = resolveInstructionBackdrop({
    theme,
    data,
    visualSlot: visualSlot ?? undefined,
    assetBaseUrl,
  })
  const portraitCapable =
    useOriginalBackdrop &&
    supportsNativeStagePortrait(theme, visualSlot ?? "interlude", {
      data,
      assetBaseUrl,
    })
  useNativeStageCapability("perfect-pair-instructions", portraitCapable)
  const titleMinimum = layout.portrait ? Math.max(44, 14 / layout.scale) : 64
  const bodyFont = refreshed
    ? 'var(--pp-font, "Heebo Perfect Pair", sans-serif)'
    : 'var(--show-theme-font, "Rubik Variable", Rubik, sans-serif)'
  const titleFont =
    !refreshed &&
    theme?.slots.opening.openingCover?.title.font === "celebration-serif"
      ? 'Georgia, "Times New Roman", serif'
      : bodyFont
  const title = data.title ?? t("perfectPairInstructions.title")
  const steps = [
    {
      id: "listen",
      text: t("perfectPairInstructions.listen"),
      asset: "microphone",
    },
    {
      id: "answer",
      text: webOnly
        ? t("perfectPairInstructions.webAnswer")
        : t("perfectPairInstructions.answer"),
      asset: null,
    },
    { id: "score", text: t("perfectPairInstructions.score"), asset: "trophy" },
  ] as const

  const answerDevice = webOnly ? <AnswerDevice /> : <InstructionPhone />

  return (
    <section
      className="pp-instructions"
      data-testid="perfect-pair-instructions"
      data-instructions-layout="three-original-panels"
      data-instructions-refreshed={refreshed ? "" : undefined}
      data-instructions-portrait={layout.portrait ? "true" : "false"}
      data-native-capability={
        portraitCapable ? "perfect-pair-instructions" : undefined
      }
      dir={i18n.dir()}
      style={
        {
          fontFamily: bodyFont,
          "--pp-instructions-ink": headingInk,
        } as CSSProperties
      }
    >
      {useOriginalBackdrop && (
        <img
          className="pp-instructions__backdrop"
          src={`${assetBase}/backdrop.webp`}
          alt=""
          aria-hidden="true"
        />
      )}
      <header className="pp-instructions__header">
        {!refreshed && (
          <div className="pp-instructions__brand-plaque">
            <span
              className="pp-instructions__sculpted-frame"
              aria-hidden="true"
            />
            <p
              className="pp-instructions__brand"
              style={{ fontFamily: titleFont }}
            >
              {t("perfectPairInstructions.brand")}
            </p>
          </div>
        )}
        <h2
          className="pp-instructions__title"
          data-studio-element="title"
          dir="auto"
          style={{ fontFamily: titleFont }}
        >
          <StageFitText
            key={[
              i18n.resolvedLanguage,
              theme?.definition.id,
              theme?.definition.version,
              theme?.definition.tokens.fontId,
              titleFont,
              layout.portrait,
              JSON.stringify(theme?.elements?.title),
            ].join(":")}
            className="pp-instructions__title-fit"
            text={title}
            minFontSize={titleMinimum}
            style={fitStyle}
          />
        </h2>
      </header>
      <ol
        className="pp-instructions__steps"
        data-card-art={cardArtReady ? "ready" : "loading"}
      >
        {steps.map((step, index) => (
          <li
            key={step.id}
            className="pp-instructions__card full-step"
            data-instruction-step={step.id}
          >
            <img
              className="pp-instructions__panel"
              src={`${assetBase}/panel.webp`}
              alt=""
              aria-hidden="true"
            />
            <span
              className="pp-instructions__sculpted-frame pp-instructions__portrait-frame"
              aria-hidden="true"
            />
            <span className="pp-instructions__number" aria-hidden="true">
              {index + 1}
            </span>
            <div className="pp-instructions__illustration" aria-hidden="true">
              {step.asset ? (
                <img src={`${assetBase}/${step.asset}.webp`} alt="" />
              ) : (
                answerDevice
              )}
            </div>
            <p className="pp-instructions__caption" dir="auto">
              {step.text}
            </p>
          </li>
        ))}
      </ol>
      {!refreshed && (
        <p className="pp-instructions__poll-note" dir="auto">
          {t("perfectPairInstructions.polls")}
        </p>
      )}
    </section>
  )
}
