// This is only a preload hint. The native player always plays the saved scene.
export const atelierOutroUrl =
  "/media/brush-with-chaos-outro-thank-you-x07TCxtL.mp4"

export function isAtelierOutro(scene: {
  kind: string
  title?: string
  mediaUrl?: string
  mediaType?: string
}) {
  if (scene.kind !== "media" || !scene.mediaUrl) {
    return false
  }

  const [path] = scene.mediaUrl.split(/[?#]/u)

  return (
    path === atelierOutroUrl ||
    path === "/media/atelier-curtain-ff0da62a.mp4" ||
    (scene.mediaType === "video" &&
      scene.title?.trim().toLowerCase() === "closing curtain")
  )
}
