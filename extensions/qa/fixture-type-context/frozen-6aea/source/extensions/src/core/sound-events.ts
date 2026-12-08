import type { CueId } from "./constants"

/** Stable engine event IDs shared by sound packs, authoring, and runtime playback. */
export const SOUND_EFFECT_IDS = [
  "answer-selected",
  "answer-submitted",
  "timer-start",
  "timer-tick",
  "timer-urgent",
  "timer-final",
  "timer-ended",
  "vote-locked",
  "countdown-ended",
  "survey-reveal",
  "top-pick-reveal",
  "story-begin",
  "wipe-covered",
  "company-ident",
  "tadazz-welcome",
  "opening-portal",
  "opening-logo",
  "directory-loaded",
  "phone-ready",
  "readiness-grid",
  "round-launch",
  "story-progress-update",
  "story-assembled",
  "story-live-hold",
  "finale-impact",
  "curtains-closed",
  "podium1",
  "podium2",
  "podium3",
  "personal-correct",
  "personal-incorrect",
  "personal-survey",
] as const

export type SoundEffectId = (typeof SOUND_EFFECT_IDS)[number]

/** Only events sharing an authored phase cue inherit that cue's explicit override. */
export const SOUND_EFFECT_CUE_IDS: Readonly<
  Partial<Record<SoundEffectId, CueId>>
> = {
  "answer-submitted": "answerPressed",
  "timer-start": "start",
  "vote-locked": "revealResults",
  "countdown-ended": "revealResults",
  "survey-reveal": "revealResults",
  "top-pick-reveal": "revealResults",
  "story-begin": "showQuestion",
  "wipe-covered": "showQuestion",
  "company-ident": "showQuestion",
  "tadazz-welcome": "showQuestion",
  "opening-portal": "showQuestion",
  "opening-logo": "showQuestion",
  "round-launch": "showQuestion",
  "story-assembled": "revealResults",
  "story-live-hold": "showQuestion",
  "finale-impact": "podium1",
  "curtains-closed": "showQuestion",
  podium1: "podium1",
  podium2: "podium2",
  podium3: "podium3",
  "personal-correct": "answerPressed",
}
