// Host-only, current-phase audio projection. Never transport a pack or another phase.
import { applyThemeAudioDefaults } from "../../core/show-themes/audio.ts"
import { CLASSIC_SOUND_PACK } from "../../core/sound-packs.ts"
import type { AudioExtras } from "../../core/quiz-extras.ts"
import type { CueId, SoundtrackSlotId } from "../../core/constants.ts"
import type { SoundEffectId } from "../../core/sound-events.ts"
import {
  resolveEffectiveAudioCue,
  type CardAudioOverrides,
} from "../../core/card-appearance.ts"
import type { SceneAudio } from "../../core/studio-timeline-schema.ts"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve.ts"
import { resolveGameAudioEffect } from "../../presentation/game-audio-effects.ts"
import { resolveTadazzAudioPolicy } from "../../presentation/tadazz-audio-policy.ts"
import {
  fullShowAudioV3Schema,
  type FullShowFrameV3,
} from "../contracts/full-show-frame.ts"

const cueBySlot: Partial<Record<SoundtrackSlotId, CueId>> = {
  openingIntro: "start",
  question: "showQuestion",
  voting: "answersMusic",
  results: "revealResults",
  recap: "revealResults",
  leaderboard: "leaderboard",
  finale: "podium1",
}
const effectsBySlot: Record<SoundtrackSlotId, SoundEffectId[]> = {
  openingIntro: [
    "company-ident",
    "tadazz-welcome",
    "opening-portal",
    "opening-logo",
  ],
  lobby: [
    "directory-loaded",
    "phone-ready",
    "readiness-grid",
    "story-progress-update",
  ],
  roundStart: [
    "timer-start",
    "countdown-ended",
    "round-launch",
    "wipe-covered",
  ],
  question: ["story-begin", "story-live-hold"],
  voting: [
    "timer-start",
    "timer-tick",
    "timer-urgent",
    "timer-final",
    "timer-ended",
    "vote-locked",
  ],
  results: ["survey-reveal", "top-pick-reveal", "vote-locked"],
  recap: ["survey-reveal", "top-pick-reveal", "story-assembled"],
  leaderboard: ["story-progress-update", "podium1", "podium2", "podium3"],
  finale: ["finale-impact", "curtains-closed", "podium1", "podium2", "podium3"],
}
const platformUrls = new Set(
  [
    ...Object.values(CLASSIC_SOUND_PACK.cues),
    ...Object.values(CLASSIC_SOUND_PACK.soundtrack),
    ...Object.values(CLASSIC_SOUND_PACK.effects),
  ].flatMap((setting) => (setting.url ? [setting.url] : [])),
)

export function projectFullShowAudioV3({
  sceneKind,
  scenePreset,
  audio,
  cardAudioCues,
  sceneAudio,
  theme,
  admitAudio,
}: {
  sceneKind: string
  scenePreset?: string
  audio?: AudioExtras
  cardAudioCues?: CardAudioOverrides
  sceneAudio?: SceneAudio
  theme: ResolvedShowTheme
  /** Validate custom current URLs against the host's existing asset authority. */
  admitAudio: (url: string) => void
}): NonNullable<FullShowFrameV3["presentation"]["audio"]> {
  const audioPolicy = resolveTadazzAudioPolicy({
    sceneKind,
    scenePreset,
    openingActive: sceneKind === "opening",
  })
  const resolvedAudio = applyThemeAudioDefaults(theme, audio)
  const cueId = cueBySlot[audioPolicy.slot]
  const currentCue = cueId
    ? resolveEffectiveAudioCue({
        cueId,
        cardAudioCues,
        sceneAudio: audioPolicy.slot === "voting" ? undefined : sceneAudio,
        globalAudio: resolvedAudio,
        defaultUrl: CLASSIC_SOUND_PACK.cues[cueId].url ?? "",
      })
    : undefined
  let track = resolvedAudio.soundtrack?.[audioPolicy.slot]
  const cardCue =
    cueId === "showQuestion" ||
    cueId === "answersMusic" ||
    cueId === "revealResults"
      ? cardAudioCues?.[cueId]
      : undefined
  const specific =
    sceneAudio ?? (cardCue?.mode !== "inherit" ? cardCue : undefined)

  if (specific?.mode === "mute") {
    track = {
      mode: "mute",
      volume: 0,
      loop: false,
      fadeMs: 400,
      startOffsetSeconds: 0,
    }
  } else if (specific?.mode === "custom" && specific.url) {
    track = {
      mode: "media",
      url: specific.url,
      volume: specific.volume,
      loop: specific.loop ?? false,
      fadeMs: 400,
      startOffsetSeconds: 0,
    }
  }

  const effects = Object.fromEntries(
    effectsBySlot[audioPolicy.slot].map((name) => {
      const effect = resolveGameAudioEffect({
        name,
        audio,
        cardAudioCues,
        sceneEffects: sceneAudio?.effects,
        theme,
      })

      return [
        name,
        {
          mode: effect?.url ? "custom" : "mute",
          ...(effect?.url ? { url: effect.url } : {}),
          volume: effect?.volume ?? 0,
          loop: false,
        },
      ]
    }),
  )
  const projectedAudio = {
    slot: audioPolicy.slot,
    ...(cueId && currentCue
      ? {
          cueId,
          cue: {
            source: "media",
            url: currentCue.url ?? CLASSIC_SOUND_PACK.cues[cueId].url,
            enabled: currentCue.shouldPlay,
            volume: currentCue.volume,
            loop: currentCue.loop,
          },
        }
      : {}),
    ...(track ? { soundtrack: { ...track } } : {}),
    effects,
  }
  for (const setting of [
    projectedAudio.cue,
    projectedAudio.soundtrack,
    ...Object.values(effects),
  ]) {
    if (!setting?.url) {
      continue
    }

    // These immutable engine assets are byte-pinned by the host manifest.
    if (!platformUrls.has(setting.url)) {
      // Native manifests use repository-relative audio URLs, while the reviewed
      // MCP asset authority uses canonical public URLs. Normalize only a URL
      // declared by this exact native theme; the same family/hash/byte checks
      // still decide admission. Every projected setting above is a fresh copy.
      if (
        setting.url.startsWith("/") &&
        theme.definition.assets.some(
          (asset) => asset.kind === "audio" && asset.url === setting.url,
        )
      ) {
        setting.url = `https://tadazz.com${setting.url}`
      }

      admitAudio(setting.url)
    }
  }

  // Optional source fields must not introduce undefined into canonical JSON.
  return fullShowAudioV3Schema.parse(JSON.parse(JSON.stringify(projectedAudio)))
}
