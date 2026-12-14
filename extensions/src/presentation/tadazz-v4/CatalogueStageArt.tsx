import { MathsArt, OfficeArt, OriginalTrophy } from "./catalogue-artwork.js"
import { numberQuestCoverArt } from "../../core/show-themes/number-quest-cover-art"
import officeArt from "../../core/show-themes/office-art.json" with { type: "json" }
import styles from "./catalogue-stage-art.css?inline"

export function CatalogueArt({
  theme,
  slot,
  scene,
}: {
  theme: string
  slot: string
  scene: string
}) {
  const phase = cataloguePhase(scene, slot)

  return (
    <>
      <style>{styles}</style>
      <div
        className="catalogue-native-art"
        data-art-phase={phase}
        aria-hidden="true"
      >
        {theme === "number-quest" ? (
          <MathsArt scene={phase} />
        ) : (
          <OfficeArt scene={phase} />
        )}
      </div>
    </>
  )
}

export function CatalogueOpening({
  id,
  title,
  subtitle,
}: {
  id: string
  title?: string
  subtitle?: string
}) {
  if (id === "around-the-world" || id === "time-travellers") {
    const globe = id === "around-the-world"

    return (
      <div className="catalogue-native-opening" data-identity={id}>
        <style>{styles}</style>
        <img
          src={officeArt.find((a) => a.name === `${id}-original`)?.url}
          alt={globe ? "" : "Time Travellers"}
        />
        {(globe || (title && title !== "Time Travellers")) && (
          <strong data-studio-element="title" dir="auto">
            {title || (globe ? "Around the World" : "Time Travellers")}
          </strong>
        )}
        {subtitle && subtitle !== "Choose your answer. Share the moment." && (
          <span data-studio-element="subtitle" dir="auto">
            {subtitle}
          </span>
        )}
      </div>
    )
  }

  const quest = id === "number-quest"
  const label = title?.trim()
  const original = quest
    ? /^number quest$/i.test(label ?? "")
    : /^(staff party|staff party — out of office!|out of office — staff party)$/i.test(
        label ?? "",
      )

  return (
    <div className="catalogue-native-opening" data-identity={id}>
      <style>{styles}</style>
      <img
        data-studio-element="artwork"
        src={
          quest
            ? numberQuestCoverArt.url
            : officeArt.find((a) => a.name === "staff-party-poster")?.url
        }
        alt={quest ? "Number Quest" : "Staff Party — Out of Office!"}
      />
      {quest && (
        <div className="quest-floaters" aria-hidden="true">
          <b>3</b>
          <b>÷</b>
          <b>9</b>
        </div>
      )}
      {label && !original && (
        <strong data-studio-element="title" dir="auto">
          {label}
        </strong>
      )}
      {subtitle && subtitle !== "Choose your answer. Share the moment." && (
        <span data-studio-element="subtitle" dir="auto">
          {subtitle}
        </span>
      )}
    </div>
  )
}

export function QuestBlocks({ title }: { title?: string }) {
  const tiles = questTiles(title ?? "")

  return (
    <div className="quest-blocks" aria-hidden="true" dir="ltr">
      {tiles.map((tile) => (
        <b key={tile}>{tile}</b>
      ))}
      <em>×</em>
      <em>+</em>
    </div>
  )
}

export function QuestPrize() {
  return (
    <div className="quest-prize" aria-hidden="true">
      <OriginalTrophy />
    </div>
  )
}

function cataloguePhase(scene: string, slot: string) {
  if (scene === "winner" || scene === "grand-finale") {
    return "winner"
  }

  switch (slot) {
    case "firstPaint":
      return "opening"

    case "resultsReveal":
      return "results"

    case "question":

    case "voting":
      return "question"

    case "opening":

    case "leaderboard":

    case "lobby":

    case "closing":
      return slot

    default:
      return "round"
  }
}
function questTiles(title: string) {
  if (/shape/i.test(title)) {
    return ["△", "○", "□"]
  }

  if (/whole|fraction/i.test(title)) {
    return ["¼", "½", "¾"]
  }

  if (/code/i.test(title)) {
    return ["?", "=", "7"]
  }

  if (/power/i.test(title)) {
    return ["2", "4", "8"]
  }

  return ["1", "2", "3"]
}
