import { useTranslation } from "react-i18next"
import {
  createDefaultShowTheme,
  showThemeText,
  type ApplicationCompositionPin,
  type ShowThemeSelection,
  type SequenceThemeChoice,
} from "@razzia/extensions/core"
import { useActiveStudioTheme, useStudioEditor } from "./studio-editor-context"
import { StudioSelect } from "./studio-select"
import {
  useAvailableShowThemes,
  useInstalledThemeCatalog,
} from "./installed-theme-catalog"
import { PublishedCompositionSelect } from "@razzia/extensions/presentation"

const identity = (choice?: SequenceThemeChoice) => {
  if (choice === undefined) {
    return "inherit"
  }

  if (choice === "default") {
    return "default"
  }

  return `${choice.id}@${choice.version}`
}

export function StudioCardThemeControls() {
  const { t, i18n } = useTranslation()
  const he = i18n.dir() === "rtl"
  const { selectedTimelineItem, editStudioContent } = useStudioEditor()
  const registry = useInstalledThemeCatalog()
  const available = useAvailableShowThemes()
  const selected = useActiveStudioTheme() ?? createDefaultShowTheme()
  const definition = registry.get(selected.id, selected.version)
  const name = definition
    ? showThemeText(definition, definition.nameKey, i18n.language, (key) =>
        t(key),
      )
    : selected.id

  if (!selectedTimelineItem) {
    return null
  }

  const assignment = selectedTimelineItem.themeAssignment
  const definitions = [...available]
  // Keep a saved older version visible and selectable.
  for (const choice of [assignment?.round, assignment?.card]) {
    if (
      choice &&
      choice !== "default" &&
      !definitions.some(
        (theme) => theme.id === choice.id && theme.version === choice.version,
      )
    ) {
      const saved = registry.get(choice.id, choice.version)

      if (saved) {
        definitions.push(saved)
      }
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
  const assign = (
    scope: "round" | "card",
    choice: SequenceThemeChoice | undefined,
  ) => {
    editStudioContent((draft) => {
      if (draft.extras.schemaVersion !== 2) {
        return
      }

      const card = draft.extras.timeline.find(
        (entry) => entry.id === selectedTimelineItem.id,
      )

      if (!card) {
        return
      }

      const next = { ...card.themeAssignment, [scope]: choice }
      card.themeAssignment =
        next.round === undefined && next.card === undefined ? undefined : next
    })
  }
  const publication = (
    scope: "round" | "card",
    value: {
      pin: ApplicationCompositionPin
      selection: ShowThemeSelection
    } | null,
  ) =>
    assign(
      scope,
      value
        ? {
            id: value.selection.id,
            version: value.selection.version,
            composition: value.pin,
          }
        : undefined,
    )
  const pinned = (scope: "round" | "card") => {
    const choice = assignment?.[scope]

    return choice && choice !== "default" ? choice.composition : undefined
  }
  const update = (scope: "round" | "card", value: string) => {
    const pin = definitions.find((theme) => identity(theme) === value)
    let choice: SequenceThemeChoice | undefined = undefined

    if (value !== "inherit") {
      if (value === "default") {
        choice = "default"
      } else if (pin) {
        choice = { id: pin.id, version: pin.version }
      }
    }

    if (value !== "inherit" && choice === undefined) {
      return
    }

    assign(scope, choice)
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
        <PublishedCompositionSelect
          hideWhenEmpty
          pin={pinned("round")}
          onSelect={(value) => publication("round", value)}
        />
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
        <PublishedCompositionSelect
          hideWhenEmpty
          pin={pinned("card")}
          onSelect={(value) => publication("card", value)}
        />
        <p className="text-muted-foreground text-xs">
          {he
            ? "בחרו ערכה בתחילת כל סיבוב. המשתתפים והניקוד נשארים באותו משחק."
            : "Choose a theme on the first screen of each round. Players and scores stay in the same game."}
        </p>
      </div>
    </details>
  )
}
