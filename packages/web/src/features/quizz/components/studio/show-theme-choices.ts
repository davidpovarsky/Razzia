import type {
  ShowThemeDefinition,
  ShowThemeRegistry,
  ShowThemeSelection,
} from "@razzia/extensions/core"

export interface ShowThemeVersionChoice {
  definition: ShowThemeDefinition
  selection: ShowThemeSelection
}

export interface ShowThemeFamilyChoice {
  id: string
  versions: ShowThemeVersionChoice[]
  preferred: ShowThemeVersionChoice
}

/** Keep fresh offers curated; retain only exact pins known to this account's registry. */
export function showThemeFamilyChoices({
  registry,
  available,
  selected,
  history = [],
}: {
  registry: ShowThemeRegistry
  available: readonly ShowThemeDefinition[]
  selected: ShowThemeSelection
  history?: readonly ShowThemeSelection[]
}): ShowThemeFamilyChoice[] {
  const families = new Map<string, ShowThemeFamilyChoice>()
  const add = (selection: ShowThemeSelection, retained: boolean) => {
    const definition = registry.get(selection.id, selection.version)

    if (!definition) {
      return
    }

    const choice = { definition, selection }
    const family: ShowThemeFamilyChoice = families.get(definition.id) ?? {
      id: definition.id,
      versions: [],
      preferred: choice,
    }
    const previousIndex = family.versions.findIndex(
      (value) => value.definition.version === definition.version,
    )

    if (previousIndex < 0) {
      family.versions.push(choice)
    } else if (retained) {
      family.versions[previousIndex] = choice
    }

    if (retained) {
      family.preferred = choice
    }

    families.set(definition.id, family)
  }

  for (const definition of available) {
    add(
      { id: definition.id, version: definition.version, overrides: {} },
      false,
    )
  }

  // History is oldest first. The last exact saved pin wins, then the current selection.
  for (const selection of history) {
    add(selection, true)
  }

  add(selected, true)

  return [...families.values()]
}
