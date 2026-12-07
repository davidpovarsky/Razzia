import { useTranslation } from "react-i18next"
import {
  createDefaultShowTheme,
  showThemeRegistry,
  showThemeText,
  supportsThemeSequence,
  type SequenceThemeChoice,
} from "@razzia/extensions/core"
import { useActiveStudioTheme, useStudioEditor } from "./studio-editor-context"
import { StudioSelect } from "./studio-select"

const identity = (choice?: SequenceThemeChoice) =>
  choice === undefined
    ? "inherit"
    : choice === "default"
      ? "default"
      : `${choice.id}@${choice.version}`

export function StudioCardThemeControls() {
  const { t, i18n } = useTranslation()
  const he = i18n.dir() === "rtl"
  const { defaults, selectedTimelineItem, editStudioContent } =
    useStudioEditor()
  const selected = useActiveStudioTheme() ?? createDefaultShowTheme()
  const definition = showThemeRegistry.get(selected.id, selected.version)
  const name = definition
    ? showThemeText(definition, definition.nameKey, i18n.language, (key) =>
        t(key),
      )
    : selected.id
  if (!selectedTimelineItem || !supportsThemeSequence(defaults)) return null

  const assignment = selectedTimelineItem.themeAssignment
  const definitions = showThemeRegistry
    .listLatest()
    .filter((theme) => theme.kind !== "sandboxed-react")
  // Keep a saved older version visible and selectable.
  for (const choice of [assignment?.round, assignment?.card]) {
    if (
      choice &&
      choice !== "default" &&
      !definitions.some(
        (theme) => theme.id === choice.id && theme.version === choice.version,
      )
    ) {
      const saved = showThemeRegistry.get(choice.id, choice.version)
      if (saved && saved.kind !== "sandboxed-react") definitions.push(saved)
    }
  }
  const options = [
    {
      value: "default",
      label: he ? "ערכת ברירת המחדל של המשחק" : "Game default theme",
    },
    ...definitions.map((theme) => ({
      value: identity(theme),
      label:
        showThemeText(theme, theme.nameKey, i18n.language, (key) => t(key)) +
        (definitions.some(
          (other) => other.id === theme.id && other.version !== theme.version,
        )
          ? ` · ${theme.version}`
          : ""),
    })),
  ]
  const update = (scope: "round" | "card", value: string) => {
    const pin = definitions.find((theme) => identity(theme) === value)
    const choice =
      value === "inherit"
        ? undefined
        : value === "default"
          ? "default"
          : pin
            ? { id: pin.id, version: pin.version }
            : undefined
    if (value !== "inherit" && choice === undefined) return
    editStudioContent((draft) => {
      if (draft.extras.schemaVersion !== 2) return
      const card = draft.extras.timeline.find(
        (entry) => entry.id === selectedTimelineItem.id,
      )
      if (!card) return
      const next = { ...card.themeAssignment, [scope]: choice }
      card.themeAssignment =
        next.round === undefined && next.card === undefined ? undefined : next
    })
  }
  return (
    <details
      className="studio-card-theme-fields"
      data-testid="studio-card-theme-fields"
    >
      <summary>
        {he ? "עיצוב המסך" : "Screen theme"} · {name}
      </summary>
      <div className="grid gap-2 pt-2">
        <label className="grid gap-1 text-sm">
          <span>
            {he ? "ערכה מכאן ועד הסיבוב הבא" : "Theme from this screen onward"}
          </span>
          <StudioSelect
            value={identity(assignment?.round)}
            onChange={(value) => update("round", value)}
            items={[
              {
                value: "inherit",
                label: he ? "המשך הסיבוב הקיים" : "Continue current round",
              },
              ...options,
            ]}
            ariaLabel={he ? "ערכת הסיבוב" : "Round theme"}
            dataTestId="studio-round-theme"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span>{he ? "שקופית זו בלבד" : "This screen only"}</span>
          <StudioSelect
            value={identity(assignment?.card)}
            onChange={(value) => update("card", value)}
            items={[
              {
                value: "inherit",
                label: he ? "ירושה מהסיבוב" : "Inherit from round",
              },
              ...options,
            ]}
            ariaLabel={he ? "ערכת השקופית" : "Screen theme"}
            dataTestId="studio-screen-theme"
          />
        </label>
        <p className="text-muted-foreground text-xs">
          {he
            ? "בחרו ערכה בתחילת כל סיבוב. המשתתפים והניקוד נשארים באותו משחק."
            : "Choose a theme on the first screen of each round. Players and scores stay in the same game."}
        </p>
      </div>
    </details>
  )
}
