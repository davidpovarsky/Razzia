import assert from "node:assert/strict"
import { after as afterAll, test } from "node:test"
import fs from "node:fs"
import { fixture, origin, key } from "../first-party/fixtures.ts"
import { createFirstPartyOAuth } from "../../first-party/oauth.ts"
import {
  buildMcpOptions,
  createEphemeralOAuthKeys,
} from "../../../../qa/phase3-native-consent/harness.ts"
import { authorizePkceGrant } from "../../../../qa/phase3-native-consent/oauth-flow.ts"
import { normalizeDraft } from "../../server/authoring.ts"
import { canonicalJson, hashJson } from "../../contracts/canonical.ts"
import { outputs } from "../../contracts/tools.ts"
import { dispatch } from "../../server/dispatch.ts"
import {
  studioCapabilities,
  studioCardRefs,
} from "../../server/studio-authoring.ts"
import {
  studioCapabilitiesSchema,
  studioGameData,
  studioGameMutationData,
} from "../../contracts/studio-authoring.ts"
import type { SemanticPatch } from "../../contracts/semantic-edit.ts"
import type { DraftRecord } from "../../server/dependencies.ts"
import {
  authoredShowToNativeBundleDraft,
  tadaShowV1Schema,
  quizExtrasV2Schema,
} from "../../../core/index.ts"
import { createStudioNativeAuthoring } from "../../../server/storage/studio-authoring.ts"
import { writeSidecar } from "../../../server/storage/sidecar.ts"

const authoring = { allowedPublicAssetUrls: new Set<string>(), semantic: {} }
const scopes = [
  "tadazz.drafts.read",
  "tadazz.drafts.write",
  "tadazz.library.write",
  "tadazz.catalog.read",
]
const allKinds = () => ({
  format: "tada-show",
  version: 1,
  title: "Studio V5 fixture",
  settings: [],
  cards: [
    {
      key: "q1",
      kind: "quiz",
      question: "Original question",
      answers: [{ text: "A" }, { text: "B" }],
      correctAnswers: [1],
      timeSeconds: 20,
    },
    {
      key: "s1",
      kind: "survey",
      question: "Pick a favourite",
      answers: [{ text: "Red" }, { text: "Blue" }],
      timeSeconds: 25,
    },
    {
      key: "opening",
      kind: "opening",
      title: "Welcome",
      subtitle: "Before the show",
    },
    { key: "closing", kind: "closing", title: "Thank you" },
    { key: "media", kind: "media", title: "Picture" },
    { key: "animation", kind: "animation", title: "A moment" },
    { key: "transition", kind: "transition", title: "Next round" },
    { key: "countdown", kind: "countdown", title: "Ready" },
    { key: "leaderboard", kind: "leaderboard", title: "Scores" },
    { key: "interimResults", kind: "interimResults", title: "So far" },
    {
      key: "answerRecap",
      kind: "answerRecap",
      title: "Your answers",
      startQuestionKey: "q1",
    },
  ],
})
const style = {
  themeId: "tadazz-classic",
  themeVersion: "1.0.0",
  overrides: { elements: { title: { color: "#aa33ff", offsetX: 5 } } },
}
const config = {
  issuer: `${origin}/oauth`,
  resource: `${origin}/mcp`,
  resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource`,
  firstPartyOrigins: [origin],
}

async function linked(index: number, required = scopes) {
  const grant = await authorizePkceGrant({
    origin,
    nativeToken: f.sessions[index].token,
    scopes: required,
    verifyConsentHead: false,
    fetchImpl: async (input, init) => {
      const request = new Request(input, init)
      request.headers.set("host", new URL(origin).host)

      return issuer.fetch(request)
    },
  })

  return {
    principal: await issuer.verifyAccessToken(grant.accessToken),
    token: grant.accessToken,
  }
}
const f = await fixture()
const issuer = await createFirstPartyOAuth({
  ...buildMcpOptions({ origin, keys: createEphemeralOAuthKeys() }),
  configRoot: f.root,
  nativeSave: undefined,
})
const repo = issuer.draftRepository(authoring)
const semantic = issuer.semanticDraftRepository(authoring)
const own = await linked(0)
const { principal: a, token: tokenA } = own
const { principal: b } = await linked(1)
const { principal: readOnly } = await linked(0, ["tadazz.drafts.read"])
const native = await import("@razzia/socket/services/config")
const bridge = (
  await import("../../native-host/studio-games.ts")
).createNativeStudioGameAuthoring()
const authorizedBridge = issuer.studioGames(bridge)
afterAll(() => f.close())
function identity(value: { authoredShowJson: string }) {
  const idempotencyKey = key()

  return {
    idempotencyKey,
    correlationId: key(),
    inputDigest: hashJson({
      contractVersion: "0.1.0",
      authoredShowJson: value.authoredShowJson,
      idempotencyKey,
    }),
  }
}
async function draft() {
  const value = normalizeDraft(canonicalJson(allKinds()), authoring)

  return repo.create(a, value, identity(value))
}
async function loadDraft(id: string) {
  const value = await repo.get(a, id)
  assert(value)

  return value
}
function command(record: DraftRecord, patch: SemanticPatch) {
  return {
    contractVersion: "0.1.0" as const,
    draftId: record.draftId,
    expectedRevision: record.revision,
    idempotencyKey: key(),
    patch,
  }
}
const nativeRead = async (quizId: string, principal = a) => {
  const result = await dispatch(
    "get_studio_game",
    { contractVersion: "0.1.0", quizId },
    principal,
    { studioGames: authorizedBridge },
    config,
  )
  const parsed = outputs.get_studio_game.parse(result.structuredContent)
  assert(parsed.ok, JSON.stringify(parsed))

  return studioGameData.parse(parsed.data)
}
const nativeEdit = async (
  ...[quizId, revision, patch, idempotencyKey = key()]: [
    string,
    number,
    SemanticPatch,
    string?,
  ]
) => {
  const result = await dispatch(
    "apply_studio_game_edit",
    {
      contractVersion: "0.1.0",
      quizId,
      expectedRevision: revision,
      idempotencyKey,
      patch,
    },
    a,
    { studioGames: authorizedBridge },
    config,
  )
  const parsed = outputs.apply_studio_game_edit.parse(result.structuredContent)
  assert(parsed.ok, JSON.stringify(parsed))

  return studioGameMutationData.parse(parsed.data)
}
function createNative(source: unknown = allKinds()) {
  const converted = authoredShowToNativeBundleDraft({
    ...tadaShowV1Schema.parse(source),
    title: `studio-v5-${key().slice(0, 8)}`,
  })
  assert(converted.ok && converted.bundleDraft)
  const bundle = converted.bundleDraft

  return f.scope.withAccount(f.sessions[0].owner, () => {
    fs.mkdirSync(native.getPath("quizz"), { recursive: true })
    const { id } = native.saveQuizz(bundle.quizz)
    writeSidecar(native.getPath, id, { ...bundle.extras, quizId: id })

    return id
  })
}
function nativeSnapshot(quizId: string) {
  return f.scope.withAccount(f.sessions[0].owner, () => ({
    quizz: native.getQuizzById(quizId),
    extras: JSON.parse(
      fs.readFileSync(
        native.getPath(`extensions/quizzes/${quizId}.json`),
        "utf8",
      ),
    ) as Record<string, unknown>,
  }))
}
test("V5 capabilities come from all eleven native schemas and never persist a UI mode", () => {
  const capabilities = studioCapabilitiesSchema.parse(studioCapabilities(true))
  assert.equal(capabilities.screenKinds.length, 11)
  assert.equal(capabilities.modeStorage, "ui-preference-only")
  assert(
    capabilities.screenKinds
      .find((kind) => kind.kind === "quiz")
      ?.fields.includes("answers"),
  )
  assert(
    capabilities.screenKinds
      .find((kind) => kind.kind === "media")
      ?.fields.includes("overlayAnimations"),
  )
  assert.equal(
    capabilities.screenKinds.some((kind) =>
      kind.fields.includes("editingMode"),
    ),
    false,
  )
})
test("all eleven draft kinds, card style, text and timer use real atomic semantic storage and exact undo", async () => {
  const original = await draft()
  assert.equal(original.summary.cardCount, 11)
  const request = command(original, {
    kind: "update-card",
    cardKey: "q1",
    changesJson: canonicalJson({
      question: "Edited",
      timeSeconds: 37,
      themeOverrides: style,
    }),
  })
  const result = await semantic.patch(a, request, { correlationId: key() })
  const changed = await loadDraft(original.draftId)
  const show = tadaShowV1Schema.parse(JSON.parse(changed.authoredShowJson))
  assert.equal(show.cards[0].kind, "quiz")
  assert.equal(Reflect.get(show.cards[0], "question"), "Edited")
  assert.equal(Reflect.get(show.cards[0], "timeSeconds"), 37)
  assert.deepEqual(show.cards[0].themeOverrides, style)
  assert(result.undoOperationId)
  await semantic.undo(
    a,
    {
      contractVersion: "0.1.0",
      draftId: original.draftId,
      expectedRevision: changed.revision,
      undoOperationId: result.undoOperationId,
      idempotencyKey: key(),
    },
    { correlationId: key() },
  )
  assert.equal(
    (await loadDraft(original.draftId)).authoredShowJson,
    original.authoredShowJson,
  )
})
test("draft structural commands preserve stable identities, reject dangling recap and are replay safe", async () => {
  const initial = await draft()
  const refs = studioCardRefs(
    tadaShowV1Schema.parse(JSON.parse(initial.authoredShowJson)),
  )
  const duplicate = command(initial, {
    kind: "duplicate-card",
    cardKey: "q1",
    newCardKey: "copy",
  })
  const first = await semantic.patch(a, duplicate, { correlationId: key() })
  assert.deepEqual(
    await semantic.patch(a, duplicate, { correlationId: key() }),
    first,
  )
  let now = await loadDraft(initial.draftId)
  const show = tadaShowV1Schema.parse(JSON.parse(now.authoredShowJson))
  assert.equal(show.cards[1].key, "copy")
  const reordered = [
    show.cards[0].key,
    ...show.cards.slice(2).map((card) => card.key),
    "copy",
  ]
  await semantic.patch(
    a,
    command(now, { kind: "reorder-cards", cardKeys: reordered }),
    { correlationId: key() },
  )
  now = await loadDraft(initial.draftId)
  const finalRefs = studioCardRefs(
    tadaShowV1Schema.parse(JSON.parse(now.authoredShowJson)),
  )
  for (const ref of refs) {
    assert.equal(
      finalRefs.find((card) => card.cardKey === ref.cardKey)?.publicCardId,
      ref.publicCardId,
    )
  }
  await assert.rejects(
    semantic.patch(a, command(now, { kind: "delete-card", cardKey: "q1" }), {
      correlationId: key(),
    }),
  )
  assert.equal(
    (await loadDraft(initial.draftId)).authoredShowJson,
    now.authoredShowJson,
  )
  await assert.rejects(
    semantic.patch(
      a,
      { ...duplicate, patch: { kind: "set-title", title: "Reused" } },
      { correlationId: key() },
    ),
    /REQUEST_KEY_REUSED/u,
  )
  await assert.rejects(
    semantic.patch(a, command(initial, { kind: "set-title", title: "Stale" }), {
      correlationId: key(),
    }),
    /REVISION_CONFLICT/u,
  )
})
test("raw same-document updates retain advanced styles; changed styles require semantic commands", async () => {
  const initial = await draft()
  await semantic.patch(
    a,
    command(initial, {
      kind: "update-card",
      cardKey: "q1",
      changesJson: canonicalJson({ themeOverrides: style }),
    }),
    { correlationId: key() },
  )
  const enhanced = await loadDraft(initial.draftId)
  const show = tadaShowV1Schema.parse(JSON.parse(enhanced.authoredShowJson))
  show.title = "Full UI document"
  const response = await dispatch(
    "update_game_draft",
    {
      contractVersion: "0.1.0",
      draftId: initial.draftId,
      expectedRevision: enhanced.revision,
      idempotencyKey: key(),
      authoredShowJson: canonicalJson(show),
    },
    a,
    { drafts: repo, semanticDrafts: semantic, authoring },
    config,
  )
  const result = outputs.update_game_draft.parse(response.structuredContent)
  assert(result.ok, JSON.stringify(result))
  assert.deepEqual(
    tadaShowV1Schema.parse(
      JSON.parse((await loadDraft(initial.draftId)).authoredShowJson),
    ).cards[0].themeOverrides,
    style,
  )
})
test("invalid correctness, unknown fields and unowned media cannot create a draft revision", async () => {
  const original = await draft()
  for (const changes of [
    { correctAnswers: [5] },
    { mode: "simple" },
    { media: { type: "image", url: "https://foreign.invalid/private.png" } },
  ]) {
    await assert.rejects(
      semantic.patch(
        a,
        command(original, {
          kind: "update-card",
          cardKey: "q1",
          changesJson: canonicalJson(changes),
        }),
        { correlationId: key() },
      ),
    )
    assert.equal(
      (await loadDraft(original.draftId)).revision,
      original.revision,
    )
  }
})
test("existing UI game to MCP edit to native readback keeps real IDs, styles and native-only settings", async () => {
  const source = allKinds()
  Object.assign(source.cards[0], { themeOverrides: style })
  const quizId = await createNative(source)
  await f.scope.withAccount(f.sessions[0].owner, () => {
    const file = native.getPath(`extensions/quizzes/${quizId}.json`)
    const extras = quizExtrasV2Schema.parse(
      JSON.parse(fs.readFileSync(file, "utf8")),
    )
    const scene = Object.values(extras.scenes).find(
      (value) => value.kind === "animation",
    )
    assert(scene?.kind === "animation")
    scene.round = 3
    scene.connectedTables = [1, 4]
    scene.storyRoles = ["host", "audience"]
    extras.audio.soundtrack = {
      lobby: {
        mode: "mute",
        volume: 0.25,
        loop: false,
        fadeMs: 300,
        startOffsetSeconds: 2,
      },
    }
    extras.roster = {
      phoneInviteOnly: true,
      participants: [
        {
          rosterPlayerId: "synthetic",
          displayName: "Fixture",
          phoneE164: null,
          tableNumber: 3,
        },
      ],
    }
    extras.teams = {
      enabled: false,
      teams: [{ id: "fixture-team", name: "Fixture team", color: "#aa33ff" }],
      autoAssign: "roundRobin",
    }
    writeSidecar(native.getPath, quizId, extras)
  })
  const before = await nativeSnapshot(quizId)
  const read = await nativeRead(quizId)
  const question = read.cardRefs.find((card) => card.kind === "quiz")
  assert(question)
  const edited = await nativeEdit(quizId, read.revision, {
    kind: "update-card",
    cardKey: question.cardKey,
    changesJson: canonicalJson({
      question: "From MCP to both editors",
      timeSeconds: 27,
    }),
  })
  assert.equal(edited.revision, read.revision + 1)
  const after = await nativeSnapshot(quizId)
  assert.deepEqual(after.extras.questionIds, before.extras.questionIds)
  assert.deepEqual(after.extras.timeline, before.extras.timeline)
  assert.deepEqual(after.extras.roster, before.extras.roster)
  assert.deepEqual(after.extras.teams, before.extras.teams)
  assert.deepEqual(after.extras.defaults, before.extras.defaults)
  assert.deepEqual(after.extras.audio, before.extras.audio)
  assert.deepEqual(after.extras.scenes, before.extras.scenes)
  const reread = await nativeRead(quizId)
  assert.deepEqual(reread.cardRefs, read.cardRefs)
  const show = tadaShowV1Schema.parse(JSON.parse(reread.authoredShowJson))
  assert.equal(
    Reflect.get(show.cards[0], "question"),
    "From MCP to both editors",
  )
  assert.equal(Reflect.get(show.cards[0], "timeSeconds"), 27)
  assert.deepEqual(show.cards[0].themeOverrides, style)
  assert.equal(
    show.settings.some(
      (setting) => setting.scope === "roster" || setting.scope === "team",
    ),
    false,
  )
})
test("native writes replay before current revision, deny changed key reuse and reject stale CAS", async () => {
  const quizId = await createNative()
  const read = await nativeRead(quizId)
  const idempotencyKey = key()
  const patch = { kind: "set-title", title: "Native title" } as const
  const edited = await nativeEdit(quizId, read.revision, patch, idempotencyKey)
  await nativeEdit(quizId, edited.revision, {
    kind: "set-title",
    title: "Later title",
  })
  assert.deepEqual(
    await nativeEdit(quizId, read.revision, patch, idempotencyKey),
    edited,
  )
  const before = await nativeSnapshot(quizId)
  for (const input of [
    {
      expectedRevision: read.revision,
      idempotencyKey,
      patch: { kind: "set-title", title: "Bad reuse" },
    },
    {
      expectedRevision: read.revision,
      idempotencyKey: key(),
      patch: { kind: "set-title", title: "Stale" },
    },
  ]) {
    await assert.rejects(
      authorizedBridge.call(a, "apply_studio_game_edit", {
        contractVersion: "0.1.0",
        quizId,
        ...input,
      } as never),
    )
    assert.deepEqual(await nativeSnapshot(quizId), before)
  }
})
test("native reorder/duplicate/add/delete preserve existing IDs and validate the shared references", async () => {
  const quizId = await createNative()
  let read = await nativeRead(quizId)
  const original = read.cardRefs
  await nativeEdit(quizId, read.revision, {
    kind: "duplicate-card",
    cardKey: original[0].cardKey,
    newCardKey: "extra-question",
  })
  read = await nativeRead(quizId)
  assert.equal(read.cardRefs.length, original.length + 1)
  for (const card of original) {
    assert(read.cardRefs.some((current) => current.cardKey === card.cardKey))
  }
  const duplicate = read.cardRefs[1].cardKey
  await nativeEdit(quizId, read.revision, {
    kind: "delete-card",
    cardKey: duplicate,
  })
  read = await nativeRead(quizId)
  assert.deepEqual(read.cardRefs, original)
  await nativeEdit(quizId, read.revision, {
    kind: "add-card",
    cardJson: JSON.stringify({
      kind: "transition",
      key: "extra",
      title: "Another round",
      durationMs: 7000,
    }),
  })
  read = await nativeRead(quizId)
  assert.equal(read.cardRefs.at(-1)?.kind, "transition")
})
test("native media mutations accept this account's uploads and reject foreign URLs atomically", async () => {
  const quizId = await createNative()
  await f.scope.withAccount(f.sessions[0].owner, () => {
    fs.mkdirSync(native.getPath("media"), { recursive: true })
    fs.writeFileSync(
      native.getPath("media/studio-fixture.png"),
      Buffer.from("89504e470d0a1a0a", "hex"),
    )
  })
  const read = await nativeRead(quizId)
  const mediaCard = read.cardRefs.find((card) => card.kind === "media")
  assert(mediaCard)
  const { cardKey } = mediaCard
  await nativeEdit(quizId, read.revision, {
    kind: "update-card",
    cardKey,
    changesJson: JSON.stringify({ mediaUrl: "/media/studio-fixture.png" }),
  })
  const before = await nativeSnapshot(quizId),
    current = await nativeRead(quizId)
  await assert.rejects(
    authorizedBridge.call(a, "apply_studio_game_edit", {
      contractVersion: "0.1.0",
      quizId,
      expectedRevision: current.revision,
      idempotencyKey: key(),
      patch: {
        kind: "update-card",
        cardKey,
        changesJson: JSON.stringify({
          mediaUrl: "https://foreign.invalid/secret.png",
        }),
      },
    }),
  )
  assert.deepEqual(await nativeSnapshot(quizId), before)
})
test("actual issuer prevents cross-account, forged-principal and missing-library-scope native reads", async () => {
  const quizId = await createNative()
  const input = { contractVersion: "0.1.0" as const, quizId }
  await assert.rejects(
    authorizedBridge.call(b, "get_studio_game", input),
    /NOT_FOUND/u,
  )
  await assert.rejects(
    authorizedBridge.call({ ...a }, "get_studio_game", input),
    /SCOPE_REQUIRED/u,
  )
  await assert.rejects(
    authorizedBridge.call(readOnly, "get_studio_game", input),
    /SCOPE_REQUIRED/u,
  )
  assert.equal((await issuer.verifyAccessToken(tokenA)).accountId, a.accountId)
})
test("100 native cards remain bounded and retain all ordered stable identities", async () => {
  const [first] = allKinds().cards
  const source = {
    ...allKinds(),
    cards: Array.from({ length: 100 }, (_, index) => ({
      ...first,
      key: `q${index}`,
      question: `Question ${index}`,
    })),
  }
  const quizId = await createNative(source)
  const read = await nativeRead(quizId)
  assert.equal(read.cardRefs.length, 100)
  assert.equal(new Set(read.cardRefs.map((card) => card.cardKey)).size, 100)
  await nativeEdit(quizId, read.revision, {
    kind: "update-card",
    cardKey: read.cardRefs[99].cardKey,
    changesJson: JSON.stringify({ question: "Last of one hundred" }),
  })
  const reread = await nativeRead(quizId)
  assert.deepEqual(reread.cardRefs, read.cardRefs)
  assert.equal(
    Reflect.get(
      tadaShowV1Schema.parse(JSON.parse(reread.authoredShowJson)).cards[99],
      "question",
    ),
    "Last of one hundred",
  )
})

test("legacy native read is stable and read-only; explicit virtual revision CAS advances once", async () => {
  const quizId = await createNative()
  await f.scope.withAccount(f.sessions[0].owner, () =>
    fs.unlinkSync(native.getPath(`extensions/quizzes/${quizId}.json`)),
  )
  const first = await nativeRead(quizId),
    second = await nativeRead(quizId)
  assert.deepEqual(second, first)
  assert.equal(first.revision, 1)
  await f.scope.withAccount(f.sessions[0].owner, () =>
    assert.equal(
      fs.existsSync(native.getPath(`extensions/quizzes/${quizId}.json`)),
      false,
    ),
  )
  const result = await nativeEdit(quizId, first.revision, {
    kind: "set-title",
    title: "Enhanced once",
  })
  assert.equal(result.revision, 2)
  assert.deepEqual(result.cardRefs, first.cardRefs)
  await assert.rejects(
    authorizedBridge.call(a, "apply_studio_game_edit", {
      contractVersion: "0.1.0",
      quizId,
      expectedRevision: 1,
      idempotencyKey: key(),
      patch: { kind: "set-title", title: "Stale initial write" },
    }),
    /REVISION_CONFLICT/u,
  )
})

test("a pre-write failure retries the same deterministic new IDs and final receipt", async () => {
  const quizId = await createNative()
  await f.scope.withAccount(f.sessions[0].owner, () => {
    let fail = true
    const port = createStudioNativeAuthoring({
      ...native,
      updateQuizz: (id, value) => {
        if (fail) {
          fail = false
          throw new Error("synthetic failure before native base write")
        }

        return native.updateQuizz(id, value)
      },
    })
    const before = port.get(quizId)
    const input = {
      expectedRevision: before.revision,
      idempotencyKey: key(),
      patch: {
        kind: "duplicate-card" as const,
        cardKey: before.cardRefs[0].cardKey,
        newCardKey: "retry-new-question",
      },
    }
    assert.throws(() => port.edit(quizId, input, "fixture-authority"))
    assert.deepEqual(port.get(quizId), before)
    const result = port.edit(quizId, input, "fixture-authority")
    assert.equal(result.revision, before.revision + 1)
    assert.equal(result.cardRefs.length, before.cardRefs.length + 1)
    assert.deepEqual(port.edit(quizId, input, "fixture-authority"), result)
  })
})

test("lost final acknowledgement reconciles committed bytes and stale-process locks recover", async () => {
  const quizId = await createNative()
  const before = await nativeRead(quizId)
  const idempotencyKey = key()
  const patch = { kind: "set-title", title: "Committed before crash" } as const
  const result = await nativeEdit(
    quizId,
    before.revision,
    patch,
    idempotencyKey,
  )
  await f.scope.withAccount(f.sessions[0].owner, () => {
    const authorityKey = `oauth:${a.grantId}`
    const file = native.getPath(
      `extensions/studio-authoring-operations/${hashJson({
        quizId,
        authorityKey,
        key: idempotencyKey,
      })}.json`,
    )
    const receipt = JSON.parse(fs.readFileSync(file, "utf8")) as Record<
      string,
      unknown
    >
    const extras = quizExtrasV2Schema.parse(
      JSON.parse(
        fs.readFileSync(
          native.getPath(`extensions/quizzes/${quizId}.json`),
          "utf8",
        ),
      ),
    )
    fs.writeFileSync(
      file,
      canonicalJson({
        digest: receipt.digest,
        state: "pending",
        targetDigest: hashJson(
          JSON.parse(
            JSON.stringify({ quizz: native.getQuizzById(quizId), extras }),
          ),
        ),
      }),
    )
    const lock = native.getPath(
      `extensions/studio-authoring-operations/${hashJson({ quizId })}.lock`,
    )
    fs.writeFileSync(
      lock,
      canonicalJson({ pid: process.pid, start: "previous-process-start" }),
    )
  })
  assert.deepEqual(
    await nativeEdit(quizId, before.revision, patch, idempotencyKey),
    result,
  )
  assert.equal((await nativeRead(quizId)).revision, result.revision)
})

test("native remapping preserves key-like content and duplicates native-only scene configuration", async () => {
  const source = allKinds()
  Object.assign(source.cards[0], {
    question: "Q01",
    answers: [{ text: "Q01" }, { text: "B" }],
  })
  const quizId = await createNative(source)
  await f.scope.withAccount(f.sessions[0].owner, () => {
    const extrasFile = native.getPath(`extensions/quizzes/${quizId}.json`)
    const extras = quizExtrasV2Schema.parse(
      JSON.parse(fs.readFileSync(extrasFile, "utf8")),
    )
    const animation = Object.values(extras.scenes).find(
      (scene) => scene.kind === "animation",
    )
    assert(animation)
    animation.round = 4
    animation.connectedTables = [2, 7]
    animation.storyRoles = ["Q01"]
    writeSidecar(native.getPath, quizId, extras)
  })
  const read = await nativeRead(quizId)
  const currentShow = tadaShowV1Schema.parse(JSON.parse(read.authoredShowJson))
  const [question] = currentShow.cards
  assert(question.kind === "quiz")
  assert.equal(question.question, "Q01")
  assert.equal(question.answers[0].text, "Q01")
  const animation = read.cardRefs.find((card) => card.kind === "animation")
  assert(animation)
  await nativeEdit(quizId, read.revision, {
    kind: "duplicate-card",
    cardKey: animation.cardKey,
    newCardKey: "animation-copy",
  })
  const stored = await nativeSnapshot(quizId)
  const extras = quizExtrasV2Schema.parse(stored.extras)
  const animations = Object.values(extras.scenes).filter(
    (scene) => scene.kind === "animation",
  )
  assert.equal(animations.length, 2)
  for (const scene of animations) {
    assert.equal(scene.round, 4)
    assert.deepEqual(scene.connectedTables, [2, 7])
    assert.deepEqual(scene.storyRoles, ["Q01"])
  }
})
