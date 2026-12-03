import assert from "node:assert/strict"
import { test } from "node:test"
import {
  audioExtrasSchema,
  createDefaultAudioExtras,
  CLASSIC_SOUND_PACK,
  resolveShowTheme,
  tadaShowV1Schema,
} from "../../src/core/index.ts"
import { projectFullShowAudioV3 } from "../../src/mcp-app/server/full-show-audio.ts"
import { createFullShowPreviewPortV3 } from "../../src/mcp-app/server/full-show-frame.ts"
import { fullShowAudioV3Schema } from "../../src/mcp-app/contracts/full-show-frame.ts"
import {
  canonicalJson,
  hashJson,
} from "../../src/mcp-app/contracts/canonical.ts"
import type { SemanticAssetResolver } from "../../src/mcp-app/contracts/semantic-edit.ts"
import { createFirstPartyOAuth } from "../../src/mcp-app/first-party/oauth.ts"
import { normalizeDraft } from "../../src/mcp-app/server/authoring.ts"
import {
  fixture,
  key,
  origin,
  show,
} from "../../src/mcp-app/tests/first-party/fixtures.ts"
import { authorizePkceGrant } from "../phase3-native-consent/oauth-flow.ts"
import {
  buildMcpOptions,
  createEphemeralOAuthKeys,
} from "../phase3-native-consent/harness.ts"

const theme = resolveShowTheme({ role: "spectator" })
const publicAudio = (name: string) =>
  `https://audio.example.invalid/${name}.mp3`
const currentCue = publicAudio("current-cue")
const currentBed = publicAudio("current-bed")
const currentEffect = publicAudio("current-effect")
const manual = publicAudio("manual-stage")
const track = (url: string) => ({
  mode: "media" as const,
  url,
  volume: 0.23,
  loop: true,
  fadeMs: 650,
  startOffsetSeconds: 3,
})
const selectedAudio = () =>
  audioExtrasSchema.parse({
    ...createDefaultAudioExtras(),
    packId: "private-pack-identifier",
    pack: {
      id: "private-pack-identifier",
      name: "PRIVATE_PACK_NAME",
      version: 1,
      cues: {
        showQuestion: {
          enabled: true,
          source: "media",
          url: currentCue,
          volume: 0.31,
          loop: false,
        },
        answersMusic: {
          enabled: true,
          source: "media",
          url: "/media/FUTURE_PRIVATE_CUE.mp3",
          volume: 0.6,
          loop: true,
        },
      },
      soundtrack: {
        question: track(currentBed),
        voting: track("/media/FUTURE_PRIVATE_TRACK.mp3"),
      },
      effects: {
        "story-begin": {
          mode: "custom",
          url: currentEffect,
          volume: 0.41,
          loop: false,
        },
        "finale-impact": {
          mode: "custom",
          url: "/media/FUTURE_PRIVATE_EFFECT.mp3",
          volume: 0.8,
          loop: false,
        },
      },
    },
  })

test("current audio projection preserves the selected pack mix without its metadata or future private recordings", () => {
  const audio = selectedAudio()
  const before = structuredClone(audio)
  const admitted: string[] = []
  const projected = projectFullShowAudioV3({
    sceneKind: "question",
    audio,
    theme,
    admitAudio: (url) => {
      assert([currentCue, currentBed, currentEffect].includes(url))
      admitted.push(url)
    },
  })
  assert.equal(projected.slot, "question")
  assert.equal(projected.cueId, "showQuestion")
  assert.equal(projected.cue?.url, currentCue)
  assert.equal(projected.cue.volume, 0.31)
  assert.deepEqual(projected.soundtrack, track(currentBed))
  assert.equal(projected.effects?.["story-begin"]?.url, currentEffect)
  assert.deepEqual(Object.keys(projected.effects ?? {}).sort(), [
    "story-begin",
    "story-live-hold",
  ])
  assert.deepEqual(
    new Set(admitted),
    new Set([currentCue, currentBed, currentEffect]),
  )
  assert.doesNotMatch(
    canonicalJson(projected),
    /PRIVATE_|private-pack|FUTURE_|packId|"pack"|"name"|"version"/u,
  )
  assert.deepEqual(audio, before, "Projection must not rewrite the saved pack")
  assert.equal(
    fullShowAudioV3Schema.safeParse({ ...projected, packId: audio.packId })
      .success,
    false,
  )
  assert.equal(
    fullShowAudioV3Schema.safeParse({ ...projected, pack: audio.pack }).success,
    false,
  )
})

test("manual question recordings and silence take precedence for the current cue and bed", () => {
  const audio = selectedAudio()
  const custom = projectFullShowAudioV3({
    sceneKind: "question",
    audio,
    theme,
    cardAudioCues: {
      showQuestion: { mode: "custom", url: manual, volume: 0.17, loop: true },
    },
    admitAudio: (url) => assert.equal(url, manual),
  })
  assert.equal(custom.cue?.url, manual)
  assert.equal(custom.cue.volume, 0.17)
  assert.equal(custom.cue.loop, true)
  assert.equal(custom.soundtrack?.url, manual)
  assert.equal(custom.soundtrack.volume, 0.17)
  const muted = projectFullShowAudioV3({
    sceneKind: "question",
    audio,
    theme,
    cardAudioCues: { showQuestion: { mode: "mute", volume: 0.6, loop: false } },
    admitAudio: () =>
      assert.fail(
        "Muted current roles must not admit a hidden custom recording",
      ),
  })
  assert.equal(muted.cue?.enabled, false)
  assert.equal(muted.cue.volume, 0)
  assert.equal(muted.soundtrack?.mode, "mute")
  assert.equal(muted.soundtrack.volume, 0)
  assert.equal(muted.effects?.["story-begin"]?.mode, "mute")
  assert.doesNotMatch(
    canonicalJson(muted),
    /current-cue|current-bed|current-effect|FUTURE_/u,
  )
})

test("scene custom recording and mute govern both inherited intro cue and soundtrack", () => {
  const custom = projectFullShowAudioV3({
    sceneKind: "opening",
    theme,
    sceneAudio: { mode: "custom", url: manual, volume: 0.29, loop: true },
    admitAudio: (url) => assert.equal(url, manual),
  })
  assert.equal(custom.cueId, "start")
  assert.equal(custom.cue?.url, manual)
  assert.equal(custom.cue.volume, 0.29)
  assert.equal(custom.soundtrack?.url, manual)
  assert.equal(custom.soundtrack.loop, true)
  const muted = projectFullShowAudioV3({
    sceneKind: "opening",
    theme,
    sceneAudio: { mode: "mute", volume: 0.8, loop: false },
    admitAudio: () =>
      assert.fail("Classic recordings use the fixed host-manifest pin set"),
  })
  assert.equal(muted.cue?.enabled, false)
  assert.equal(muted.cue.volume, 0)
  assert.equal(muted.soundtrack?.mode, "mute")
  assert.doesNotThrow(() => canonicalJson(muted))
})

test("all current phase shapes remain finite JSON and Classic defaults never require generic semantic admission", () => {
  const phases = [
    ["opening", "openingIntro"],
    ["question", "question"],
    ["answerCards", "question"],
    ["voting", "voting"],
    ["voteLocked", "results"],
    ["results", "results"],
    ["transition", "roundStart"],
    ["countdown", "roundStart"],
    ["media", "question"],
    ["interimResults", "results"],
    ["answerRecap", "recap"],
    ["leaderboard", "leaderboard"],
    ["closing", "finale"],
  ] as const
  for (const [sceneKind, slot] of phases) {
    const projected = projectFullShowAudioV3({
      sceneKind,
      theme,
      admitAudio: () =>
        assert.fail("Immutable Classic URLs are host-manifest pinned"),
    })
    assert.equal(projected.slot, slot)
    assert.deepEqual(JSON.parse(canonicalJson(projected)), projected)
    assert.equal(fullShowAudioV3Schema.safeParse(projected).success, true)
  }
  const lobby = projectFullShowAudioV3({
    sceneKind: "animation",
    scenePreset: "connection-readiness",
    theme,
    admitAudio: () =>
      assert.fail("Immutable Classic URLs are host-manifest pinned"),
  })
  assert.equal(lobby.slot, "lobby")
  assert.equal(Object.hasOwn(lobby, "cue"), false)
  assert.doesNotThrow(() => canonicalJson(lobby))
})

test("current private and unqualified custom recordings fail through the existing host admission boundary", () => {
  for (const url of ["/media/PRIVATE_CURRENT.mp3", publicAudio("unapproved")]) {
    assert.throws(
      () =>
        projectFullShowAudioV3({
          sceneKind: "question",
          theme,
          audio: audioExtrasSchema.parse({
            ...createDefaultAudioExtras(),
            soundtrack: { question: track(url) },
          }),
          admitAudio: (current) => {
            assert.equal(current, url)
            throw new Error("PREVIEW_UNAVAILABLE")
          },
        }),
      /PREVIEW_UNAVAILABLE/u,
    )
  }
})

test("actual issuer frame omits future theme audio and retains preview-purpose and family qualification", async () => {
  const f = await fixture()

  try {
    const issuer = await createFirstPartyOAuth({
      ...buildMcpOptions({ origin, keys: createEphemeralOAuthKeys() }),
      nativeSave: undefined,
      configRoot: f.root,
    })
    const grant = await authorizePkceGrant({
      origin,
      nativeToken: f.sessions[0].token,
      scopes: ["tadazz.drafts.read", "tadazz.drafts.write"],
      verifyConsentHead: false,
      fetchImpl: (input, init) => {
        const request = new Request(input, init)
        request.headers.set("host", new URL(origin).host)

        return issuer.fetch(request)
      },
    })
    const principal = await issuer.verifyAccessToken(grant.accessToken)
    const futurePath = CLASSIC_SOUND_PACK.cues.answersMusic.url
    assert(futurePath)
    const future = `https://tadazz.com${futurePath}`
    const trustedDefaults = tadaShowV1Schema.parse({
      ...show(),
      defaults: {
        showTheme: {
          id: "tadazz-classic",
          version: "1.0.0",
          overrides: { audio: { answersMusic: { mediaUrl: future } } },
        },
      },
    }).defaults
    const approval = {
      ref: {
        assetId: "approved-audio-fixture",
        sha256: "b".repeat(64),
        theme: { id: "tadazz-classic", version: "1.0.0" },
      },
      publicUrl: future,
    }
    const assets: SemanticAssetResolver = {
      resolveAsset: () => approval,
      resolveStoredUrl: (url, context) => {
        assert.equal(context.purpose, "audio")

        return url === future ? approval : undefined
      },
      listAssets: () => [],
    }
    const authoring = {
      allowedPublicAssetUrls: new Set([future]),
      trustedDefaults,
      semantic: { assets },
    }
    const drafts = issuer.draftRepository(authoring)
    const normalized = normalizeDraft(
      JSON.stringify(show("Audio projection fixture")),
      authoring,
    )
    const idempotencyKey = key()
    const record = await drafts.create(principal, normalized, {
      idempotencyKey,
      correlationId: key(),
      inputDigest: hashJson({
        contractVersion: "0.1.0",
        authoredShowJson: normalized.authoredShowJson,
        idempotencyKey,
      }),
    })
    const input = {
      selectionVersion: 3,
      draftId: record.draftId,
      expectedRevision: record.revision,
      context: {
        mode: "demo",
        role: "spectator",
        locale: "en",
        reducedMotion: true,
        join: "unavailable-demo",
        actions: "synthetic-only",
      },
    }
    const admitted: string[][] = []
    const runtime = createFullShowPreviewPortV3(
      { drafts, authoring },
      {
        rendererBuildId: "a".repeat(64),
        assertAssets: (_principal, _theme, urls) => {
          admitted.push([...urls])

          return Promise.resolve()
        },
      },
    )
    const question = await runtime.render(principal, input)
    assert.deepEqual(question.theme.audio, {})
    assert(
      !canonicalJson(question).includes(future),
      "Future voting audio must not be copied into the current question frame",
    )
    assert.equal(admitted.length, 1)
    assert.equal(admitted[0].length, 0)
    const voting = question.inventory.chapters.find(
      (chapter) => chapter.kind === "voting",
    )
    assert(voting)
    const selected = { ...input, chapterId: voting.id }
    const current = await runtime.render(principal, selected)
    assert.equal(current.presentation.audio?.slot, "voting")
    assert.equal(current.presentation.audio.cue?.url, future)
    assert(admitted[1].includes(future))
    for (const mismatch of ["denied", "family", "url"] as const) {
      let physicalReaderCalled = false
      const restricted = createFullShowPreviewPortV3(
        {
          drafts,
          authoring: {
            ...authoring,
            semantic: {
              assets: {
                ...assets,
                resolveStoredUrl: (url, context) => {
                  if (context.operation !== "preview") {
                    return assets.resolveStoredUrl(url, context)
                  }

                  assert.equal(context.purpose, "audio")

                  if (mismatch === "denied") {
                    return undefined
                  }

                  return mismatch === "family"
                    ? {
                        ...approval,
                        ref: {
                          ...approval.ref,
                          theme: { id: "razzia-original", version: "1.0.0" },
                        },
                      }
                    : { ...approval, publicUrl: publicAudio("different") }
                },
              },
            },
          },
        },
        {
          rendererBuildId: "a".repeat(64),
          assertAssets: () => {
            physicalReaderCalled = true

            return Promise.resolve()
          },
        },
      )
      await assert.rejects(
        () => restricted.render(principal, selected),
        /PREVIEW_UNAVAILABLE/u,
      )
      assert.equal(physicalReaderCalled, false)
    }
  } finally {
    f.close()
  }
})
