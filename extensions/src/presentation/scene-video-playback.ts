/** Screen-owned videos use the browser's native loop without restarting the scene. */
export function shouldLoopSceneVideo(
  sceneKind?: string,
  advancesOnMediaEnd = false,
): boolean {
  return (
    !advancesOnMediaEnd &&
    sceneKind !== "opening" &&
    sceneKind !== "closing"
  )
}
