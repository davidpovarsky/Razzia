import { AsyncResource } from "node:async_hooks"
import { PasswordWorkBusyError } from "./password-work-error"

export { PasswordWorkBusyError } from "./password-work-error"

/** Backpressure for owner password work; player/JWT sessions never enter it. */
export class PasswordWorkAdmission {
  private active = 0
  private readonly pending: Array<() => void> = []

  private readonly maxActive: number
  private readonly maxQueued: number

  constructor(maxActive = 4, maxQueued = 32) {
    if (
      !Number.isInteger(maxActive) ||
      maxActive < 1 ||
      !Number.isInteger(maxQueued) ||
      maxQueued < 0
    ) {
      throw new Error("Password work admission limits must be bounded integers")
    }

    this.maxActive = maxActive
    this.maxQueued = maxQueued
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (
      this.active >= this.maxActive &&
      this.pending.length >= this.maxQueued
    ) {
      return Promise.reject(new PasswordWorkBusyError())
    }

    const runWork = AsyncResource.bind(work)

    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.active += 1
        void (async () => {
          try {
            resolve(await runWork())
          } catch (error) {
            reject(
              error instanceof Error
                ? error
                : new Error("Password operation failed", { cause: error }),
            )
          } finally {
            this.active -= 1
            this.pending.shift()?.()
          }
        })()
      }

      if (this.active < this.maxActive) {
        start()
      } else {
        // Claim queued work immediately on release so newcomers cannot overtake.
        this.pending.push(start)
      }
    })
  }
}

// Match the usual four-worker crypto pool while bounding retained request work.
// At most eight further batches wait; overload is retryable, not an account cap.
export const passwordWorkAdmission = new PasswordWorkAdmission()
