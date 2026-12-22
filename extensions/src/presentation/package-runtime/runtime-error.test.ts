import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { isResizeObserverNotice } from "./runtime-error"

describe("package runtime errors", () => {
  it("does not treat the browser's ResizeObserver notice as a crash", () => {
    for (const message of [
      "ResizeObserver loop completed with undelivered notifications.",
      "ResizeObserver loop limit exceeded",
    ]) {
      expect(isResizeObserverNotice({ message, error: null })).toBe(true)
    }
  })

  it("still reports every real failure", () => {
    expect(
      isResizeObserverNotice({ message: "Script error.", error: null }),
    ).toBe(false)
    expect(
      isResizeObserverNotice({
        message: "ResizeObserver loop limit exceeded",
        error: new Error("thrown by a theme"),
      }),
    ).toBe(false)
  })

  it("guards the window listener of the package SDK", () => {
    const sdk = readFileSync(new URL("./sdk.tsx", import.meta.url), "utf8")
    expect(sdk).toContain('addEventListener("error", onWindowError)')
    expect(sdk).toMatch(/isResizeObserverNotice\(event\)[\s\S]{0,60}return/u)
  })
})
