import type { Page } from "@playwright/test"

export async function observeAdvancingPreviewAudio(
  page: Page,
  expectedUrl: string,
) {
  return page.evaluate(async (url) => {
    const expectedPath = new URL(url, location.href).pathname
    const firstSamples = new Map<
      HTMLMediaElement,
      {
        url: string
        time: number
        volume: number
        sampledAt: number
      }
    >()
    const deadline = performance.now() + 15_000

    while (performance.now() < deadline) {
      const media =
        (
          window as unknown as {
            __qaPreviewAudio?: HTMLMediaElement[]
          }
        ).__qaPreviewAudio ?? []

      for (const audio of media) {
        const source = audio.currentSrc || audio.src

        if (
          !source ||
          new URL(source, location.href).pathname !== expectedPath ||
          audio.paused ||
          audio.muted ||
          audio.readyState < 2 ||
          audio.volume <= 0
        ) {
          firstSamples.delete(audio)

          continue
        }

        const first = firstSamples.get(audio)

        if (!first || first.url !== source) {
          firstSamples.set(audio, {
            url: source,
            time: audio.currentTime,
            volume: audio.volume,
            sampledAt: performance.now(),
          })

          continue
        }

        const looped =
          audio.loop &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0 &&
          first.time - audio.currentTime > audio.duration / 2

        if (audio.currentTime > first.time + 0.04 || looped) {
          return {
            ...first,
            advancedTime: audio.currentTime,
            observedForMs: performance.now() - first.sampledAt,
            readyState: audio.readyState,
            volume: audio.volume,
            looped,
          }
        }
      }

      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
    }

    return null
  }, expectedUrl)
}
