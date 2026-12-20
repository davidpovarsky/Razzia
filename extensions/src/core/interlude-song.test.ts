import { describe, expect, it } from "vitest"
import { interludeSchema, validateBundleMedia } from "./media"
import {
  interludeMediaCompletionSource,
  interludeSafetyTimeoutMs,
  sceneMediaCompletionSource,
} from "./media-completion"
import { createDefaultQuizExtras } from "./quiz-extras"
import { upgradeLegacyExtrasToV2 } from "./studio-migrate"
import { quizExtrasV2Schema, type SceneConfig } from "./studio-timeline-schema"
import {
  collectQuizMediaReferences,
  detachMediaFromShowData,
} from "./card-media-references"
import { collectEditorMediaUrls } from "../editor/media-urls"
import { reconcileDeletedEditorMedia } from "../editor/media-reconciliation"
import { computeSceneSafetyTimeoutMs } from "../gameplay/timeline-runner"

const song = {
  url: "/media/interlude.wav",
  loop: false,
  volume: 0.4,
  fadeMs: 700,
  startOffsetSeconds: 2.5,
}
const base = {
  kind: "title" as const,
  durationMs: 5000,
  advance: "onMediaEnd" as const,
  song,
}

describe("authored interlude song contract", () => {
  it("retains old fixed/manual interludes and round-trips explicit song settings", () => {
    for (const advance of ["auto", "manual"] as const) {
      const legacy = { kind: "title", durationMs: 5000, advance }
      expect(interludeSchema.parse(legacy)).toEqual(legacy)
    }
    expect(interludeSchema.parse(JSON.parse(JSON.stringify(base)))).toEqual(
      base,
    )
    expect(interludeSafetyTimeoutMs(base)).toBe(600000)
    expect(
      interludeSafetyTimeoutMs({ ...base, mediaEndFallbackMs: 120000 }),
    ).toBe(120000)
    expect(
      interludeSafetyTimeoutMs({ ...base, song: { ...song, loop: true } }),
    ).toBe(5000)
  })

  it("rejects unsafe uploaded references and out-of-bounds playback settings at import", () => {
    expect(
      interludeSchema.safeParse({
        ...base,
        song: { ...song, url: "javascript:alert(1)" },
      }).success,
    ).toBe(false)
    expect(
      interludeSchema.safeParse({ ...base, mediaEndFallbackMs: 600001 })
        .success,
    ).toBe(false)
    expect(
      interludeSchema.safeParse({
        ...base,
        song: { ...song, startOffsetSeconds: -1 },
      }).success,
    ).toBe(false)
    expect(
      validateBundleMedia({
        quizz: {},
        extras: {
          perQuestion: {
            q: { interlude: { ...base, song: { url: "file:///etc/passwd" } } },
          },
        },
      }),
    ).toEqual({ ok: false, path: "extras.perQuestion[q].interlude.song.url" })
  })

  it.each(["title", "image"] as const)(
    "preserves %s interlude song and timeout through actual V1 → V2 import",
    (kind) => {
      const ids = [crypto.randomUUID(), crypto.randomUUID()]
      const extras = createDefaultQuizExtras("song-quiz", ids, "0".repeat(64))
      extras.perQuestion[ids[0]] = {
        interlude: {
          ...base,
          kind,
          ...(kind === "image" ? { url: "/media/slide.png" } : {}),
          mediaEndFallbackMs: 150000,
        },
      }
      const upgraded = upgradeLegacyExtrasToV2(
        { questions: [{}, {}] },
        extras,
        { quizId: extras.quizId, baseDigest: extras.baseDigest },
      )
      const loaded = quizExtrasV2Schema.parse(
        JSON.parse(JSON.stringify(upgraded)),
      )
      const [scene] = Object.values(loaded.scenes)
      expect(scene.advance).toBe("onMediaEnd")
      expect(scene.audio).toMatchObject({ mode: "custom", ...song })
      expect(scene.mediaEndFallbackMs).toBe(150000)
      expect(computeSceneSafetyTimeoutMs(scene, "onMediaEnd", 5000)).toBe(
        150000,
      )
    },
  )

  it("protects the song reference on both server and editor and detaches only the requested asset", () => {
    const id = crypto.randomUUID()
    const extras = createDefaultQuizExtras("song-quiz", [id], "0".repeat(64))
    extras.perQuestion[id] = {
      interlude: { ...base, kind: "image", url: "/media/slide.png" },
    }
    const quizz = { subject: "Songs", questions: [] }
    expect(
      collectQuizMediaReferences({ id: extras.quizId, quizz, extras }),
    ).toContainEqual(
      expect.objectContaining({
        field: "question.interlude.song",
        url: song.url,
      }),
    )
    expect(collectEditorMediaUrls([], extras).has(song.url)).toBe(true)
    const detached = detachMediaFromShowData("interlude.wav", quizz, extras)
    expect(detached.extras?.perQuestion[id].interlude?.song).toBeUndefined()
    expect(detached.extras?.perQuestion[id].interlude?.url).toBe(
      "/media/slide.png",
    )
    const editor = reconcileDeletedEditorMedia(extras, {
      name: "interlude.wav",
      type: "audio",
      url: song.url,
    })
    expect(editor?.perQuestion[id].interlude?.song).toBeUndefined()
    expect(extras.perQuestion[id].interlude?.song).toEqual(song)
  })

  it("foreground timed media owns completion over a backing song; an image allows song completion", () => {
    const scene: SceneConfig = {
      id: crypto.randomUUID(),
      kind: "media",
      mediaType: "video",
      mediaUrl: "/media/clip.mp4",
      durationMs: 5000,
      advance: "onMediaEnd",
      audio: { mode: "custom", ...song },
    }
    expect(sceneMediaCompletionSource(scene)?.kind).toBe("foreground")
    expect(sceneMediaCompletionSource({ ...scene, loop: true })?.loop).toBe(false)
    expect(
      sceneMediaCompletionSource({ ...scene, mediaType: "audio", loop: true })
        ?.loop,
    ).toBe(true)

    expect(
      sceneMediaCompletionSource({ ...scene, mediaType: "image" })?.kind,
    ).toBe("soundtrack")
    expect(interludeMediaCompletionSource(base)?.mediaId).not.toBe(
      interludeMediaCompletionSource({
        ...base,
        song: { ...song, startOffsetSeconds: 3 },
      })?.mediaId,
    )
  })
})
