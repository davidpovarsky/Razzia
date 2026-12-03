import { afterEach, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "./show-authoring-convert"
import { tadaShowV1Schema, type TadaShowV1 } from "./show-authoring-schema"
import { exportTadaShowWorkbook, parseTadaShowWorkbook } from "./show-workbook"
import {
  audioExtrasSchema,
  createDefaultAudioExtras,
  type AudioExtras,
} from "./quiz-extras"
import { selectSoundPack, resolvePlatformSoundEffect } from "./sound-packs"
import { resolvePlatformAudioDefaults } from "./platform-audio-defaults"
import {
  collectQuizMediaReferences,
  detachMediaFromShowData,
  findMediaReferencesAcrossShows,
} from "./card-media-references"
import { executeMediaDeleteTransaction } from "../server/media-library"
import { readSidecar, writeSidecar } from "../server/storage/sidecar"

const SHARED = "/media/shared-pack.mp3"
const SHOW_ID = "pack-retention-check"

function portableAudio(): AudioExtras {
  const audio = selectSoundPack(createDefaultAudioExtras(), {
    id: "evening-pack",
    name: "Evening / ערב",
    version: 1,
    cues: {
      answersMusic: {
        source: "media",
        url: SHARED,
        volume: 0.51,
        enabled: true,
        loop: true,
      },
    },
    soundtrack: {
      lobby: {
        mode: "media",
        url: SHARED,
        volume: 0.22,
        loop: true,
        fadeMs: 750,
        startOffsetSeconds: 2,
      },
      recap: {
        mode: "mute",
        volume: 0.32,
        loop: false,
        fadeMs: 0,
        startOffsetSeconds: 0,
      },
    },
    effects: {
      "timer-ended": { mode: "custom", url: SHARED, volume: 0.43, loop: false },
      "story-begin": {
        mode: "custom",
        url: "/media/keep-transition.mp3",
        volume: 0.41,
      },
    },
  })
  audio.cues.showQuestion = {
    source: "media",
    url: "/media/keep-manual-question.mp3",
    volume: 0.18,
    enabled: true,
    loop: false,
  }
  audio.cues.answerPressed.enabled = false
  audio.soundtrack!.results = {
    mode: "mute",
    volume: 0.3,
    loop: false,
    fadeMs: 450,
    startOffsetSeconds: 0,
  }
  audio.soundtrack!.finale = {
    mode: "media",
    url: "/media/keep-finale.mp3",
    volume: 0.36,
    loop: false,
    fadeMs: 500,
    startOffsetSeconds: 3,
    maxDurationMs: 8000,
  }
  audio.effects = {
    "top-pick-reveal": {
      mode: "custom",
      url: SHARED,
      volume: 0.17,
      loop: false,
    },
    "timer-tick": { mode: "mute", volume: 0.27 },
  }

  return audio
}

function authoredShow(audio = portableAudio()): TadaShowV1 {
  return {
    format: "tada-show",
    version: 1,
    title: "Sound pack roundtrip / ערכת סאונד",
    note: "Preserve editor content and manual audio",
    defaults: {
      newQuestionMode: "quiz",
      leaderboardPolicy: "cardOnly",
      advanceMode: "manual",
    },
    cards: [
      {
        key: "OPEN",
        kind: "opening",
        title: "Welcome",
        durationMs: 4000,
        advance: "manual",
        audio: {
          mode: "custom",
          url: "/media/keep-opening.mp3",
          effects: {
            "opening-logo": {
              mode: "custom",
              url: "/media/screen-logo.mp3",
              volume: 0.42,
            },
          },
          volume: 0.19,
          loop: false,
        },
      },
      {
        key: "Q1",
        kind: "quiz",
        questionType: "single",
        question: "Which answer?",
        answers: [{ text: "First" }, { text: "Second" }],
        correctAnswers: [2],
        timeSeconds: 20,
        audioCues: {
          effects: {
            "timer-final": {
              mode: "custom",
              url: "/media/screen-timer.mp3",
              volume: 0.31,
            },
            "timer-tick": { mode: "mute", volume: 0 },
          },
          showQuestion: {
            mode: "custom",
            url: "/media/keep-card.mp3",
            volume: 0.23,
            loop: false,
          },
          answersMusic: { mode: "mute", volume: 0.8 },
          revealResults: { mode: "inherit", volume: 0.8 },
        },
      },
      {
        key: "CLOSE",
        kind: "closing",
        title: "Thanks",
        durationMs: 4000,
        advance: "manual",
        audio: { mode: "mute", volume: 0.8 },
      },
    ],
    settings: [
      {
        scope: "audio",
        targetKey: "show",
        property: "config",
        valueJson: audio,
      },
    ],
  }
}

function draft(show = authoredShow()) {
  const result = authoredShowToNativeBundleDraft(show, SHOW_ID)
  expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)

  if (!result.bundleDraft) {
    throw new Error("Expected a valid native show draft")
  }

  return result.bundleDraft
}

function exportedAudio(show: TadaShowV1) {
  return show.settings?.find(
    (setting) => setting.scope === "audio" && setting.property === "config",
  )?.valueJson
}

const tempDirectories: string[] = []
afterEach(() => {
  for (const directory of tempDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe("sound pack import, export and media retention", () => {
  it("roundtrips the full audio config and card/scene choices through native authoring", () => {
    const original = authoredShow()
    const native = draft(original)
    const exported = nativeBundleToAuthoredShow(native)
    expect(tadaShowV1Schema.safeParse(exported).success).toBe(true)
    expect(exportedAudio(exported)).toEqual(
      audioExtrasSchema.parse(portableAudio()),
    )
    expect(
      exported.settings?.filter((setting) => setting.scope === "audio"),
    ).toHaveLength(1)
    const second = draft(exported)
    expect(second.extras.audio).toEqual(native.extras.audio)
    expect(Object.values(second.extras.perQuestion)[0].audioCues).toEqual(
      Object.values(native.extras.perQuestion)[0].audioCues,
    )
    expect(
      Object.values(second.extras.scenes).map((scene) => scene.audio),
    ).toEqual(Object.values(native.extras.scenes).map((scene) => scene.audio))
    expect(second.quizz).toEqual(native.quizz)
    expect(second.extras.authoring).toEqual(native.extras.authoring)
  })

  it("retains pack snapshots, effects, muted roles and offsets through a real XLSX roundtrip", () => {
    const native = draft()
    const exported = nativeBundleToAuthoredShow(native)
    const workbook = exportTadaShowWorkbook(exported)
    expect(workbook.byteLength).toBeGreaterThan(1000)
    const parsed = parseTadaShowWorkbook(workbook)
    expect(exportedAudio(parsed)).toEqual(exportedAudio(exported))
    const roundtripped = draft(parsed)
    expect(roundtripped.extras.audio).toEqual(native.extras.audio)
    expect(Object.values(roundtripped.extras.perQuestion)[0].audioCues).toEqual(
      Object.values(native.extras.perQuestion)[0].audioCues,
    )
    expect(
      Object.values(roundtripped.extras.scenes).map((scene) => scene.audio),
    ).toEqual(Object.values(native.extras.scenes).map((scene) => scene.audio))
  })

  it("protects card and scene effect recordings in media reference tracking", () => {
    const native = draft()
    const references = collectQuizMediaReferences({ id: SHOW_ID, ...native })
    expect(references).toContainEqual(
      expect.objectContaining({
        field: "question.audio.effect",
        url: "/media/screen-timer.mp3",
      }),
    )
    expect(references).toContainEqual(
      expect.objectContaining({
        field: "scene.audio.effect",
        url: "/media/screen-logo.mp3",
      }),
    )
    expect(
      Object.values(native.extras.perQuestion)[0].audioCues?.effects?.[
        "timer-tick"
      ]?.mode,
    ).toBe("mute")
  })

  it("still imports legacy partial audio.cues settings into the original defaults", () => {
    const show = authoredShow()
    const oldCue = {
      source: "media" as const,
      url: "/media/legacy-question.mp3",
      volume: 0.2,
      enabled: false,
      loop: false,
    }
    show.settings = [
      {
        scope: "audio",
        targetKey: "show",
        property: "cues",
        valueJson: { showQuestion: oldCue },
      },
    ]
    const native = draft(show)
    expect(native.extras.audio.cues.showQuestion).toEqual(oldCue)
    expect(native.extras.audio.cues.answersMusic).toEqual(
      createDefaultAudioExtras().cues.answersMusic,
    )
    expect(native.extras.audio.packId).toBeUndefined()
    expect(draft(nativeBundleToAuthoredShow(native)).extras.audio).toEqual(
      native.extras.audio,
    )
  })

  it("applies a later legacy cue patch without resetting unrelated full-config choices", () => {
    const original = portableAudio()
    const show = authoredShow(original)
    const patchedCue = {
      source: "media" as const,
      url: "/media/later-leaderboard.mp3",
      volume: 0.24,
      enabled: true,
      loop: false,
    }
    show.settings!.push({
      scope: "audio",
      targetKey: "show",
      property: "cues",
      valueJson: { leaderboard: patchedCue },
    })
    const native = draft(show)
    expect(native.extras.audio.cues.leaderboard).toEqual(patchedCue)
    expect(native.extras.audio.cues.showQuestion).toEqual(
      original.cues.showQuestion,
    )
    expect(native.extras.audio.cues.answerPressed.enabled).toBe(false)
    expect(native.extras.audio.pack).toEqual(original.pack)
    expect(native.extras.audio.effects).toEqual(original.effects)
    expect(native.extras.audio.soundtrack).toEqual(original.soundtrack)
  })

  it("collects all saved pack and manual effect references without changing their source", () => {
    const native = draft()
    const before = structuredClone(native)
    const references = findMediaReferencesAcrossShows("shared-pack.mp3", [
      { id: SHOW_ID, ...native },
    ])
    expect(references).toHaveLength(4)
    expect(
      references.filter((reference) => reference.field === "show.soundPack"),
    ).toHaveLength(3)
    expect(
      references.filter((reference) => reference.field === "show.soundEffect"),
    ).toHaveLength(1)
    expect(native).toEqual(before)
    native.extras.audio.packId = "different-pack"
    expect(
      collectQuizMediaReferences({ id: SHOW_ID, ...native }).filter(
        (reference) => reference.field === "show.soundPack",
      ),
    ).toHaveLength(0)
  })

  it("protects fragment-bearing references to the same uploaded recording", () => {
    const native = draft()
    native.extras.audio.effects!["top-pick-reveal"]!.url = `${SHARED}#t=2`
    native.extras.audio.pack!.cues!.answersMusic!.url = `${SHARED}#t=3`
    expect(
      findMediaReferencesAcrossShows("shared-pack.mp3", [
        { id: SHOW_ID, ...native },
      ]),
    ).toHaveLength(4)
    const detached = detachMediaFromShowData(
      "shared-pack.mp3",
      native.quizz,
      native.extras,
    )
    expect(detached.extras?.audio.effects?.["top-pick-reveal"]?.mode).toBe(
      "mute",
    )
    expect(detached.extras?.audio.pack?.cues?.answersMusic?.enabled).toBe(false)
  })

  it("blocks an actual referenced media delete, then explicitly detaches to silence and preserves unrelated data", () => {
    const native = draft()
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "tadazz-pack-retention-"),
    )
    tempDirectories.push(root)
    const getPath = (subPath = "") => path.join(root, subPath)
    fs.mkdirSync(getPath("quizz"), { recursive: true })
    fs.mkdirSync(getPath("media"), { recursive: true })
    const basePath = getPath(`quizz/${SHOW_ID}.json`)
    const mediaPath = getPath("media/shared-pack.mp3")
    fs.writeFileSync(basePath, JSON.stringify({ id: SHOW_ID, ...native.quizz }))
    fs.writeFileSync(mediaPath, "fixture recording bytes")
    writeSidecar(getPath, SHOW_ID, native.extras)
    const beforeBase = fs.readFileSync(basePath, "utf8")
    const before = readSidecar(getPath, SHOW_ID)!
    const remove = vi.fn(() => fs.unlinkSync(mediaPath))
    const blocked = executeMediaDeleteTransaction(getPath, "shared-pack.mp3", {
      deleteMediaFn: remove,
    })
    expect(blocked.allowed).toBe(false)
    expect(blocked.references).toHaveLength(4)
    expect(remove).not.toHaveBeenCalled()
    expect(fs.readFileSync(basePath, "utf8")).toBe(beforeBase)
    expect(readSidecar(getPath, SHOW_ID)).toEqual(before)
    expect(fs.existsSync(mediaPath)).toBe(true)
    const detached = executeMediaDeleteTransaction(getPath, "shared-pack.mp3", {
      detach: true,
      deleteMediaFn: remove,
    })
    expect(detached.allowed, detached.error).toBe(true)
    expect(remove).toHaveBeenCalledOnce()
    expect(fs.existsSync(mediaPath)).toBe(false)
    const after = readSidecar(getPath, SHOW_ID)!
    expect(after.audio.packId).toBe(before.audio.packId)
    expect(after.audio.pack?.name).toBe(before.audio.pack?.name)
    expect(after.audio.pack?.cues?.answersMusic?.enabled).toBe(false)
    expect(after.audio.pack?.soundtrack?.lobby?.mode).toBe("mute")
    expect(after.audio.pack?.effects?.["timer-ended"]?.mode).toBe("mute")
    expect(after.audio.effects?.["top-pick-reveal"]?.mode).toBe("mute")
    expect(
      resolvePlatformAudioDefaults(after.audio).cues.answersMusic.enabled,
    ).toBe(false)
    expect(
      resolvePlatformAudioDefaults(after.audio).soundtrack?.lobby?.mode,
    ).toBe("mute")
    expect(
      resolvePlatformSoundEffect("timer-ended", after.audio)?.url,
    ).toBeUndefined()
    expect(
      resolvePlatformSoundEffect("top-pick-reveal", after.audio)?.url,
    ).toBeUndefined()
    expect(after.audio.cues).toEqual(before.audio.cues)
    expect(after.audio.soundtrack).toEqual(before.audio.soundtrack)
    expect(after.audio.pack?.effects?.["story-begin"]).toEqual(
      before.audio.pack?.effects?.["story-begin"],
    )
    expect(after.perQuestion).toEqual(before.perQuestion)
    expect(after.baseDigest).toBe(before.baseDigest)

    if (before.schemaVersion !== 2 || after.schemaVersion !== 2) {
      throw new Error("Expected unchanged V2 show format")
    }

    expect(after.defaults).toEqual(before.defaults)
    expect(after.scenes).toEqual(before.scenes)
    expect(after.authoring).toEqual(before.authoring)
    expect(JSON.parse(fs.readFileSync(basePath, "utf8"))).toEqual(
      JSON.parse(beforeBase),
    )
    expect(
      findMediaReferencesAcrossShows("shared-pack.mp3", [
        { id: SHOW_ID, quizz: native.quizz, extras: after },
      ]),
    ).toHaveLength(0)
  })
})
