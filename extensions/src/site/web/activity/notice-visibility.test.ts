import { describe, expect, it } from "vitest"
import { activityNoticeYieldsToPreview } from "./notice-visibility"

const dialog = (...names: string[]) =>
  ({
    classList: { contains: (name: string) => names.includes(name) },
  }) as unknown as Element

describe("measurement notice over a game preview", () => {
  it("keeps the preview controls clear of the automatic notice", () => {
    expect(
      activityNoticeYieldsToPreview(dialog("game-viewer-dialog"), false),
    ).toBe(true)
  })

  it("still shows a preference the visitor opened deliberately", () => {
    expect(
      activityNoticeYieldsToPreview(dialog("game-viewer-dialog"), true),
    ).toBe(false)
  })

  it("leaves ordinary pages and other dialogs unchanged", () => {
    expect(activityNoticeYieldsToPreview(null, false)).toBe(false)
    expect(activityNoticeYieldsToPreview(dialog("tds-dialog"), false)).toBe(
      false,
    )
  })
})
