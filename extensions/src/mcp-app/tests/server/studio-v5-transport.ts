// Run explicitly against the isolated HTTPS review runtime, never production.
// From extensions/src/mcp-app:
// NODE_EXTRA_CA_CERTS=<review-ca.pem> STUDIO_REVIEW_ORIGIN=https://127.0.0.1:4391
// STUDIO_REVIEW_CANDIDATE_SHA=<git-sha> STUDIO_REVIEW_INDEX_SHA256=<index-sha256>
// STUDIO_REVIEW_REPORT=<absolute-report.json>
// pnpm exec tsx --tsconfig tsconfig.json tests/server/studio-v5-transport.ts
// The normal guest and OAuth consent endpoints create one synthetic account.
// Credentials remain in memory; reports contain no cookies, headers or queries.

import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"
import { z } from "zod"
import { tadaShowV1Schema } from "../../../core/show-authoring-schema.ts"
import {
  CONTRACT_VERSION,
  dataSchemas,
  errorSchema,
  type ErrorCode,
  type ToolName,
} from "../../contracts/index.ts"

interface Check {
  readonly name: string
  readonly actual: unknown
  readonly expected: unknown
}

interface HttpCall {
  readonly method: string
  readonly path: string
  readonly status: number
}

interface Report {
  readonly startedAt: string
  readonly origin: string
  readonly sourceCommit: string
  readonly expectedIndexSha256: string
  readonly verifierSha256: string
  readonly mode: string
  readonly checks: Check[]
  readonly calls: HttpCall[]
  passed: boolean
  completedAt?: string
  failedStage?: string
  errorType?: string
  error?: string
  assetReferenceEdits?: boolean
  reviewedBackgroundChoices?: number
  syntheticQuizId?: string
}

const configuration = z
  .object({
    origin: z.url(),
    sourceCommit: z.string().regex(/^[a-f0-9]{40}$/u),
    expectedIndexSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    reportPath: z.string().min(1),
    clientId: z.string().min(1),
  })
  .parse({
    origin: process.env.STUDIO_REVIEW_ORIGIN,
    sourceCommit: process.env.STUDIO_REVIEW_CANDIDATE_SHA,
    expectedIndexSha256: process.env.STUDIO_REVIEW_INDEX_SHA256,
    reportPath: process.env.STUDIO_REVIEW_REPORT,
    clientId: process.env.STUDIO_REVIEW_CLIENT_ID ?? "studio-review-local",
  })

const originUrl = new URL(configuration.origin)

assert.equal(originUrl.protocol, "https:", "The verifier requires normal HTTPS")
assert.ok(
  ["127.0.0.1", "localhost", "[::1]"].includes(originUrl.hostname),
  "The verifier is restricted to an isolated loopback review runtime",
)
assert.equal(configuration.origin, originUrl.origin)
assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, "0")

const { origin } = originUrl
const reportPath = resolve(configuration.reportPath)
const secrets = new Set<string>()
const clients: Client[] = []
const report: Report = {
  startedAt: new Date().toISOString(),
  origin,
  sourceCommit: configuration.sourceCommit,
  expectedIndexSha256: configuration.expectedIndexSha256,
  verifierSha256: sha256(readFileSync(fileURLToPath(import.meta.url))),
  mode: "Real HTTPS, official MCP client, ordinary isolated guest, OAuth consent and PKCE",
  checks: [],
  calls: [],
  passed: false,
}
let stage = "starting"

mkdirSync(dirname(reportPath), { recursive: true })

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex")
}

function requestKey(): string {
  return randomBytes(18).toString("base64url")
}

function redact(value: string): string {
  let clean = value

  for (const secret of secrets) {
    clean = clean.split(secret).join("[redacted]")
  }

  return clean
}

function checkpoint(): void {
  writeFileSync(reportPath, redact(JSON.stringify(report, null, 2)))
}

function check(name: string, actual: unknown, expected: unknown): void {
  stage = name
  report.checks.push({ name, actual, expected })
  checkpoint()
  assert.deepEqual(actual, expected, name)
}

const fetchImpl: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  const response = await fetch(request, {
    redirect: "manual",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
  })

  report.calls.push({
    method: request.method,
    path: new URL(request.url).pathname,
    status: response.status,
  })

  return response
}

async function verifyIndex(label: string): Promise<void> {
  stage = label

  // The root route is a guest entry shell with a changing CSP nonce.
  const response = await fetchImpl(`${origin}/studio/games`)

  check(`${label} HTTP`, response.status, 200)
  check(
    `${label} bytes match release artifact`,
    sha256(new Uint8Array(await response.arrayBuffer())),
    configuration.expectedIndexSha256,
  )
}

// Keep this client flow free of native-host test harness imports, which may
// initialize server dependencies before the first actual network request.
async function authorize(nativeToken: string, scopes: readonly string[]) {
  stage = "normal OAuth consent and PKCE"

  const { clientId } = configuration
  const redirectUri = `${origin}/oauth/callback`
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  const state = randomBytes(16).toString("base64url")
  const authorizeUrl = new URL(`${origin}/oauth/authorize`)

  for (const [name, value] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: scopes.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: `${origin}/mcp`,
  })) {
    authorizeUrl.searchParams.set(name, value)
  }

  const authorization = await fetchImpl(authorizeUrl)

  check(
    "ordinary authorization redirects to consent",
    authorization.status,
    302,
  )

  const consentUrl = new URL(authorization.headers.get("location") ?? "")

  assert.equal(consentUrl.origin, origin)
  assert.equal(consentUrl.pathname, "/studio/oauth-consent")

  const ticket = consentUrl.searchParams.get("oauth_request") ?? ""

  assert.ok(ticket.length >= 40)
  secrets.add(ticket)

  const head = await fetchImpl(consentUrl, { method: "HEAD" })

  check("normal consent page HTTP", head.status, 200)
  assert.match(
    head.headers.get("content-security-policy") ?? "",
    /frame-ancestors\s+'none'/u,
  )
  assert.equal(head.headers.get("x-frame-options"), "DENY")
  assert.equal(head.headers.get("referrer-policy"), "no-referrer")
  assert.match(head.headers.get("cache-control") ?? "", /no-store/u)

  const headers = {
    Authorization: `Bearer ${nativeToken}`,
    Origin: origin,
    "Content-Type": "application/json",
  }
  const inspected = await fetchImpl(`${origin}/oauth/inspect`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ticket }),
  })

  check("normal authenticated consent inspection", inspected.status, 200)

  const inspection = z
    .object({ proof: z.string().min(1) })
    .parse(await inspected.json())

  secrets.add(inspection.proof)

  const approved = await fetchImpl(`${origin}/oauth/approve`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      ticket,
      decision: "allow",
      proof: inspection.proof,
    }),
  })

  check("normal authenticated consent approval", approved.status, 200)

  const approval = z
    .object({ redirectUrl: z.url() })
    .parse(await approved.json())
  const callback = new URL(approval.redirectUrl)

  assert.equal(callback.origin, origin)
  assert.equal(callback.pathname, new URL(redirectUri).pathname)
  assert.equal(callback.searchParams.get("state"), state)

  const code = callback.searchParams.get("code") ?? ""

  assert.ok(code.length > 0)
  secrets.add(code)

  const tokenResponse = await fetchImpl(`${origin}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
      resource: `${origin}/mcp`,
    }),
  })

  check("normal S256 authorization-code exchange", tokenResponse.status, 200)

  const tokens = z
    .object({
      access_token: z.string().min(40),
      refresh_token: z.string().min(40),
      token_type: z.literal("Bearer"),
      expires_in: z.number().positive().max(300),
    })
    .parse(await tokenResponse.json())

  secrets.add(tokens.access_token)
  secrets.add(tokens.refresh_token)

  return tokens.access_token
}

async function connect(accessToken: string): Promise<Client> {
  const client = new Client({
    name: "studio-v5-isolated-https-verifier",
    version: "5",
  })

  clients.push(client)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      authProvider: { token: () => Promise.resolve(accessToken) },
      fetch: fetchImpl,
    }),
  )

  return client
}

const successEnvelope = z.object({
  contractVersion: z.literal(CONTRACT_VERSION),
  ok: z.literal(true),
  data: z.unknown(),
})
const failureEnvelope = z.object({
  contractVersion: z.literal(CONTRACT_VERSION),
  ok: z.literal(false),
  error: errorSchema,
})

async function invoke<T>(
  client: Client,
  command: {
    readonly name: ToolName
    readonly args: Record<string, unknown>
    readonly schema: z.ZodType<T>
  },
): Promise<T> {
  stage = command.name

  const result = await client.callTool({
    name: command.name,
    arguments: { contractVersion: CONTRACT_VERSION, ...command.args },
  })
  const envelope = successEnvelope.parse(result.structuredContent)

  check(`${command.name} acknowledged`, envelope.ok, true)

  return command.schema.parse(envelope.data)
}

async function expectFailure(
  client: Client,
  command: {
    readonly name: ToolName
    readonly args: Record<string, unknown>
    readonly code: ErrorCode
  },
): Promise<void> {
  stage = command.name

  const result = await client.callTool({
    name: command.name,
    arguments: { contractVersion: CONTRACT_VERSION, ...command.args },
  })
  const envelope = failureEnvelope.parse(result.structuredContent)

  check(
    `${command.name} rejects ${command.code}`,
    envelope.error.code,
    command.code,
  )
}

const expectedTools = [
  "get_studio_capabilities",
  "get_studio_game",
  "apply_studio_game_edit",
  "list_game_templates",
  "list_themes",
  "create_game_draft",
  "get_game_draft",
  "get_game_draft_summary",
  "update_game_draft",
  "update_game_title",
  "apply_game_edit",
  "undo_game_edit",
  "list_editing_assets",
  "preview_game",
  "preview_show",
  "save_game",
  "export_game",
  "get_authoring_capabilities",
  "list_packages",
  "begin_package_upload",
  "write_package_upload_chunk",
  "complete_package_upload",
  "get_package_status",
  "build_package",
  "preview_package",
  "delete_package_draft",
  "install_package",
  "export_package",
].sort()

async function verifyDiscovery(client: Client): Promise<void> {
  const discovery = await client.listTools()

  check(
    "actual 28-tool registry",
    discovery.tools.map((tool) => tool.name).sort(),
    expectedTools,
  )

  for (const name of [
    "get_studio_capabilities",
    "get_studio_game",
    "apply_studio_game_edit",
  ]) {
    const tool = discovery.tools.find((entry) => entry.name === name)

    assert.ok(tool)
    check(
      `${name} strict input schema`,
      tool.inputSchema.additionalProperties,
      false,
    )

    const requiredScopes =
      name === "get_studio_capabilities"
        ? ["tadazz.catalog.read"]
        : ["tadazz.drafts.read", "tadazz.library.write"]
    const metadata = z
      .object({
        securitySchemes: z.array(z.unknown()),
        ui: z.object({ visibility: z.array(z.string()) }),
      })
      .parse(tool._meta)

    check(`${name} OAuth scopes`, metadata.securitySchemes, [
      { type: "oauth2", scopes: requiredScopes },
    ])
    check(`${name} model-only visibility`, metadata.ui.visibility, ["model"])
  }
}

const nativeExportSchema = z.object({
  quizz: z.object({
    questions: z
      .array(z.object({ question: z.string(), time: z.number() }))
      .min(1),
  }),
  extras: z.object({
    timeline: z.array(z.unknown()).min(1),
    questionIds: z.array(z.string()).min(1),
    defaults: z.record(z.string(), z.unknown()),
  }),
})

async function readNative(nativeToken: string, quizId: string) {
  const response = await fetchImpl(
    `${origin}/api/extensions/export/${quizId}`,
    {
      headers: { Authorization: `Bearer ${nativeToken}`, Origin: origin },
    },
  )

  check("normal native export HTTP", response.status, 200)

  return nativeExportSchema.parse(await response.json())
}

// A scope challenge is an MCP tool-error envelope over the normal response
// transport. Read it directly so an SDK cannot initiate step-up consent.
// Authoring and discovery above still use the official MCP client.
async function verifyDenials(
  nativeToken: string,
  quizId: string,
): Promise<void> {
  const limitedToken = await authorize(nativeToken, ["tadazz.drafts.read"])

  stage = "raw JSON-RPC scope denial"

  const denial = await fetchImpl(`${origin}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${limitedToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 800,
      method: "tools/call",
      params: {
        name: "get_studio_game",
        arguments: { contractVersion: CONTRACT_VERSION, quizId },
      },
    }),
  })

  check("scope denial uses a valid MCP response", denial.status, 200)

  const body = await denial.text()
  const dataLine = body.split("\n").find((line) => line.startsWith("data: "))
  const rawPayload: unknown = JSON.parse(dataLine ? dataLine.slice(6) : body)
  const rpc = z
    .object({
      result: z.object({
        isError: z.boolean(),
        structuredContent: failureEnvelope,
        _meta: z.object({ "mcp/www_authenticate": z.array(z.string()).min(1) }),
      }),
    })
    .parse(rawPayload)

  check(
    "limited grant denied at native boundary",
    rpc.result.structuredContent.error.code,
    "SCOPE_REQUIRED",
  )
  check("limited grant receives error flag", rpc.result.isError, true)
  check(
    "scope challenge retains library permission requirement",
    rpc.result._meta["mcp/www_authenticate"].some((entry) =>
      entry.includes("tadazz.library.write"),
    ),
    true,
  )

  const unauthenticated = await fetchImpl(`${origin}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 900,
      method: "tools/list",
      params: {},
    }),
  })

  check("unauthenticated actual transport denied", unauthenticated.status, 401)
}

async function verifyAuthoring(
  client: Client,
  nativeToken: string,
): Promise<string> {
  const caps = await invoke(client, {
    name: "get_studio_capabilities",
    args: {},
    schema: dataSchemas.get_studio_capabilities,
  })

  check("capabilities native library enabled", caps.nativeLibrary, true)
  check("capabilities eleven kinds", caps.screenKinds.length, 11)
  check(
    "capabilities contain real element offset",
    caps.theme.elementProperties.includes("offsetX"),
    true,
  )
  check(
    "capabilities mode stays UI preference",
    caps.modeStorage,
    "ui-preference-only",
  )
  report.assetReferenceEdits = caps.assetReferenceEdits

  const show = {
    format: "tada-show",
    version: 1,
    title: `Studio V5 isolated MCP transport ${requestKey().slice(0, 6)}`,
    settings: [],
    cards: [
      { key: "opening", kind: "opening", title: "Welcome" },
      {
        key: "q1",
        kind: "quiz",
        question: "Choose A",
        answers: [{ text: "A" }, { text: "B" }],
        correctAnswers: [1],
        timeSeconds: 20,
      },
      {
        key: "poll",
        kind: "survey",
        question: "Choose a colour",
        answers: [{ text: "Red" }, { text: "Blue" }],
        timeSeconds: 25,
      },
      { key: "media", kind: "media", title: "Media" },
      { key: "animation", kind: "animation", title: "Animation" },
      { key: "transition", kind: "transition", title: "Next round" },
      { key: "countdown", kind: "countdown", title: "Ready" },
      { key: "leaderboard", kind: "leaderboard", title: "Scores" },
      { key: "interim", kind: "interimResults", title: "So far" },
      {
        key: "recap",
        kind: "answerRecap",
        title: "Answers",
        startQuestionKey: "q1",
      },
      { key: "closing", kind: "closing", title: "Thank you" },
    ],
  }
  let draft: { draftId: string; revision: number } = await invoke(client, {
    name: "create_game_draft",
    args: {
      authoredShowJson: JSON.stringify(show),
      idempotencyKey: requestKey(),
    },
    schema: dataSchemas.create_game_draft,
  })
  const initialDraft = await invoke(client, {
    name: "get_game_draft",
    args: { draftId: draft.draftId },
    schema: dataSchemas.get_game_draft,
  })

  check(
    "created all eleven authored kinds",
    new Set(initialDraft.cardRefs.map((card) => card.kind)).size,
    11,
  )
  draft = await invoke(client, {
    name: "apply_game_edit",
    schema: dataSchemas.apply_game_edit,
    args: {
      draftId: draft.draftId,
      expectedRevision: draft.revision,
      idempotencyKey: requestKey(),
      patch: {
        kind: "update-card",
        cardKey: "q1",
        changesJson: JSON.stringify({
          question: "Edited through actual JSON-RPC",
          timeSeconds: 27,
        }),
      },
    },
  })
  draft = await invoke(client, {
    name: "apply_game_edit",
    schema: dataSchemas.apply_game_edit,
    args: {
      draftId: draft.draftId,
      expectedRevision: draft.revision,
      idempotencyKey: requestKey(),
      patch: {
        kind: "set-theme-overrides",
        overridesJson: JSON.stringify({
          elements: { title: { color: "#6D28D9", fontSize: 42, offsetX: 4 } },
        }),
      },
    },
  })

  const editedDraft = await invoke(client, {
    name: "get_game_draft",
    args: { draftId: draft.draftId },
    schema: dataSchemas.get_game_draft,
  })
  const authored = tadaShowV1Schema.parse(
    JSON.parse(editedDraft.authoredShowJson),
  )
  const authoredQuestion = authored.cards.find((card) => card.kind === "quiz")

  assert.ok(authoredQuestion)
  check(
    "real draft persisted question and timing",
    [authoredQuestion.question, authoredQuestion.timeSeconds],
    ["Edited through actual JSON-RPC", 27],
  )
  check(
    "real draft retained typed theme element style",
    authored.defaults?.showTheme?.overrides.elements?.title.color,
    "#6D28D9",
  )

  if (caps.assetReferenceEdits) {
    const assets = await invoke(client, {
      name: "list_editing_assets",
      schema: dataSchemas.list_editing_assets,
      args: {
        draftId: draft.draftId,
        expectedRevision: draft.revision,
        purpose: "background",
        locale: "en",
      },
    })
    const [firstAsset] = assets.assets

    report.reviewedBackgroundChoices = assets.assets.length
    assert.ok(
      firstAsset,
      "The reviewed runtime must expose its configured background catalog",
    )
    draft = await invoke(client, {
      name: "apply_game_edit",
      schema: dataSchemas.apply_game_edit,
      args: {
        draftId: draft.draftId,
        expectedRevision: draft.revision,
        idempotencyKey: requestKey(),
        patch: { kind: "set-background", asset: firstAsset.ref },
      },
    })
  }

  const saveArgs = {
    draftId: draft.draftId,
    expectedRevision: draft.revision,
    idempotencyKey: requestKey(),
    intent: "createNew",
  }
  const saved = await invoke(client, {
    name: "save_game",
    args: saveArgs,
    schema: dataSchemas.save_game,
  })

  report.syntheticQuizId = saved.quizId

  const savedAgain = await invoke(client, {
    name: "save_game",
    args: saveArgs,
    schema: dataSchemas.save_game,
  })

  check(
    "save_game retry retains one native identity",
    savedAgain.quizId,
    saved.quizId,
  )

  const libraryRead = await invoke(client, {
    name: "get_studio_game",
    args: { quizId: saved.quizId },
    schema: dataSchemas.get_studio_game,
  })
  const nativeAuthored = tadaShowV1Schema.parse(
    JSON.parse(libraryRead.authoredShowJson),
  )

  check("native save has all eleven kinds", libraryRead.cardRefs.length, 11)
  check(
    "native save retained advanced global override",
    nativeAuthored.defaults?.showTheme?.overrides.elements?.title.color,
    "#6D28D9",
  )

  const nativeBefore = await readNative(nativeToken, saved.quizId)
  const card = libraryRead.cardRefs.find((entry) => entry.kind === "quiz")

  assert.ok(card)

  const editArgs = {
    quizId: saved.quizId,
    expectedRevision: libraryRead.revision,
    idempotencyKey: requestKey(),
    patch: {
      kind: "update-card",
      cardKey: card.cardKey,
      changesJson: JSON.stringify({
        question: "Native game edited via MCP transport",
        timeSeconds: 33,
      }),
    },
  }
  const edited = await invoke(client, {
    name: "apply_studio_game_edit",
    args: editArgs,
    schema: dataSchemas.apply_studio_game_edit,
  })

  check(
    "native revision advances exactly once",
    edited.revision,
    libraryRead.revision + 1,
  )
  check(
    "native identity/card keys retained",
    edited.cardRefs,
    libraryRead.cardRefs,
  )

  const later = await invoke(client, {
    name: "apply_studio_game_edit",
    schema: dataSchemas.apply_studio_game_edit,
    args: {
      quizId: saved.quizId,
      expectedRevision: edited.revision,
      idempotencyKey: requestKey(),
      patch: { kind: "set-title", title: "Studio V5 isolated MCP verified" },
    },
  })
  const replay = await invoke(client, {
    name: "apply_studio_game_edit",
    args: editArgs,
    schema: dataSchemas.apply_studio_game_edit,
  })

  check("old native replay retains prior acknowledgement", replay, edited)
  await expectFailure(client, {
    name: "apply_studio_game_edit",
    code: "REVISION_CONFLICT",
    args: {
      ...editArgs,
      idempotencyKey: requestKey(),
      patch: { kind: "set-title", title: "Rejected stale title" },
    },
  })
  await expectFailure(client, {
    name: "apply_studio_game_edit",
    code: "REQUEST_KEY_REUSED",
    args: {
      ...editArgs,
      patch: { kind: "set-title", title: "Rejected key reuse" },
    },
  })

  const latest = await invoke(client, {
    name: "get_studio_game",
    args: { quizId: saved.quizId },
    schema: dataSchemas.get_studio_game,
  })

  check(
    "rejected native requests leave latest revision",
    latest.revision,
    later.revision,
  )

  const nativeAfter = await readNative(nativeToken, saved.quizId)
  const [nativeQuestion] = nativeAfter.quizz.questions

  assert.ok(nativeQuestion)
  check(
    "actual native question and time changed",
    [nativeQuestion.question, nativeQuestion.time],
    ["Native game edited via MCP transport", 33],
  )
  check(
    "native timeline IDs preserved",
    nativeAfter.extras.timeline,
    nativeBefore.extras.timeline,
  )
  check(
    "native question IDs preserved",
    nativeAfter.extras.questionIds,
    nativeBefore.extras.questionIds,
  )
  check(
    "native global advanced settings preserved",
    nativeAfter.extras.defaults,
    nativeBefore.extras.defaults,
  )

  return saved.quizId
}

try {
  checkpoint()
  await verifyIndex("release index before transport")
  stage = "ordinary isolated guest session"

  const guestResponse = await fetchImpl(`${origin}/api/review-guest-session`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: "{}",
  })

  check("guest session HTTP", guestResponse.status, 200)

  const guest = z
    .object({ token: z.string().min(1) })
    .parse(await guestResponse.json())

  secrets.add(guest.token)

  const accessToken = await authorize(guest.token, [
    "tadazz.drafts.read",
    "tadazz.drafts.write",
    "tadazz.catalog.read",
    "tadazz.library.write",
  ])
  const client = await connect(accessToken)

  await verifyDiscovery(client)

  const quizId = await verifyAuthoring(client, guest.token)

  await verifyDenials(guest.token, quizId)
  await verifyIndex("release index after transport")
  report.passed = true
  report.completedAt = new Date().toISOString()
} catch (error) {
  report.failedStage = stage
  report.errorType = error instanceof Error ? error.name : typeof error
  report.error = redact(
    error instanceof Error ? error.message : "Non-Error exception",
  ).slice(0, 1600)
  process.exitCode = 1
} finally {
  await Promise.allSettled(clients.map((client) => client.close()))
  checkpoint()
  console.log(
    JSON.stringify({
      passed: report.passed,
      checks: report.checks.length,
      failedStage: report.failedStage,
      report: reportPath,
      sourceCommit: report.sourceCommit,
      verifierSha256: report.verifierSha256,
    }),
  )
}
