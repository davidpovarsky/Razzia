import {
  createDefaultShowTheme,
  resetThemeSection,
  type SceneConfig,
  type ScopedThemeOverrides,
  type ShowThemeAudioEvent,
  type ShowThemeSelection,
} from "@razzia/extensions/core"

export function sceneSoundEvents(
  kind?: SceneConfig["kind"],
): ShowThemeAudioEvent[] {
  switch (kind) {
    case "opening":
      return ["opening"]

    case "closing":
      return ["closing", "podium1", "podium2", "podium3"]

    case "leaderboard":
      return ["leaderboard"]

    case "interimResults":

    case "answerRecap":
      return ["revealResults"]

    case "media":

    case "animation":

    case "transition":

    case "countdown":
      return ["zzTransition"]

    default:
      return []
  }
}

/** Clear only this theme's matching manual choice on an explicit user edit. */
export function clearCurrentThemeSound(
  scope: ScopedThemeOverrides | undefined,
  selected: ShowThemeSelection | undefined,
  events: readonly ShowThemeAudioEvent[],
): ScopedThemeOverrides | undefined {
  if (!scope) {
    return scope
  }

  const selection = selected ?? createDefaultShowTheme()
  const clear = <
    T extends {
      themeId: string
      themeVersion: string
      overrides: ScopedThemeOverrides["overrides"]
    },
  >(
    value: T,
  ): T =>
    value.themeId === selection.id && value.themeVersion === selection.version
      ? {
          ...value,
          overrides: resetThemeSection(value.overrides, {
            section: "audio",
            slots: [],
            events,
          }),
        }
      : value
  const next = clear(scope)

  return {
    ...next,
    ...(scope.history ? { history: scope.history.map(clear) } : {}),
  }
}
