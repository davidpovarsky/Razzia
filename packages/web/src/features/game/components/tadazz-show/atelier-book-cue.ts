import type { ShowScene } from "@razzia/extensions/presentation"

// The opening sound lasts 5.652 s. The later 9.6 s scene continues narration
// and closes the book. It must never trigger a second opening.
export function atelierBookCue({
  themeId,
  gameId,
  scene,
  role,
  now,
  previous,
}: {
  themeId: string
  gameId: string
  scene: ShowScene
  role: string
  now: number
  previous?: string
}) {
  if (
    themeId !== "yhs-atelier" ||
    role === "player" ||
    scene.kind !== "scene" ||
    scene.paused ||
    scene.scene.kind !== "animation" ||
    scene.scene.preset !== "story-live" ||
    scene.scene.durationMs === 9600 ||
    (scene.elapsedMs ?? 0) >= 5652 ||
    (scene.startedAt !== undefined && now - scene.startedAt >= 5652)
  ) {
    return undefined
  }

  // Epoch and start time may change on resume. The authored step does not.
  const name = "story-reveal-track"
  const identity = [
    gameId,
    scene.stepIndex,
    scene.scene.id,
    scene.scene.round,
    name,
  ].join(":")

  return previous === identity ? undefined : { name, identity }
}
