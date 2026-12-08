import assert from "node:assert/strict"
import { test, after } from "node:test"
import { fixture, origin, key } from "../first-party/fixtures.ts"
import { createFirstPartyOAuth } from "../../first-party/oauth.ts"
import {
  buildMcpOptions,
  createEphemeralOAuthKeys,
} from "../../../../qa/phase3-native-consent/harness.ts"
import { authorizePkceGrant } from "../../../../qa/phase3-native-consent/oauth-flow.ts"
import { dataSchemas } from "../../contracts/tools.ts"
import { canonicalJson, hashJson } from "../../contracts/canonical.ts"
import { normalizeDraft, normalizeStoredDraft } from "../../server/authoring.ts"
import { readDraft } from "../../server/drafts.ts"
import {
  applySemanticPatch,
  listSemanticAssets,
} from "../../server/semantic-state.ts"
import { resolveAuthoringPolicy } from "../../server/authoring-policy.ts"
import { createProductionMcpCapabilities } from "../../native-host/production-capabilities.ts"
import { showThemeDefinitionSchema } from "../../../core/show-themes/definition.ts"
import { showThemeRegistry } from "../../../core/show-themes/registry.ts"
import { RUNTIME_PHASES } from "../../../core/packages/protocol.ts"
import { createNativeCreationPort } from "../../../server/storage/creation-reservation.ts"
import { readSidecar } from "../../../server/storage/sidecar.ts"
import { quizExtrasV2Schema, tadaShowV1Schema } from "../../../core/index.ts"
import type { DraftRecord } from "../../server/dependencies.ts"
import type { SemanticPatch } from "../../contracts/semantic-edit.ts"

const source = showThemeDefinitionSchema.parse(
  JSON.parse(
    JSON.stringify(showThemeRegistry.classic()).replaceAll(
      /tadazz-classic(?!-stage)/gu,
      "private-studio",
    ),
  ),
)
const external = showThemeDefinitionSchema.parse({
  ...source,
  kind: "sandboxed-react",
  rendererId: "tadazz-sandbox-stage",
  localizations: Object.fromEntries(
    ["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"].map((locale) => [
      locale,
      {
        [source.nameKey]: "Private studio",
        [source.descriptionKey]: "Account theme",
        "extensions:themes.default": "Default",
        "extensions:themes.silent": "Silent",
      },
    ]),
  ),
  assets: source.assets.map((asset, index) => ({
    ...asset,
    url: `/media/private_${index}.${{ audio: "mp3", video: "mp4", lottie: "json", image: "png" }[asset.kind]}`,
  })),
  sandbox: {
    runtimeApi: 1,
    entry: "theme/entry.tsx",
    slots: Object.fromEntries(
      RUNTIME_PHASES.map((phase) => [phase, "implemented"]),
    ),
    roles: ["manager", "player", "spectator"],
  },
  runtime: {
    packageId: "private-studio-package",
    version: "1.0.0",
    sourceDigest: "a".repeat(64),
    buildDigest: "b".repeat(64),
  },
  defaultAnswerEntrance: "cascade-drop",
  editableElements: [
    {
      id: "theme:badge",
      label: { en: "Badge" },
      properties: ["color", "fontSize"],
    },
  ],
})
const show = {
  format: "tada-show",
  version: 1,
  title: "Private theme draft",
  settings: [],
  cards: [
    {
      key: "q1",
      kind: "quiz",
      question: "Which one?",
      answers: [{ text: "A" }, { text: "B" }],
      correctAnswers: [1],
      timeSeconds: 20,
    },
  ],
}
const f = await fixture()
let installed = true
const capabilities = await createProductionMcpCapabilities({
  clientIds: new Set(["tadazz-chatgpt-client"]),
  semantic: {},
  installedThemes: (accountId) =>
    installed && accountId === f.sessions[0].owner ? [external] : [],
  installedAssets: (accountId) =>
    installed && accountId === f.sessions[0].owner
      ? [
          {
            ...external.assets[0],
            id: "game-only-photo",
            url: "/media/game_only_photo.png",
            kind: "image" as const,
          },
          {
            ...external.assets[0],
            id: "game-only-video",
            url: "/media/game_only_video.mp4",
            sha256: "c".repeat(64),
            kind: "video" as const,
          },
          {
            ...external.assets[0],
            id: "game-only-animation",
            url: "/media/game_only_animation.json",
            sha256: "d".repeat(64),
            kind: "lottie" as const,
          },
          {
            ...external.assets[0],
            id: "game-only-audio",
            url: "/media/game_only_audio.mp3",
            sha256: "e".repeat(64),
            kind: "audio" as const,
          },
        ]
      : [],
})
const { authoring } = capabilities
const native = await f.scope.withAccount(
  f.sessions[0].owner,
  () => import("@razzia/socket/services/config"),
)
const creation = createNativeCreationPort({
  configuredRoot: () => f.root,
  accountsEnabled: f.scope.accountsEnabled,
  activeOwner: f.scope.activeAccount,
  getPath: native.getPath,
  prepare: native.prepareNativeQuizCreation,
  enableOperationBindings: true,
})
assert(creation.operations)
const issuer = await createFirstPartyOAuth({
  ...buildMcpOptions({ origin, keys: createEphemeralOAuthKeys() }),
  configRoot: f.root,
  nativeSave: {
    authoring,
    operations: creation.operations,
    consentPageUrl: `${origin}/studio/native-save-consent`,
  },
  exportPolicy: capabilities.exportPolicy,
})
after(() => f.close())
const linked = async (index: number) => {
  const grant = await authorizePkceGrant({
    origin,
    nativeToken: f.sessions[index].token,
    scopes: [
      "tadazz.drafts.read",
      "tadazz.drafts.write",
      "tadazz.catalog.read",
      "tadazz.exports.read",
      "tadazz.library.write",
    ],
    verifyConsentHead: false,
    fetchImpl: (input, init) => {
      const request = new Request(input, init)
      request.headers.set("host", new URL(origin).host)

      return issuer.fetch(request)
    },
  })

  return issuer.verifyAccessToken(grant.accessToken)
}
const a = await linked(0),
  b = await linked(1)
const repo = issuer.draftRepository(authoring)
const semantic = issuer.semanticDraftRepository(authoring)
const identity = (
  value: { authoredShowJson: string },
  selected?: DraftRecord,
) => {
  const idempotencyKey = key()

  return {
    idempotencyKey,
    correlationId: key(),
    inputDigest: hashJson({
      contractVersion: "0.1.0",
      authoredShowJson: value.authoredShowJson,
      idempotencyKey,
      ...(selected
        ? { draftId: selected.draftId, expectedRevision: selected.revision }
        : {}),
    }),
  }
}
const command = (draft: DraftRecord, patch: SemanticPatch) => ({
  contractVersion: "0.1.0" as const,
  draftId: draft.draftId,
  expectedRevision: draft.revision,
  idempotencyKey: key(),
  patch,
})
const get = async (id: string) => {
  const value = await repo.get(a, id)
  assert(value)

  return value
}
const draft = async () => {
  const value = normalizeDraft(canonicalJson(show), authoring)

  return repo.create(a, value, identity(value))
}

test("exact account themes and private assets never enter another account registry", () => {
  const own = resolveAuthoringPolicy(authoring, a.accountId),
    foreign = resolveAuthoringPolicy(authoring, b.accountId)
  const raw = normalizeDraft(canonicalJson(show), own).authoredShowJson
  const selected = applySemanticPatch(
    raw,
    {
      kind: "select-theme",
      theme: { id: external.id, version: external.version },
    },
    own,
  )
  const normalized = normalizeStoredDraft(selected, own)
  assert.equal(normalized.summary.themeId, external.id)
  assert.deepEqual(normalized.summary.diagnostics, [])
  assert.equal(showThemeRegistry.get(external.id, external.version), undefined)
  assert.throws(() =>
    applySemanticPatch(
      raw,
      {
        kind: "select-theme",
        theme: { id: external.id, version: external.version },
      },
      foreign,
    ),
  )
  assert.throws(() =>
    applySemanticPatch(
      raw,
      { kind: "select-theme", theme: { id: external.id, version: "9.9.9" } },
      own,
    ),
  )
  assert.throws(() => normalizeStoredDraft(selected, foreign))
  const choices = listSemanticAssets(
    selected,
    { purpose: "background", language: "he" },
    own,
  )
  assert(choices.some((choice) => choice.ref.assetId === "game-only-photo"))
  assert(choices.length > 0)
  const asset = choices.at(0)
  assert(asset)
  assert.match(asset.publicUrl, /^\/media\/private_/u)
  assert.throws(() =>
    applySemanticPatch(
      selected,
      {
        kind: "set-background",
        asset: { ...asset.ref, sha256: "f".repeat(64) },
      },
      own,
    ),
  )
  const withBackground = applySemanticPatch(
    selected,
    { kind: "set-background", asset: asset.ref },
    own,
  )
  assert.equal(
    tadaShowV1Schema.parse(
      JSON.parse(normalizeStoredDraft(withBackground, own).authoredShowJson),
    ).defaults?.tadazzBackground?.staticUrl,
    asset.publicUrl,
  )
  assert.throws(() => normalizeStoredDraft(withBackground, foreign))
})

test("OAuth draft edit, assets, read, replace, replay, undo, native save and export retain the same private theme pin", async () => {
  const initial = await draft()
  const select = command(initial, {
    kind: "select-theme",
    theme: { id: external.id, version: external.version },
  })
  const result = await semantic.patch(a, select, { correlationId: key() })
  let current = await get(initial.draftId)
  assert.equal(current.revision, 2)
  assert.equal(current.summary.themeId, external.id)
  await semantic.patch(
    a,
    command(current, {
      kind: "set-theme-overrides",
      overridesJson: canonicalJson({
        answerEntrance: "magnetic-flip",
        elements: { "theme:badge": { color: "#aa33ff", fontSize: 40 } },
      }),
    }),
    { correlationId: key() },
  )
  current = await get(initial.draftId)
  assert.equal(
    tadaShowV1Schema.parse(JSON.parse(current.authoredShowJson)).defaults
      ?.showTheme?.overrides.answerEntrance,
    "magnetic-flip",
  )
  const choices = await semantic.assets(a, {
    contractVersion: "0.1.0",
    draftId: current.draftId,
    expectedRevision: current.revision,
    purpose: "background",
    locale: "he",
  })
  const asset = choices.assets.at(0)
  assert(asset)
  await semantic.patch(
    a,
    command(current, { kind: "set-background", asset: asset.ref }),
    { correlationId: key() },
  )
  current = await get(initial.draftId)
  const title = command(current, {
    kind: "set-title",
    title: "Edited private game",
  })
  await semantic.patch(a, title, { correlationId: key() })
  current = await get(initial.draftId)
  const titleState = await semantic.state(a, {
    contractVersion: "0.1.0",
    draftId: current.draftId,
  })
  assert.equal(titleState.undoOperationId, title.idempotencyKey)
  await semantic.undo(
    a,
    {
      contractVersion: "0.1.0",
      draftId: current.draftId,
      expectedRevision: current.revision,
      idempotencyKey: key(),
      undoOperationId: title.idempotencyKey,
    },
    { correlationId: key() },
  )
  current = await get(initial.draftId)
  assert.equal(
    tadaShowV1Schema.parse(JSON.parse(current.authoredShowJson)).title,
    show.title,
  )
  const replacement = normalizeDraft(
    canonicalJson({ ...show, title: "Text replacement" }),
    authoring,
  )
  current = await repo.replace(
    a,
    current.draftId,
    current.revision,
    replacement,
    identity(replacement, current),
  )
  assert.equal(current.summary.themeId, external.id)
  assert.equal(
    tadaShowV1Schema.parse(JSON.parse(current.authoredShowJson)).defaults
      ?.tadazzBackground?.staticUrl,
    asset.publicUrl,
  )
  assert.deepEqual(
    await readDraft({ authoring, drafts: repo }, a, current.draftId),
    current,
  )
  assert.deepEqual(
    await semantic.patch(a, select, { correlationId: key() }),
    result,
  )
  await assert.rejects(() => repo.get(b, current.draftId))
  assert.equal(
    capabilities.exportPolicy.canExport(
      { accountId: a.accountId, grantId: a.grantId, clientId: a.clientId },
      current,
      "enhanced-bundle",
    ),
    true,
  )
  assert.equal(
    capabilities.exportPolicy.canExport(
      { accountId: b.accountId, grantId: b.grantId, clientId: b.clientId },
      current,
      "tada-json",
    ),
    false,
  )
  assert(issuer.exports)
  const exportInput = {
    contractVersion: "0.1.0",
    draftId: current.draftId,
    expectedRevision: current.revision,
    format: "enhanced-bundle" as const,
    idempotencyKey: key(),
  }
  const exported = dataSchemas.export_game.parse(
    await issuer.exports.createAuthorizedDownload(
      a,
      { draftId: current.draftId, expectedRevision: current.revision },
      exportInput.format,
      {
        idempotencyKey: exportInput.idempotencyKey,
        correlationId: key(),
        inputDigest: hashJson(exportInput),
      },
    ),
  )
  const download = new Request(exported.downloadUrl)
  download.headers.set("host", new URL(origin).host)
  const response = await issuer.fetch(download)
  assert.equal(response.status, 200)
  const bundle = (await response.json()) as {
    extras: {
      defaults: {
        showTheme: {
          id: string
          version: string
          overrides: { answerEntrance: string }
        }
      }
    }
  }
  assert.equal(bundle.extras.defaults.showTheme.id, external.id)
  assert.equal(bundle.extras.defaults.showTheme.version, external.version)
  assert.equal(
    bundle.extras.defaults.showTheme.overrides.answerEntrance,
    "magnetic-flip",
  )
  const { storage } = issuer

  assert(storage)
  const saveInput = {
    contractVersion: "0.1.0",
    intent: "createNew",
    draftId: current.draftId,
    expectedRevision: current.revision,
    idempotencyKey: key(),
  }
  const saveMutation = {
    idempotencyKey: saveInput.idempotencyKey,
    correlationId: key(),
    inputDigest: hashJson(saveInput),
  }
  const saved = dataSchemas.save_game.parse(
    await storage.createNewWithConsent(
      a,
      { draftId: current.draftId, expectedRevision: current.revision },
      saveMutation,
    ),
  )
  const savedExtras = await f.scope.withAccount(a.accountId, () =>
    quizExtrasV2Schema.parse(
      readSidecar(native.getPath, saved.quizId, { readOnly: true }),
    ),
  )
  const savedTheme = savedExtras.defaults.showTheme

  assert(savedTheme)
  assert.equal(savedTheme.id, external.id)
  assert.equal(savedTheme.version, external.version)
  assert.equal(savedTheme.overrides.answerEntrance, "magnetic-flip")
  assert.equal(
    savedExtras.defaults.tadazzBackground?.staticUrl,
    asset.publicUrl,
  )
  assert.deepEqual(
    await storage.createNewWithConsent(
      a,
      { draftId: current.draftId, expectedRevision: current.revision },
      saveMutation,
    ),
    saved,
  )
  const foreignSaveInput = { ...saveInput, idempotencyKey: key() }
  await assert.rejects(() =>
    storage.createNewWithConsent(
      b,
      { draftId: current.draftId, expectedRevision: current.revision },
      {
        idempotencyKey: foreignSaveInput.idempotencyKey,
        correlationId: key(),
        inputDigest: hashJson(foreignSaveInput),
      },
    ),
  )
  installed = false

  try {
    await assert.rejects(() => repo.get(a, current.draftId))
    await assert.rejects(() =>
      semantic.patch(a, select, { correlationId: key() }),
    )
    assert.equal(
      capabilities.exportPolicy.canExport(
        { accountId: a.accountId, grantId: a.grantId, clientId: a.clientId },
        current,
        "tada-json",
      ),
      false,
    )
  } finally {
    installed = true
  }

  assert.equal((await get(current.draftId)).summary.themeId, external.id)
})

test("OAuth stored video and Lottie reopen and export with exact account media kinds", async () => {
  // A package containing only game media does not require any installed theme.
  const gameOnly = resolveAuthoringPolicy(
    { ...authoring, installedThemes: () => [] },
    a.accountId,
  )
  const nativeMedia = normalizeStoredDraft(
    canonicalJson({
      ...show,
      cards: [
        {
          ...show.cards[0],
          media: { type: "video", url: "/media/game_only_video.mp4" },
        },
        {
          key: "native-animation",
          kind: "animation",
          lottieUrl: "/media/game_only_animation.json",
        },
      ],
    }),
    gameOnly,
  )
  assert.equal(nativeMedia.summary.themeId, showThemeRegistry.classic().id)
  assert.deepEqual(nativeMedia.summary.diagnostics, [])

  let current = await draft()
  const patch = async (value: SemanticPatch) => {
    await semantic.patch(a, command(current, value), { correlationId: key() })
    current = await get(current.draftId)
  }

  await patch({
    kind: "select-theme",
    theme: { id: external.id, version: external.version },
  })
  await patch({
    kind: "add-card",
    cardJson: canonicalJson({
      key: "opening-video",
      kind: "opening",
      title: "Installed video",
      mediaType: "video",
      mediaUrl: "/media/game_only_video.mp4",
      overlayAnimations: [
        {
          id: "installed-overlay",
          assetUrl: "/media/game_only_animation.json",
        },
      ],
    }),
  })
  await patch({
    kind: "add-card",
    cardJson: canonicalJson({
      key: "installed-animation",
      kind: "animation",
      lottieUrl: "/media/game_only_animation.json",
    }),
  })
  await patch({
    kind: "add-card",
    cardJson: canonicalJson({
      key: "installed-audio",
      kind: "media",
      mediaType: "audio",
      mediaUrl: "/media/game_only_audio.mp3",
    }),
  })
  await patch({
    kind: "update-card",
    cardKey: "q1",
    changesJson: canonicalJson({
      media: { type: "video", url: "/media/game_only_video.mp4" },
      questionDecoration: {
        enabled: true,
        preset: "lottie",
        lottieUrl: "/media/game_only_animation.json",
      },
      interlude: {
        kind: "video",
        url: "/media/game_only_video.mp4",
        durationMs: 3000,
        advance: "auto",
        song: { url: "/media/game_only_audio.mp3" },
      },
    }),
  })

  const reopened = await readDraft(
    { authoring, drafts: repo },
    a,
    current.draftId,
  )
  assert.deepEqual(reopened, current)
  const parsed = tadaShowV1Schema.parse(JSON.parse(reopened.authoredShowJson))
  const question = parsed.cards.find((card) => card.key === "q1")
  assert(question?.kind === "quiz")
  assert.equal(question.media?.type, "video")
  assert.equal(question.media.url, "/media/game_only_video.mp4")
  assert.equal(
    question.questionDecoration?.lottieUrl,
    "/media/game_only_animation.json",
  )
  const opening = parsed.cards.find((card) => card.key === "opening-video")
  assert(opening?.kind === "opening")
  assert.equal(
    opening.overlayAnimations?.[0]?.assetUrl,
    "/media/game_only_animation.json",
  )

  const finalized = current
  for (const purpose of ["video", "lottie"] as const) {
    const assets = await semantic.assets(a, {
      contractVersion: "0.1.0",
      draftId: current.draftId,
      expectedRevision: current.revision,
      purpose,
      locale: "en",
    })
    const asset = assets.assets.find(
      (entry) =>
        entry.ref.assetId ===
        (purpose === "video" ? "game-only-video" : "game-only-animation"),
    )
    assert(asset)
    assert.equal(
      asset.mime,
      purpose === "video" ? "video/mp4" : "application/json",
    )
    const own = resolveAuthoringPolicy(authoring, a.accountId)
    assert.equal(
      own.semantic?.assets?.resolveAsset(
        { ...asset.ref, sha256: "f".repeat(64) },
        { theme: asset.ref.theme, purpose, operation: "preview" },
      ),
      undefined,
    )
    await assert.rejects(() =>
      semantic.patch(
        a,
        command(finalized, { kind: "set-background", asset: asset.ref }),
        { correlationId: key() },
      ),
    )
  }
  const choices = await semantic.assets(a, {
    contractVersion: "0.1.0",
    draftId: current.draftId,
    expectedRevision: current.revision,
    purpose: "background",
    locale: "en",
  })
  assert(choices.assets.every((asset) => asset.mime.startsWith("image/")))
  await assert.rejects(() =>
    semantic.patch(
      a,
      command(current, {
        kind: "update-card",
        cardKey: "q1",
        changesJson: canonicalJson({
          media: { type: "image", url: "/media/game_only_video.mp4" },
        }),
      }),
      { correlationId: key() },
    ),
  )
  await assert.rejects(() => repo.get(b, current.draftId))
  assert.throws(() =>
    normalizeStoredDraft(
      current.authoredShowJson,
      resolveAuthoringPolicy(authoring, b.accountId),
    ),
  )

  assert(issuer.exports)
  const exportInput = {
    contractVersion: "0.1.0",
    draftId: current.draftId,
    expectedRevision: current.revision,
    format: "tada-json" as const,
    idempotencyKey: key(),
  }
  const exported = dataSchemas.export_game.parse(
    await issuer.exports.createAuthorizedDownload(
      a,
      { draftId: current.draftId, expectedRevision: current.revision },
      exportInput.format,
      {
        idempotencyKey: exportInput.idempotencyKey,
        correlationId: key(),
        inputDigest: hashJson(exportInput),
      },
    ),
  )
  const download = new Request(exported.downloadUrl)
  download.headers.set("host", new URL(origin).host)
  const response = await issuer.fetch(download)
  assert.equal(response.status, 200)
  assert.deepEqual(tadaShowV1Schema.parse(await response.json()), parsed)
  const own = resolveAuthoringPolicy(authoring, a.accountId)
  assert.throws(() =>
    normalizeStoredDraft(current.authoredShowJson, own, "export"),
  )
  installed = false

  try {
    await assert.rejects(() => repo.get(a, current.draftId))
    assert.equal(
      capabilities.exportPolicy.canExport(
        { accountId: a.accountId, grantId: a.grantId, clientId: a.clientId },
        current,
        "tada-json",
      ),
      false,
    )
  } finally {
    installed = true
  }
})

test("authenticated catalog includes exact installed versions only for the owning account", async () => {
  const catalog = issuer.catalog(capabilities.catalog)
  const own = await catalog.listThemes(a, { limit: 20 })
  const foreign = await catalog.listThemes(b, { limit: 20 })
  const parse = (value: unknown) =>
    value as {
      items: Array<{ themeId: string; version: string; title: string }>
    }
  assert(
    parse(own).items.some(
      (item) =>
        item.themeId === external.id &&
        item.version === external.version &&
        item.title === "Private studio",
    ),
  )
  assert(!parse(foreign).items.some((item) => item.themeId === external.id))
})
