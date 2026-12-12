import { describe, expect, it } from "vitest"
import { activityMetadataSchemas } from "@razzia/common/validators/activity"
import {
  bindActivePreviewErrorContext,
  browserErrorMetadata,
  browserExceptionKind,
  previewFailureMetadata,
} from "./browser-error-metadata"

describe("privacy-safe browser error observations", () => {
  it("separates JS exceptions and unhandled rejections without raw content", () => {
    const privateText = "private-game-title-and-credential"
    const js = browserErrorMetadata("studio", {
      type: "error",
      error: new TypeError(privateText),
      message: privateText,
      filename: privateText,
    } as unknown as Event)
    const promise = browserErrorMetadata("studio", {
      type: "unhandledrejection",
      reason: { name: "NotAllowedError", message: privateText },
    } as unknown as Event)
    expect(js).toMatchObject({
      errorKind: "javascript_error",
      exceptionKind: "type_error",
    })
    expect(promise).toMatchObject({
      errorKind: "promise_rejection",
      exceptionKind: "not_allowed",
      reasonCode: "forbidden",
    })
    expect(JSON.stringify([js, promise])).not.toContain(privateText)
    expect(activityMetadataSchemas["error.client"].safeParse(js).success).toBe(
      true,
    )
    expect(
      activityMetadataSchemas["error.client"].safeParse(promise).success,
    ).toBe(true)
  })

  it("never forwards an arbitrary exception name or reads its stack", () => {
    expect(browserExceptionKind({ name: "private-value" })).toBe("unknown")
    expect(browserExceptionKind("private-value")).toBe("unknown")
    expect(
      browserExceptionKind({
        get name() {
          throw new Error("private")
        },
      }),
    ).toBe("unknown")
    const metadata = previewFailureMetadata({
      pageKey: "studio",
      previewKind: "owned",
      previewStage: "mount",
      value: {
        name: "AbortError",
        stack: "private-stack",
        message: "private-message",
      },
      previewReason: "playback-unavailable",
    })
    expect(metadata).toEqual({
      pageKey: "studio",
      component: "preview",
      reasonCode: "cancelled",
      errorKind: "preview_failure",
      exceptionKind: "abort",
      previewKind: "owned",
      previewStage: "mount",
      previewReason: "playback-unavailable",
    })
    expect(
      activityMetadataSchemas["error.client"].safeParse(metadata).success,
    ).toBe(true)
    for (const bad of [
      { stack: "private" },
      { exceptionKind: "private" },
      { previewStage: "private" },
    ]) {
      expect(
        activityMetadataSchemas["error.client"].safeParse({
          ...metadata,
          ...bad,
        }).success,
      ).toBe(false)
    }
    // Historical records remain valid.
    expect(
      activityMetadataSchemas["error.client"].safeParse({
        reasonCode: "unknown",
        pageKey: "studio",
        component: "unknown",
      }).success,
    ).toBe(true)
  })

  it("records active context only and cannot clear a newer preview with an old cleanup", () => {
    const event = { type: "error", error: new Error() } as unknown as Event
    const first = bindActivePreviewErrorContext("demo")
    const second = bindActivePreviewErrorContext("owned")

    try {
      first()
      expect(browserErrorMetadata("studio", event)).toMatchObject({
        component: "unknown",
        previewKind: "owned",
        previewStage: "active",
      })
    } finally {
      second()
    }

    expect(browserErrorMetadata("studio", event)).not.toHaveProperty(
      "previewKind",
    )
  })
})
