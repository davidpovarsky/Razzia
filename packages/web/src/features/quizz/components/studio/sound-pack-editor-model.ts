import {
  createDefaultShowTheme,
  applyThemeAudioDefaults,
  resolvePlatformAudioDefaults,
  type AudioExtras,
  type CueId,
  type ResolvedShowTheme,
  type SoundEffectId,
  type SoundtrackSlotId,
  resetThemeSection,
  type SceneConfig,
  type ScopedThemeOverrides,
  type ShowThemeAudioEvent,
  type ShowThemeSelection,
} from "@razzia/extensions/core"
import { resolveTadazzAudioPolicy } from "@razzia/extensions/presentation"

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

/** Recording names, not event/slot names, so a pack change is visible immediately. */
export function soundRecordingName(
  url: string,
  catalog: readonly { url: string; name: string }[] = [],
): string {
  const item = catalog.find((entry) => entry.url === url)

  if (item) {
    return item.name
  }

  const filename = url.split(/[?#]/u)[0].split("/").at(-1) || url
  let decoded = filename

  try {
    decoded = decodeURIComponent(filename)
  } catch {
    /* retain the literal file name */
  }

  if (!url.startsWith("/sounds/") && !url.startsWith("/tadazz-show/")) {
    return decoded
  }

  return decoded
    .replace(/\.(?:mp3|wav|ogg|m4a|aac|flac)$/iu, "")
    .replace(/^(?:tadazz|tzila)-/u, "")
    .replace(/-(?:20\d{6}|[a-f0-9]{10,})$/u, "")
    .replaceAll("-", " ")
    .replace(/\b[a-z]/gu, (letter) => letter.toUpperCase())
}

/** Keep selection in the same semantic phase as native playback. */
export function sceneMusicSlot(scene?: SceneConfig): SoundtrackSlotId {
  return resolveTadazzAudioPolicy({
    extensionPhase: "scene",
    sceneKind: scene?.kind,
    scenePreset: scene && "preset" in scene ? scene.preset : undefined,
  }).slot
}

export function inheritedCardMusic(
  slot: SoundtrackSlotId,
  audio?: AudioExtras,
  theme?: ResolvedShowTheme,
) {
  const resolved = theme
    ? applyThemeAudioDefaults(theme, audio)
    : resolvePlatformAudioDefaults(audio)
  const track = resolved.soundtrack?.[slot]

  if (track?.mode === "mute") {
    return { volume: 0, loop: false }
  }

  if (track?.mode === "media" && track.url) {
    return { url: track.url, volume: track.volume, loop: track.loop }
  }

  const cueIds: Partial<Record<SoundtrackSlotId, CueId>> = {
    openingIntro: "start",
    question: "showQuestion",
    voting: "answersMusic",
    results: "revealResults",
    recap: "revealResults",
    leaderboard: "leaderboard",
    finale: "podium1",
  }
  const cueId = cueIds[slot]
  const cue = cueId ? resolved.cues[cueId] : undefined

  return {
    url: cue?.enabled ? cue.url : undefined,
    volume: cue?.enabled ? cue.volume : 0,
    loop: cue?.loop ?? false,
  }
}

/** Only sound events associated with the selected card, including actual animation presets. */
export function cardEffectGroups(
  kind: "quiz" | "survey" | "scene",
  scene?: SceneConfig,
): { key: string; ids: SoundEffectId[] }[] {
  if (kind !== "scene") {
    return [
      { key: "question", ids: ["story-begin", "story-live-hold"] },
      {
        key: "voting",
        ids: [
          "answer-selected",
          "answer-submitted",
          "timer-start",
          "timer-tick",
          "timer-urgent",
          "timer-final",
          "timer-ended",
          "vote-locked",
        ],
      },
      {
        key: "results",
        ids:
          kind === "survey"
            ? ["survey-reveal", "personal-survey"]
            : ["survey-reveal", "personal-correct", "personal-incorrect"],
      },
    ]
  }

  const preset = scene && "preset" in scene ? scene.preset : undefined
  const group = (ids: SoundEffectId[]) => [{ key: "effects", ids }]

  switch (scene?.kind) {
    case "opening":
      return group([
        "company-ident",
        "tadazz-welcome",
        "opening-portal",
        "opening-logo",
      ])

    case "closing":
      return group([
        "finale-impact",
        "curtains-closed",
        "podium1",
        "podium2",
        "podium3",
      ])

    case "leaderboard":
      return group(["story-progress-update", "podium1", "podium2", "podium3"])

    case "interimResults":
      return group(["survey-reveal", "top-pick-reveal"])

    case "answerRecap":
      return group(["survey-reveal", "top-pick-reveal", "story-assembled"])

    case "countdown":
      return group([
        "timer-start",
        "timer-tick",
        "timer-urgent",
        "timer-final",
        "countdown-ended",
      ])

    case "transition":
      return group(["wipe-covered", "round-launch"])

    case "media":
      return group(["story-begin", "story-live-hold"])

    case "animation":
      if (preset === "company-opening") {
        return group(["company-ident", "tadazz-welcome"])
      }

      if (preset === "grand-opening") {
        return group(["opening-portal", "opening-logo"])
      }

      if (preset === "representative-directory") {
        return group(["directory-loaded"])
      }

      if (preset === "phone-instructions") {
        return group(["phone-ready"])
      }

      if (preset === "connection-readiness") {
        return group(["readiness-grid"])
      }

      if (preset?.includes("story") || preset?.includes("recap")) {
        return group([
          "story-begin",
          "story-progress-update",
          "story-assembled",
          "story-live-hold",
        ])
      }

      if (preset?.includes("finale")) {
        return group(["finale-impact", "curtains-closed"])
      }

      if (preset?.includes("leaderboard") || preset?.includes("tie")) {
        return group(["podium1", "podium2", "podium3"])
      }

      if (["top-pick", "most-chosen", "spotlight"].includes(preset ?? "")) {
        return group(["top-pick-reveal", "survey-reveal"])
      }

      return group(["wipe-covered", "round-launch"])

    default:
      return []
  }
}
