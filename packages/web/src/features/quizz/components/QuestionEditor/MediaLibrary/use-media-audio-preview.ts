import { useEffect, useMemo, useRef, useState } from "react"
import {
  createMediaAudioPreview,
  initialMediaAudioPreviewState,
} from "./media-audio-preview"

export function useMediaAudioPreview(
  open: boolean,
  onDuration: (url: string, duration: number) => void,
) {
  const [state, setState] = useState(initialMediaAudioPreviewState)
  const ref = useRef<ReturnType<typeof createMediaAudioPreview> | null>(null)

  useEffect(() => {
    const controller = createMediaAudioPreview({
      onState: (next) => {
        setState(next)

        if (next.url && next.durationSeconds !== undefined) {
          onDuration(next.url, next.durationSeconds)
        }
      },
    })
    ref.current = controller

    return () => {
      ref.current = null
      controller.dispose()
    }
  }, [onDuration])
  useEffect(() => {
    if (!open) {
      ref.current?.stop()
    }
  }, [open])

  const controls = useMemo(
    () => ({
      play: (url: string, options?: { loop?: boolean }) =>
        ref.current?.play(url, options),
      pause: () => ref.current?.pause(),
      stop: () => ref.current?.stop(),
      setVolume: (volume: number) => ref.current?.setVolume(volume),
      setMuted: (muted: boolean) => ref.current?.setMuted(muted),
    }),
    [],
  )

  return { ...controls, state }
}
