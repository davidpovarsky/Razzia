// This models the specified currentTime setter, not a browser compositor:
// with a resolved running start, seeking uses the last sampled timeline time.
// https://www.w3.org/TR/web-animations-1/#setting-the-current-time-of-an-animation
export class SampledTimelineAnimation {
  id = ""
  playState: AnimationPlayState = "running"
  readonly completion = Promise.withResolvers<Animation>()
  readonly effect: { getTiming: () => EffectTiming }
  private start: number | null = null
  private hold: number | null = 0
  private readonly duration: number

  constructor(
    readonly timeline: { currentTime: number | null },
    options: KeyframeAnimationOptions,
  ) {
    this.duration = Number(options.duration) + (options.delay ?? 0)
    this.effect = {
      getTiming: () => ({ ...options, iterations: options.iterations ?? 1 }),
    }
  }

  get startTime() {
    return this.start
  }

  set startTime(value: number | null) {
    this.start = value

    if (value !== null) {
      this.hold = null
      this.playState = "running"
    }
  }

  get currentTime(): number | null {
    if (this.hold !== null) {
      return this.hold
    }

    if (this.start === null || this.timeline.currentTime === null) {
      return null
    }

    return this.timeline.currentTime - this.start
  }

  set currentTime(value: number | null) {
    if (
      value === null ||
      this.playState === "paused" ||
      this.start === null ||
      this.timeline.currentTime === null
    ) {
      this.hold = value

      return
    }

    this.start = this.timeline.currentTime - value
  }

  // A controlled ready frame for initial native pending play. This models
  // the specified ready-time resolution, not a real browser/compositor event.
  resolveInitialPlay() {
    if (
      this.start === null &&
      this.hold !== null &&
      this.playState === "running" &&
      this.timeline.currentTime !== null
    ) {
      this.start = this.timeline.currentTime - this.hold
      this.hold = null
    }
  }

  get finished() {
    return this.completion.promise
  }

  pause() {
    this.hold = this.currentTime
    this.playState = "paused"
  }

  play() {
    if (this.hold !== null && this.timeline.currentTime !== null) {
      this.start = this.timeline.currentTime - this.hold
      this.hold = null
    }

    this.playState = "running"
  }

  cancel() {
    this.playState = "idle"
    this.completion.reject(new Error("Owned synthetic animation cancelled"))
  }

  finish() {
    this.hold = this.duration
    this.playState = "finished"
    this.completion.resolve(this as unknown as Animation)
  }
}
