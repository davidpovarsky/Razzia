import { describe, expect, it, vi } from "vitest"
import { bindPreviewDismissal } from "../components/game-preview/preview-dismissal"

describe("editor rehearsal focus", () => {
  it("does not dismiss a rehearsal on window blur or focus; Escape still closes it", () => {
    const target = new EventTarget()
    const close = vi.fn()
    const dispose = bindPreviewDismissal(target, close, false)
    target.dispatchEvent(new Event("blur"))
    target.dispatchEvent(new Event("focus"))
    expect(close).not.toHaveBeenCalled()
    const escape = Object.assign(new Event("keydown", { cancelable: true }), {
      key: "Escape",
    })
    target.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(close).toHaveBeenCalledTimes(1)
    dispose()
    target.dispatchEvent(new Event("blur"))
    expect(close).toHaveBeenCalledTimes(1)
  })
  it("retains blur dismissal for transient gallery previews", () => {
    const target = new EventTarget()
    const close = vi.fn()
    const dispose = bindPreviewDismissal(target, close, true)
    target.dispatchEvent(new Event("blur"))
    expect(close).toHaveBeenCalledWith(false)
    dispose()
    target.dispatchEvent(new Event("blur"))
    expect(close).toHaveBeenCalledTimes(1)
  })
})
