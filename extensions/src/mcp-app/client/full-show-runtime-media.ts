import type { FullShowRuntimeMedia } from "../contracts/runtime-frame.ts"

/** Refreshing an expiring delivery URL must not restart the same verified media. */
export function retainFullShowRuntimeMedia(
  previous: readonly FullShowRuntimeMedia[],
  next: readonly FullShowRuntimeMedia[],
): FullShowRuntimeMedia[] {
  return next.map((media) => {
    const retained = previous.find(
      (candidate) =>
        candidate.key === media.key &&
        candidate.type === media.type &&
        candidate.sha256 &&
        candidate.sha256 === media.sha256,
    )

    if (!retained) {
      return media
    }

    return {
      ...media,
      url: retained.url,
      ...(media.scene && retained.scene
        ? {
            scene: {
              ...media.scene,
              mediaUrl: retained.scene.mediaUrl,
              lottieUrl: retained.scene.lottieUrl,
              overlayAnimations: media.scene.overlayAnimations?.map(
                (overlay, index) => ({
                  ...overlay,
                  assetUrl:
                    retained.scene?.overlayAnimations?.[index]?.assetUrl ??
                    overlay.assetUrl,
                }),
              ),
            },
          }
        : {}),
    }
  })
}
