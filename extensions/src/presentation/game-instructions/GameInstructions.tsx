import { AROUND_THE_WORLD_ART_ROOT } from "../../core/show-themes/around-the-world"
import { big12Art } from "../../core/big12-scene"
import {
  THROUGH_THE_YEARS_ART_ROOT,
  isThroughTheYearsTheme,
} from "../../core/show-themes/through-the-years"
import { OriginalTrophy } from "../tadazz-v4/catalogue-artwork.js"
import { useTranslation } from "react-i18next"
import {
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import { StageFitText } from "../stage-fit-text"
import type { FullShowInput } from "../tadazz-v4/FullShowScenes"
import {
  supportsNativeStagePortrait,
  useNativeStageCapability,
} from "../tadazz-v4/native-stage-layout"
import { questSteps } from "./quest-steps"
import { AnswerDevice } from "./AnswerDevice"
import "./game-instructions.css"

const games = [
  "the-big-12",
  "birthday-spotlight",
  "through-the-years",
  "number-quest",
  "around-the-world",
] as const
type Game = (typeof games)[number]

export function isInstructionGame(id?: string): id is Game {
  return games.some((game) => game === id)
}

function Keypad() {
  return (
    <div className="guide-phone" dir="ltr">
      <div className="guide-screen" />
      <div className="guide-controls">
        <i />
      </div>
      <div className="guide-keys">
        {"123456789*0#".split("").map((key) => (
          <span key={key}>{key}</span>
        ))}
      </div>
    </div>
  )
}

function Illustration({ object }: { object: string }) {
  switch (object) {
    case "web":
      return <AnswerDevice />

    case "quest-cup":
      return <OriginalTrophy />

    case "phone":
      return <Keypad />

    case "tiles":
      return (
        <div className="guide-tiles" dir="ltr">
          <span>7</span>
          <span>×</span>
          <span>8</span>
        </div>
      )

    case "bulb":
      return (
        <div className="guide-bulb">
          <i />
        </div>
      )

    case "microphone":
      return (
        <div className="guide-mic">
          <i />
        </div>
      )

    default:
      return (
        <div className="guide-cup">
          <i />
          <span />
        </div>
      )
  }
}

export function GameInstructions({
  game,
  data,
}: {
  game: Game
  data: FullShowInput
}) {
  const { t, i18n } = useTranslation("extensions")
  const theme = useOptionalShowTheme()
  const slot = useThemeVisualSlot() ?? "interlude"
  const portrait = supportsNativeStagePortrait(theme, slot, {
    data,
    assetBaseUrl:
      typeof document === "undefined" ? undefined : document.baseURI,
  })
  useNativeStageCapability("game-instructions", portrait)
  const [lang] = (i18n.resolvedLanguage || i18n.language || "en").split("-")
  const quest = game === "number-quest"
  const big = game === "the-big-12"
  const throughYears = isThroughTheYearsTheme(theme?.definition)
  const world = game === "around-the-world"
  const webOnly = data.joinMode === "web-only"
  const webAnswer = t("perfectPairInstructions.webAnswer")
  const math = questSteps(lang)
  const labels = () => {
    if (quest) {
      return [math.think, math.solve, math.score]
    }

    if (lang !== "en") {
      return [
        t("perfectPairInstructions.listen"),
        webOnly ? webAnswer : t("perfectPairInstructions.answer"),
        t("perfectPairInstructions.score"),
      ]
    }

    if (big) {
      return [
        "Listen",
        webOnly ? webAnswer : "Press your answer number",
        "Earn points",
      ]
    }

    if (world) {
      return [
        "Listen to the question",
        webOnly ? webAnswer : "Press the answer number",
        "Earn points for correct answers",
      ]
    }

    return [
      "Listen to the question",
      webOnly ? webAnswer : "Press the number of your answer on your phone",
      "Earn points for correct answers",
    ]
  }
  const stepLabels = labels()
  const objects = quest
    ? ["bulb", "tiles", "quest-cup"]
    : ["microphone", webOnly ? "web" : "phone", "cup"]
  const deviceNote = data.teamMode ? math.team : math.classroom
  const phoneEnabled =
    data.joinMode === "phone-only" ||
    data.joinMode === "both" ||
    Boolean(data.dialNumber)
  const defaultNote = phoneEnabled ? math.phone : deviceNote
  const note = webOnly ? webAnswer : defaultNote

  return (
    <section
      className="game-guide"
      data-game={game}
      data-testid={`${game}-instructions`}
      dir={i18n.dir()}
    >
      <StageFitText
        as="h2"
        className="guide-title"
        text={data.title ?? t("perfectPairInstructions.title")}
      />
      <ol className="guide-steps">
        {objects.map((object, index) => (
          <li key={object}>
            <div
              className="guide-object"
              data-object={object}
              aria-hidden="true"
            >
              {big && object !== "web" ? (
                <img
                  src={big12Art.props[object === "cup" ? "trophy" : object === "phone" ? "phone" : "microphone"]}
                  width={724}
                  height={724}
                  alt=""
                />
              ) : world && object !== "web" ? (
                <img
                  src={`${AROUND_THE_WORLD_ART_ROOT}/art/${object === "cup" ? "compass-medal" : object === "phone" ? "feature-phone" : object}.webp`}
                  width={620}
                  height={620}
                  alt=""
                />
              ) : throughYears && object !== "web" ? (
                <img
                  src={`${THROUGH_THE_YEARS_ART_ROOT}/art/${object === "cup" ? "trophy" : object}.png`}
                  width={724}
                  height={724}
                  alt=""
                />
              ) : (
                <Illustration object={object} />
              )}
            </div>
            <div className="guide-plaque">
              <StageFitText className="guide-label" text={stepLabels[index]} />
              {quest && (
                <StageFitText
                  className="guide-caption"
                  text={[math.read, math.work, math.submit][index]}
                />
              )}
            </div>
          </li>
        ))}
      </ol>
      {!big && !throughYears && !world && (
        <div className="guide-note">
          <StageFitText
            className="guide-note-text"
            text={quest ? note : t("perfectPairInstructions.polls")}
          />
          {!webOnly && data.dialNumber && (
            <bdi dir="ltr">{data.dialNumber}</bdi>
          )}
        </div>
      )}
    </section>
  )
}
