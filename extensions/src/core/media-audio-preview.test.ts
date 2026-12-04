import { describe, expect, it, vi } from "vitest"
import { createMediaAudioPreview } from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/media-audio-preview"

class TestAudio extends EventTarget {
  src = ""
  preload = ""
  volume = 1
  muted = false
  loop = false
  paused = true
  ended = false
  currentTime = 0
  duration = Number.NaN
  nextPlay: Promise<void> | void = Promise.resolve()
  play = vi.fn(() => {
    this.paused = false

    return this.nextPlay
  })
  pause = vi.fn(() => {
    this.paused = true
  })
  load = vi.fn()
  removeAttribute(name: string) {
    if (name === "src") {
      this.src = ""
    }
  }
  event(name: string) {
    this.dispatchEvent(new Event(name))
  }
}

const deferred = () => {
  let resolve: () => void = () => {
    throw new Error("Promise resolver not initialized")
  }
  let reject: (error: Error) => void = (_error: Error) => {
    throw new Error("Promise rejecter not initialized")
  }
  const promise = new Promise<void>((yes, no) => {
    resolve = yes
    reject = no
  })

  return { promise, resolve, reject }
}
function setup() {
  const audios: TestAudio[] = []
  const changed = vi.fn()
  const controller = createMediaAudioPreview({
    onState: changed,
    createAudio: () => {
      const audio = new TestAudio()
      audios.push(audio)

      return audio as unknown as HTMLAudioElement
    },
  })

  return { controller, audios, changed }
}
describe("one explicit MediaLibrary audition owner", () => {
  it("does not construct or play audio until requested and supports synchronous play", async () => {
    const { controller, audios } = setup()
    expect(audios).toHaveLength(0)
    const pending = controller.play("/media/custom.wav")
    audios[0].nextPlay = undefined
    await pending
    controller.pause()
    await controller.play("/media/custom.wav")
    expect(audios).toHaveLength(1)
    expect(controller.snapshot()).toMatchObject({
      status: "playing",
      url: "/media/custom.wav",
    })
  })
  it("stops and detaches the previous file before a second built-in or uploaded file plays", async () => {
    const { controller, audios } = setup()
    await controller.play("/sounds/builtin.wav", { loop: true })
    await controller.play("/media/uploaded.wav")
    expect(audios[0].paused).toBe(true)
    expect(audios[0].src).toBe("")
    expect(audios[0].load).toHaveBeenCalledOnce()
    expect(audios[1].paused).toBe(false)
    expect(audios[1].loop).toBe(false)
    audios[0].event("ended")
    expect(controller.snapshot().url).toBe("/media/uploaded.wav")
  })
  it("does not resume a paused selection when its pending play promise resolves", async () => {
    const wait = deferred()
    const audio = new TestAudio()
    audio.nextPlay = wait.promise
    const controller = createMediaAudioPreview({
      onState: vi.fn(),
      createAudio: () => audio as unknown as HTMLAudioElement,
    })
    const playing = controller.play("/media/pending.wav")
    controller.pause()
    wait.resolve()
    await playing
    expect(audio.paused).toBe(true)
    expect(controller.snapshot().status).toBe("paused")
  })
  it("ignores a late failure from an older attempt on the same selected file", async () => {
    const { controller, audios } = setup()
    await controller.play("/media/retry.wav")
    controller.pause()
    const first = deferred()
    audios[0].nextPlay = first.promise
    const oldAttempt = controller.play("/media/retry.wav")
    controller.pause()
    audios[0].nextPlay = Promise.resolve()
    await controller.play("/media/retry.wav")
    first.reject(new Error("stale rejection"))
    await oldAttempt
    expect(controller.snapshot().status).toBe("playing")
    expect(audios[0].paused).toBe(false)
    audios[0].event("pause")
    expect(controller.snapshot().status).toBe("playing")
  })
  it("cannot let a superseded promise revive a detached file", async () => {
    const { controller, audios } = setup()
    await controller.play("/media/old.wav")
    controller.pause()
    const wait = deferred()
    audios[0].nextPlay = wait.promise
    const oldPlay = controller.play("/media/old.wav")
    await controller.play("/media/new.wav")
    wait.resolve()
    await oldPlay
    expect(audios[0].paused).toBe(true)
    expect(controller.snapshot()).toMatchObject({
      status: "playing",
      url: "/media/new.wav",
    })
  })
  it("applies bounded volume and mute to current and later selections", async () => {
    const { controller, audios } = setup()
    controller.setVolume(0.25)
    controller.setMuted(true)
    await controller.play("/media/one.wav")
    expect(audios[0].volume).toBe(0.25)
    expect(audios[0].muted).toBe(true)
    controller.setVolume(9)
    controller.setMuted(false)
    expect(audios[0].volume).toBe(1)
    expect(audios[0].muted).toBe(false)
    controller.setVolume(Number.NaN)
    await controller.play("/media/two.wav")
    expect(audios[1].volume).toBe(1)
    controller.setVolume(-1)
    expect(audios[1].volume).toBe(0)
  })
  it("records only actual finite media duration, preserving unknown metadata", async () => {
    const { controller, audios } = setup()
    await controller.play("/media/measured.wav")
    audios[0].duration = Number.POSITIVE_INFINITY
    audios[0].event("loadedmetadata")
    expect(controller.snapshot().durationSeconds).toBeUndefined()
    audios[0].duration = 7.125
    audios[0].currentTime = 1.25
    audios[0].event("loadedmetadata")
    expect(controller.snapshot()).toMatchObject({
      durationSeconds: 7.125,
      currentTime: 1.25,
    })
    await controller.play("/media/unknown.wav")
    expect(controller.snapshot().durationSeconds).toBeUndefined()
  })
  it("keeps playback error visible even when a later pause event arrives", async () => {
    const audio = new TestAudio()
    audio.nextPlay = Promise.reject(
      Object.assign(new Error("gesture"), { name: "NotAllowedError" }),
    )
    const controller = createMediaAudioPreview({
      onState: vi.fn(),
      createAudio: () => audio as unknown as HTMLAudioElement,
    })
    await controller.play("/media/blocked.wav")
    audio.event("pause")
    expect(controller.snapshot()).toMatchObject({
      status: "error",
      error: "blocked",
    })
    audio.nextPlay = Promise.resolve()
    await controller.play("/media/blocked.wav")
    expect(controller.snapshot().status).toBe("playing")
  })
  it("reports unavailable audio construction without an unhandled rejection", async () => {
    const controller = createMediaAudioPreview({
      onState: vi.fn(),
      createAudio: () => {
        throw new Error("no audio device")
      },
    })
    await expect(
      controller.play("/media/no-device.wav"),
    ).resolves.toBeUndefined()
    expect(controller.snapshot()).toMatchObject({
      status: "error",
      error: "unavailable",
    })
  })
  it("releases ended media and resets controls", async () => {
    const { controller, audios } = setup()
    await controller.play("/media/end.wav")
    audios[0].ended = true
    audios[0].event("ended")
    expect(audios[0].src).toBe("")
    expect(controller.snapshot()).toMatchObject({
      url: null,
      status: "idle",
      currentTime: 0,
    })
  })
  it("close/dispose detaches media and rejects all stale callbacks", async () => {
    const { controller, audios, changed } = setup()
    await controller.play("/media/close.wav")
    controller.stop()
    expect(audios[0].src).toBe("")
    await controller.play("/media/unmount.wav")
    controller.dispose()
    const count = changed.mock.calls.length
    audios[1].event("error")
    await controller.play("/media/after-unmount.wav")
    expect(audios).toHaveLength(2)
    expect(audios[1].paused).toBe(true)
    expect(changed.mock.calls).toHaveLength(count)
  })
})
