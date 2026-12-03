import type { CueId, SoundtrackSlotId } from "@razzia/extensions/core"
import { isNativeFinaleContentPending } from "../core/platform-opening"

/** Native start ticks own the start effect; the phase still owns its music bed. */
export function resolveNativePhaseAudioCue(
  sceneKind: string,
  cueId?: CueId,
): CueId | undefined {
  return sceneKind === "start" ? undefined : cueId
}

export interface TadazzAudioPolicyInput {
  statusName?: string | null
  extensionPhase?: string | null
  sceneKind?: string | null
  scenePreset?: string | null
  openingActive?: boolean
  presentationLaunch?: unknown
  activeTimelineStep?: unknown
}

export interface TadazzAudioPolicy {
  slot: SoundtrackSlotId
  continuityKey: string
}

/** Every renderer uses these semantic phases, independent of game/template IDs. */
export function normalizeAudioSceneKind(
  kind?: string | null,
): string | null | undefined {
  const aliases: Record<string, string> = {
    answerCards: "question",
    quiz: "question",
    survey: "question",
    voteLocked: "results",
    personalResult: "results",
    interlude: "transition",
  }

  return kind ? (aliases[kind] ?? kind) : kind
}

/** Pure stage-to-music policy; recordings are supplied by the selected sound pack. */
export function resolveTadazzAudioPolicy({
  statusName,
  extensionPhase,
  sceneKind: requestedSceneKind,
  scenePreset,
  openingActive = false,
  presentationLaunch,
  activeTimelineStep,
}: TadazzAudioPolicyInput): TadazzAudioPolicy {
  const sceneKind = normalizeAudioSceneKind(requestedSceneKind)

  if (openingActive) {
    return { slot: "openingIntro", continuityKey: "opening-intro" }
  }

  const preset = scenePreset ?? ""

  if (
    isNativeFinaleContentPending({
      presentationLaunch,
      activeTimelineStep,
      statusName,
    }) ||
    preset.includes("finale") ||
    sceneKind === "closing" ||
    statusName === "FINISHED" ||
    statusName === "SUMMARY" ||
    extensionPhase === "finished"
  ) {
    return { slot: "finale", continuityKey: "finale" }
  }

  if (
    preset.includes("leaderboard") ||
    preset.includes("tie") ||
    sceneKind === "leaderboard"
  ) {
    return { slot: "leaderboard", continuityKey: "leaderboard-tie" }
  }

  if (
    preset.includes("story") ||
    preset.includes("recap") ||
    sceneKind === "answerRecap"
  ) {
    return { slot: "recap", continuityKey: "round-story" }
  }

  if (
    preset.includes("round-one") ||
    preset.includes("round-two") ||
    preset === "interlude" ||
    preset === "z-wipe" ||
    sceneKind === "countdown" ||
    sceneKind === "transition"
  ) {
    return { slot: "roundStart", continuityKey: "round-launch" }
  }

  if (
    preset === "top-pick" ||
    preset === "most-chosen" ||
    preset === "spotlight"
  ) {
    return { slot: "results", continuityKey: "post-results" }
  }

  if (sceneKind === "interimResults") {
    return { slot: "results", continuityKey: "result-reveal" }
  }

  if (
    [
      "representative-directory",
      "phone-instructions",
      "connection-readiness",
      "company-opening",
      "grand-opening",
    ].includes(preset)
  ) {
    return { slot: "lobby", continuityKey: "lobby" }
  }

  if (sceneKind === "animation") {
    return { slot: "roundStart", continuityKey: "round-launch" }
  }

  if (sceneKind === "voting") {
    return { slot: "voting", continuityKey: "voting" }
  }

  if (sceneKind === "question" || sceneKind === "media") {
    return { slot: "question", continuityKey: "question" }
  }

  if (sceneKind === "results") {
    return { slot: "results", continuityKey: "result-reveal" }
  }

  // Authored scenes own their music even when the underlying round status is
  // still SELECT_ANSWER from the preceding question.
  if (extensionPhase === "scene" || sceneKind === "opening") {
    return { slot: "lobby", continuityKey: "lobby" }
  }

  if (extensionPhase === "responses") {
    return { slot: "results", continuityKey: "result-reveal" }
  }

  if (extensionPhase === "answers") {
    return { slot: "voting", continuityKey: "voting" }
  }

  if (statusName === "SHOW_START" || statusName === "SHOW_PREPARED") {
    return { slot: "roundStart", continuityKey: "round-launch" }
  }

  if (
    statusName === "SHOW_RESPONSES" ||
    statusName === "SHOW_RESULT" ||
    sceneKind === "interimResults" ||
    extensionPhase === "responses"
  ) {
    return { slot: "results", continuityKey: "result-reveal" }
  }

  if (statusName === "SELECT_ANSWER" || extensionPhase === "answers") {
    return { slot: "voting", continuityKey: "voting" }
  }

  if (statusName === "SHOW_QUESTION" || extensionPhase === "question") {
    return { slot: "question", continuityKey: "question" }
  }

  if (statusName === "SHOW_LEADERBOARD" || extensionPhase === "leaderboard") {
    return { slot: "leaderboard", continuityKey: "leaderboard-tie" }
  }

  return { slot: "lobby", continuityKey: "lobby" }
}

/** Native status and extension snapshots arrive separately; use one question attempt. */
export function isNativeQuestionAudioReady({
  extensionPhase,
  questionId,
  statusQuestionId,
}: {
  extensionPhase?: string | null
  questionId?: string | null
  statusQuestionId?: string | null
}): boolean {
  // The authoritative epoch still identifies real restarts downstream. This only
  // defers an early native status until its matching question snapshot arrives.
  return (
    extensionPhase === "question" &&
    (!statusQuestionId || statusQuestionId === questionId)
  )
}
