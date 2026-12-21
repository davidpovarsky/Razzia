import {
  resolveSceneOverlayAnimations,
  type CinematicOverlayAnimation,
  type SceneConfig,
} from "@razzia/extensions/core"

/** Patch the current saved scene, not an earlier render's overlay snapshot. */
export function studioOverlayPatch(
  scene: SceneConfig,
  overlayId: string,
  patch: Partial<CinematicOverlayAnimation>,
): Partial<SceneConfig> {
  const overlays = resolveSceneOverlayAnimations(scene)

  if (!overlays.some((overlay) => overlay.id === overlayId)) {
    return {}
  }

  return {
    overlayAnimations: overlays.map((overlay) =>
      overlay.id === overlayId ? { ...overlay, ...patch } : overlay,
    ),
  }
}

/** Convert the numeric percent field to the existing bounded opacity value. */
export function overlayOpacityFromPercent(percent: number): number {
  const value = Number.isFinite(percent) ? percent : 100
  const boundedPercent = Math.max(0, Math.min(100, value))

  return Number((boundedPercent / 100).toFixed(2))
}
