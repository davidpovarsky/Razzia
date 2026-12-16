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
import "./game-instructions.css"

const games = [
  "the-big-12",
  "birthday-spotlight",
  "through-the-years",
  "number-quest",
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
  const math = questSteps(lang)
  const labels = () => {
    if (quest) {
      return [math.think, math.solve, math.score]
    }

    if (lang !== "en") {
      return [
        t("perfectPairInstructions.listen"),
        t("perfectPairInstructions.answer"),
        t("perfectPairInstructions.score"),
      ]
    }

    if (big) {
      return ["Listen", "Press your answer number", "Earn points"]
    }

    return [
      "Listen to the question",
      "Press the number of your answer on your phone",
      "Earn points for correct answers",
    ]
  }
  const stepLabels = labels()
  const objects = quest
    ? ["bulb", "tiles", "quest-cup"]
    : ["microphone", "phone", "cup"]
  const deviceNote = data.teamMode ? math.team : math.classroom
  const note = data.dialNumber ? math.phone : deviceNote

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
              <Illustration object={object} />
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
      <div className="guide-note">
        <StageFitText
          className="guide-note-text"
          text={quest ? note : t("perfectPairInstructions.polls")}
        />
        {data.dialNumber && <bdi dir="ltr">{data.dialNumber}</bdi>}
      </div>
    </section>
  )
}
