export const RECORDED_NATIVE_HOLD = 1059.9999999999986

export const AUTHORITATIVE_HOLD = 1060

export class SyntheticAnimation {
  id = ""
  playState: AnimationPlayState = "running"
  startTime: number | null = 0
  readonly timeline = { currentTime: 0 }
  readonly completion = Promise.withResolvers<Animation>()
  readonly effect: { getTiming: () => EffectTiming }
  private value = 0
  private readonly duration: number
  private readonly approximate1060: boolean

  constructor(options: KeyframeAnimationOptions, approximate1060: boolean) {
    this.duration = Number(options.duration ?? 0) + (options.delay ?? 0)
    this.approximate1060 = approximate1060
    this.effect = {
      getTiming: () => ({ ...options, iterations: options.iterations ?? 1 }),
    }
  }

  get currentTime() {
    return this.value
  }

  set currentTime(value: number) {
    this.value =
      this.approximate1060 && value === AUTHORITATIVE_HOLD
        ? RECORDED_NATIVE_HOLD
        : value
  }

  get finished() {
    return this.completion.promise
  }

  pause() {
    this.playState = "paused"
  }

  play() {
    this.playState = "running"
  }

  cancel() {
    this.playState = "idle"
    this.completion.reject(new Error("Synthetic animation cancelled"))
  }

  finish() {
    this.currentTime = this.duration
    this.playState = "finished"
    this.completion.resolve(this as unknown as Animation)
  }
}
