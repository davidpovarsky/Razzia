import { describe, expect, it } from "vitest"
import { createDefaultQuizExtras } from "../core/quiz-extras"
import { collectEditorMediaUrls } from "./media-urls"
import { reconcileDeletedEditorMedia } from "./media-reconciliation"

const item = {
  type: "audio" as const,
  name: "lobby.mp3",
  url: "/media/lobby.mp3",
}

describe("editor media references", () => {
  it("tracks uncatalogued soundtrack clips and clears them without changing other edits", () => {
    const extras = createDefaultQuizExtras("qa", [], "0".repeat(64))
    extras.audio.soundtrack = {
      lobby: {
        mode: "media",
        url: `${item.url}#t=1`,
        loop: true,
        volume: 0.3,
        startOffsetSeconds: 0,
        fadeMs: 650,
      },
    }
    expect(collectEditorMediaUrls([], extras)).toContain(item.url)
    const next = reconcileDeletedEditorMedia(extras, item)
    expect(next?.audio.soundtrack?.lobby).toMatchObject({
      mode: "mute",
      volume: 0.3,
    })
    expect(next?.audio.soundtrack?.lobby?.url).toBeUndefined()
    expect(extras.audio.soundtrack.lobby?.url).toBe(`${item.url}#t=1`)
    expect(reconcileDeletedEditorMedia(next, item)).toBe(next)
  })

  it("keeps authored fragments and resolves the original library asset", () => {
    const url = `${item.url}#t=2`
    const urls = collectEditorMediaUrls(
      [{ media: { type: "audio", url } }],
      null,
    )
    expect(urls).toContain(url)
    expect(urls).toContain(item.url)
  })
})
