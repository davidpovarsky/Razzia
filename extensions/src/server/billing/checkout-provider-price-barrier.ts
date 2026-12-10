function uninitializedRelease(): never {
  throw new Error("Uninitialized release barrier")
}

function uninitializedEntry(): never {
  throw new Error("Uninitialized entry barrier")
}

export class PriceBarrier {
  private releaseWait: () => void = uninitializedRelease
  private notifyEntry: () => void = uninitializedEntry
  private readonly released = new Promise<void>((resolve) => {
    this.releaseWait = resolve
  })
  readonly entered = new Promise<void>((resolve) => {
    this.notifyEntry = resolve
  })

  async wait() {
    this.notifyEntry()
    await this.released
  }

  release() {
    this.releaseWait()
  }
}
