import { describe, expect, it } from "vitest"
import { orderedSocialProviders } from "./social-login"

describe("device-aware social login choices", () => {
  it("prefers Apple on Apple devices while retaining Google", () => {
    for (const ua of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
      "iPad",
    ]) {
      expect(orderedSocialProviders(["google", "apple"], ua)).toEqual([
        "apple",
        "google",
      ])
    }
  })
  it("prefers Google elsewhere and never invents an unavailable method", () => {
    expect(orderedSocialProviders(["apple", "google"], "Android")).toEqual([
      "google",
      "apple",
    ])
    expect(
      orderedSocialProviders(["apple", "google"], "Windows NT 10.0"),
    ).toEqual(["google", "apple"])
    expect(orderedSocialProviders(["google"], "iPhone")).toEqual(["google"])
    expect(orderedSocialProviders(["apple"], "Android")).toEqual(["apple"])
    expect(
      orderedSocialProviders(["untrusted", "google", "google"], "Android"),
    ).toEqual(["google"])
    expect(orderedSocialProviders(undefined, "iPhone")).toEqual([])
  })
})
