export interface MediaAudioPreviewState {
  url: string | null
  status: "idle" | "loading" | "playing" | "paused" | "error"
  volume: number
  muted: boolean
  currentTime: number
  durationSeconds?: number
  error?: "blocked" | "unavailable"
}

export const initialMediaAudioPreviewState = (): MediaAudioPreviewState => ({
  url: null,
  status: "idle",
  volume: 0.7,
  muted: false,
  currentTime: 0,
})

/** One audition owner for uploaded and built-in files; playback requires a gesture. */
export function createMediaAudioPreview({
  onState,
  createAudio = () => new Audio(),
}: {
  onState: (state: MediaAudioPreviewState) => void
  createAudio?: () => HTMLAudioElement
}) {
  let state = initialMediaAudioPreviewState()
  let current: { audio: HTMLAudioElement; abort: AbortController } | null = null
  let intentPlaying = false
  let playIntent = 0
  let disposed = false
  const publish = (patch: Partial<MediaAudioPreviewState>) => {
    state = { ...state, ...patch }

    if (!disposed) {
      onState({ ...state })
    }
  }
  const release = () => {
    const owned = current
    current = null
    intentPlaying = false
    playIntent += 1

    if (!owned) {
      return
    }

    owned.abort.abort()
    owned.audio.pause()
    owned.audio.removeAttribute("src")
    owned.audio.load()
  }
  const stop = () => {
    release()
    publish({
      url: null,
      status: "idle",
      currentTime: 0,
      durationSeconds: undefined,
      error: undefined,
    })
  }
  const play = async (
    url: string,
    { loop = false }: { loop?: boolean } = {},
  ) => {
    if (disposed || !url) {
      return
    }

    if (!current || state.url !== url) {
      release()

      try {
        const audio = createAudio()
        const owned = { audio, abort: new AbortController() }
        current = owned
        audio.preload = "metadata"
        audio.src = url
        audio.volume = state.volume
        audio.muted = state.muted
        audio.loop = loop
        const active = () => !disposed && current === owned
        const updateTime = () => {
          if (!active()) {
            return
          }

          const { duration } = audio
          publish({
            currentTime: Number.isFinite(audio.currentTime)
              ? audio.currentTime
              : 0,
            ...(Number.isFinite(duration) && duration > 0 && duration <= 86400
              ? { durationSeconds: duration }
              : {}),
          })
        }
        const listen = (
          event: keyof HTMLMediaElementEventMap,
          handler: () => void,
        ) =>
          audio.addEventListener(event, handler, { signal: owned.abort.signal })
        listen("loadedmetadata", updateTime)
        listen("durationchange", updateTime)
        listen("timeupdate", updateTime)
        listen("playing", () => {
          if (!active()) {
            return
          }

          if (!intentPlaying) {
            audio.pause()

            return
          }

          publish({ status: "playing", error: undefined })
        })
        listen("waiting", () => {
          if (active() && intentPlaying) {
            publish({ status: "loading" })
          }
        })
        listen("pause", () => {
          if (
            active() &&
            audio.paused &&
            !audio.ended &&
            state.status !== "error"
          ) {
            intentPlaying = false
            playIntent += 1
            publish({ status: "paused" })
          }
        })
        listen("ended", () => {
          if (active()) {
            stop()
          }
        })
        listen("error", () => {
          if (!active()) {
            return
          }

          intentPlaying = false
          playIntent += 1
          audio.pause()
          publish({ status: "error", error: "unavailable" })
        })
        publish({
          url,
          status: "loading",
          currentTime: 0,
          durationSeconds: undefined,
          error: undefined,
        })
      } catch {
        release()
        publish({
          url,
          status: "error",
          error: "unavailable",
          currentTime: 0,
          durationSeconds: undefined,
        })

        return
      }
    }

    const owned = current
    playIntent += 1
    const attempt = playIntent
    intentPlaying = true
    owned.audio.loop = loop
    publish({ status: "loading", error: undefined })

    try {
      await Promise.resolve(owned.audio.play())

      if (current !== owned) {
        owned.audio.pause()

        return
      }

      if (attempt !== playIntent) {
        return
      }

      publish({ status: "playing", error: undefined })
    } catch (error) {
      if (current !== owned || attempt !== playIntent) {
        return
      }

      intentPlaying = false
      owned.audio.pause()
      publish({
        status: "error",
        error:
          error instanceof Error && error.name === "NotAllowedError"
            ? "blocked"
            : "unavailable",
      })
    }
  }

  return {
    snapshot: () => ({ ...state }),
    play,
    pause() {
      intentPlaying = false
      playIntent += 1
      current?.audio.pause()

      if (current) {
        publish({ status: "paused" })
      }
    },
    stop,
    setVolume(volume: number) {
      if (!Number.isFinite(volume)) {
        return
      }

      const bounded = Math.min(1, Math.max(0, volume))

      if (current) {
        current.audio.volume = bounded
      }

      publish({ volume: bounded })
    },
    setMuted(muted: boolean) {
      if (current) {
        current.audio.muted = muted
      }

      publish({ muted })
    },
    dispose() {
      disposed = true
      release()
    },
  }
}
