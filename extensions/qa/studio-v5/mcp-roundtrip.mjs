import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { createHash, randomBytes } from "node:crypto"
import { createRequire } from "node:module"
// Explicit integration verifier. Never auto-discovered by unit tests.
// The private session contains legitimate temporary guest credentials. Keep it
// mode0600, local to the development host, and exclude it from report archives.
const root = path.resolve(process.env.STUDIO_SOURCE_ROOT ?? process.cwd())
const require = createRequire(
  path.join(root, "extensions/src/mcp-app/package.json"),
)
const { Client, StreamableHTTPClientTransport } = await import(
  require.resolve("@modelcontextprotocol/client")
)
const origin = process.env.STUDIO_REVIEW_ORIGIN ?? ""
const parsedOrigin = new URL(origin)
assert.equal(parsedOrigin.protocol, "https:")
assert.ok(
  ["127.0.0.1", "localhost", "[::1]"].includes(parsedOrigin.hostname),
  "Use only the isolated HTTPS loopback review runtime",
)
assert.equal(parsedOrigin.origin, origin)
const sourceCommit = process.env.STUDIO_REVIEW_CANDIDATE_SHA ?? ""
const indexSha256 = process.env.STUDIO_REVIEW_INDEX_SHA256 ?? ""
assert.match(sourceCommit, /^[a-f0-9]{40}$/u)
assert.match(indexSha256, /^[a-f0-9]{64}$/u)
const evidence = process.env.STUDIO_ROUNDTRIP_OUT ?? ""
assert.ok(
  path.isAbsolute(evidence),
  "STUDIO_ROUNDTRIP_OUT must be an absolute evidence directory",
)
fs.mkdirSync(evidence, { recursive: true, mode: 0o700 })
const privatePath =
  process.env.STUDIO_ROUNDTRIP_SESSION ??
  path.join(evidence, "private-mcp-ui-roundtrip.json")
assert.ok(path.isAbsolute(privatePath))
const phase = process.env.STUDIO_ROUNDTRIP_PHASE ?? "create"
assert.ok(["create", "mcp-return"].includes(phase))
const reportPath = path.join(evidence, `mcp-ui-roundtrip-${phase}.json`)
const secrets = new Set()
const clients = []
const report = {
  phase,
  startedAt: new Date().toISOString(),
  sourceCommit,
  indexSha256,
  verifierSha256: createHash("sha256")
    .update(fs.readFileSync(new URL(import.meta.url)))
    .digest("hex"),
  checks: [],
  calls: [],
  passed: false,
}
const { checks } = report
const { calls } = report
let stage = "starting"
const redact = (text) => {
  let safe = text
  for (const secret of secrets) {
    if (secret.length > 0) {
      safe = safe.split(secret).join("[redacted]")
    }
  }

  return safe
}
const checkpoint = () =>
  fs.writeFileSync(reportPath, redact(JSON.stringify(report, null, 2)))
const check = (name, actual, expected) => {
  stage = name
  checks.push({ name, actual, expected })
  checkpoint()
  assert.deepEqual(actual, expected, name)
}
const key = () => randomBytes(18).toString("base64url")
const fetchImpl = async (input, init) => {
  const request = new Request(input, init)
  const response = await fetch(request, {
    redirect: "manual",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
  })
  calls.push({
    method: request.method,
    path: new URL(request.url).pathname,
    status: response.status,
  })

  return response
}
async function authorizePkceGrant(options) {
  const { nativeToken, scopes, clientId, redirectUri } = options
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  const state = randomBytes(16).toString("base64url")
  const authorize = new URL(`${origin}/oauth/authorize`)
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
    authorize.searchParams.set(name, value)
  }
  const request = await fetchImpl(authorize)
  assert.equal(request.status, 302, "normal OAuth authorization")
  const consent = new URL(request.headers.get("location") ?? "")
  assert.equal(consent.origin, origin)
  assert.equal(consent.pathname, "/studio/oauth-consent")
  const ticket = consent.searchParams.get("oauth_request") ?? ""
  assert.ok(ticket.length >= 40)
  secrets.add(ticket)
  const head = await fetchImpl(consent, { method: "HEAD" })
  assert.equal(head.status, 200)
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
  assert.equal(inspected.status, 200, "normal first-party consent inspection")
  const inspection = await inspected.json()
  assert.equal(typeof inspection.proof, "string")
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
  assert.equal(approved.status, 200, "normal first-party consent approval")
  const approval = await approved.json()
  const callback = new URL(approval.redirectUrl)
  assert.equal(callback.origin, new URL(redirectUri).origin)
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
  assert.equal(tokenResponse.status, 200, "normal PKCE code exchange")
  const tokens = await tokenResponse.json()
  assert.equal(tokens.token_type, "Bearer")
  assert.equal(typeof tokens.access_token, "string")
  assert.equal(typeof tokens.refresh_token, "string")

  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    grantId: approval.grantId,
    ticket,
  }
}
const connect = async (nativeToken) => {
  const grant = await authorizePkceGrant({
    nativeToken,
    clientId: "studio-review-local",
    redirectUri: `${origin}/oauth/callback`,
    scopes: [
      "tadazz.drafts.read",
      "tadazz.drafts.write",
      "tadazz.catalog.read",
      "tadazz.library.write",
    ],
  })
  secrets.add(grant.accessToken)
  secrets.add(grant.refreshToken)
  const client = new Client({
    name: "studio-v5-mcp-ui-roundtrip",
    version: "5",
  })
  clients.push(client)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      authProvider: { token: () => Promise.resolve(grant.accessToken) },
      fetch: fetchImpl,
    }),
  )

  return client
}
const invoke = async (client, name, args) => {
  stage = name
  const result = await client.callTool({
    name,
    arguments: { contractVersion: "0.1.0", ...args },
  })
  check(`${name} acknowledged`, result.structuredContent?.ok, true)

  return result.structuredContent.data
}
const verifyIndex = async (label) => {
  const response = await fetchImpl(`${origin}/studio/games`)
  check(`${label} HTTP`, response.status, 200)
  check(
    `${label} SHA256`,
    createHash("sha256")
      .update(new Uint8Array(await response.arrayBuffer()))
      .digest("hex"),
    indexSha256,
  )
}
const readNative = async (nativeToken, quizId) => {
  const response = await fetchImpl(
    `${origin}/api/extensions/export/${quizId}`,
    { headers: { Authorization: `Bearer ${nativeToken}`, Origin: origin } },
  )
  check("native read HTTP", response.status, 200)

  return await response.json()
}
const style = { color: "#6D28D9", fontSize: 42, offsetX: 4 }
const cookieObjects = (headers) =>
  headers.map((header) => {
    const [pair, ...attributes] = header.split(";")
    assert.ok(pair)
    const equals = pair.indexOf("=")
    assert.ok(equals > 0)
    const flags = new Map(
      attributes.map((attribute) => {
        const separator = attribute.indexOf("=")

        return separator < 0
          ? [attribute.trim().toLowerCase(), ""]
          : [
              attribute.slice(0, separator).trim().toLowerCase(),
              attribute.slice(separator + 1).trim(),
            ]
      }),
    )
    const sameSite = flags.get("samesite")?.toLowerCase()
    const cookie = {
      name: pair.slice(0, equals),
      value: pair.slice(equals + 1),
      domain: flags.get("domain") ?? new URL(origin).hostname,
      path: flags.get("path") ?? "/",
      httpOnly: flags.has("httponly"),
      secure: flags.has("secure"),
      sameSite:
        new Map([
          ["strict", "Strict"],
          ["none", "None"],
        ]).get(sameSite) ?? "Lax",
    }
    const maxAge = flags.get("max-age"),
      expires = flags.get("expires")

    if (maxAge && Number.isFinite(Number(maxAge))) {
      cookie.expires = Math.floor(Date.now() / 1000) + Number(maxAge)
    } else if (expires && Number.isFinite(Date.parse(expires))) {
      cookie.expires = Math.floor(Date.parse(expires) / 1000)
    }

    return cookie
  })

try {
  checkpoint()
  await verifyIndex("before same-game chain")

  if (phase === "create") {
    assert.equal(
      fs.existsSync(privatePath),
      false,
      "A fixture already exists; never replace its private session",
    )
    const response = await fetchImpl(`${origin}/api/review-guest-session`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: "{}",
    })
    check("ordinary own guest HTTP", response.status, 200)
    const guest = await response.json()
    assert.equal(typeof guest.token, "string")
    secrets.add(guest.token)
    const cookies = cookieObjects(response.headers.getSetCookie()).filter(
      (cookie) =>
        typeof cookie.value === "string" &&
        cookie.value.length > 0 &&
        (cookie.expires === undefined ||
          Number(cookie.expires) > Date.now() / 1000),
    )
    assert.ok(
      cookies.length > 0,
      "Normal native guest cookies required for the browser handoff",
    )
    for (const cookie of cookies) {
      secrets.add(String(cookie.value))
    }
    const client = await connect(guest.token)
    const show = {
      format: "tada-show",
      version: 1,
      title: "V5 MCP UI same-game acceptance",
      settings: [],
      cards: [
        {
          key: "q1",
          kind: "quiz",
          question: "V5 MCP initial question",
          answers: [{ text: "Initial answer A" }, { text: "Initial answer B" }],
          correctAnswers: [1],
          timeSeconds: 20,
        },
        { key: "opening", kind: "opening", title: "Welcome" },
        {
          key: "poll",
          kind: "survey",
          question: "Pick a colour",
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
    let draft = await invoke(client, "create_game_draft", {
      authoredShowJson: JSON.stringify(show),
      idempotencyKey: key(),
    })
    draft = await invoke(client, "apply_game_edit", {
      draftId: draft.draftId,
      expectedRevision: draft.revision,
      idempotencyKey: key(),
      patch: {
        kind: "set-theme-overrides",
        overridesJson: JSON.stringify({ elements: { title: style } }),
      },
    })
    const saved = await invoke(client, "save_game", {
      draftId: draft.draftId,
      expectedRevision: draft.revision,
      idempotencyKey: key(),
      intent: "createNew",
    })
    const library = await invoke(client, "get_studio_game", {
      quizId: saved.quizId,
    })
    const authored = JSON.parse(library.authoredShowJson)
    const firstQuiz = library.cardRefs.find((card) => card.kind === "quiz")
    assert.ok(firstQuiz)
    check(
      "all eleven kinds saved for both editors",
      library.cardRefs.length,
      11,
    )
    check(
      "initial advanced override",
      authored.defaults.showTheme.overrides.elements.title,
      style,
    )
    const native = await readNative(guest.token, saved.quizId)
    report.quizId = saved.quizId
    report.revision = library.revision
    report.baseDigest = library.baseDigest
    report.cardRefs = library.cardRefs
    report.nativeTimeline = native.extras.timeline
    report.nativeQuestionIds = native.extras.questionIds
    report.nativeDefaults = native.extras.defaults
    report.initialQuestion = authored.cards.find(
      (card) => card.key === firstQuiz.cardKey,
    )
    const session = {
      origin,
      sourceCommit,
      indexSha256,
      quizId: saved.quizId,
      nativeToken: guest.token,
      cookies,
      firstQuizCardKey: firstQuiz.cardKey,
      firstQuizPublicQuestionId: firstQuiz.publicQuestionId,
      createdRevision: library.revision,
      baselineReceipt: reportPath,
    }
    fs.writeFileSync(privatePath, JSON.stringify(session, null, 2), {
      mode: 0o600,
      flag: "wx",
    })
    check("private session mode", fs.statSync(privatePath).mode & 0o777, 0o600)
  } else {
    const session = JSON.parse(fs.readFileSync(privatePath, "utf8"))
    secrets.add(session.nativeToken)
    for (const cookie of session.cookies) {
      secrets.add(cookie.value)
    }
    check("same fixture source", session.sourceCommit, sourceCommit)
    check("same fixture index", session.indexSha256, indexSha256)
    const baseline = JSON.parse(
      fs.readFileSync(session.baselineReceipt, "utf8"),
    )
    const uiReceiptPath = process.env.STUDIO_UI_RECEIPT
    assert.ok(uiReceiptPath, "QA must supply its safe persisted UI receipt")
    const uiReceipt = JSON.parse(fs.readFileSync(uiReceiptPath, "utf8"))
    check("same UI fixture quiz", uiReceipt.quizId, session.quizId)
    report.uiReceiptSha256 = createHash("sha256")
      .update(fs.readFileSync(uiReceiptPath))
      .digest("hex")
    const client = await connect(session.nativeToken)
    const library = await invoke(client, "get_studio_game", {
      quizId: session.quizId,
    })
    const authored = JSON.parse(library.authoredShowJson)
    const firstQuiz = authored.cards.find(
      (card) => card.key === session.firstQuizCardKey,
    )
    assert.ok(firstQuiz)
    check(
      "same native revision after both UI saves",
      library.revision,
      uiReceipt.revision,
    )
    check(
      "same native digest after both UI saves",
      library.baseDigest,
      uiReceipt.baseDigest,
    )
    check(
      "same card and public IDs after both UI saves",
      library.cardRefs,
      baseline.cardRefs,
    )
    check(
      "Simple prompt visible to real MCP",
      firstQuiz.question,
      "V5 UI Simple final integration",
    )
    check(
      "both UI answer edits visible to real MCP",
      firstQuiz.answers.map((answer) => answer.text),
      ["V5 UI answer A", "V5 UI Advanced answer B"],
    )
    check("Advanced timing visible to real MCP", firstQuiz.timeSeconds, 29)
    check(
      "advanced override survives both UI modes",
      authored.defaults.showTheme.overrides.elements.title,
      style,
    )
    const nativeBefore = await readNative(session.nativeToken, session.quizId)
    check(
      "native timeline IDs survive UI edits",
      nativeBefore.extras.timeline,
      baseline.nativeTimeline,
    )
    check(
      "native question IDs survive UI edits",
      nativeBefore.extras.questionIds,
      baseline.nativeQuestionIds,
    )
    check(
      "all advanced defaults survive UI edits",
      nativeBefore.extras.defaults,
      baseline.nativeDefaults,
    )
    const updated = await invoke(client, "apply_studio_game_edit", {
      quizId: session.quizId,
      expectedRevision: library.revision,
      idempotencyKey: key(),
      patch: {
        kind: "update-card",
        cardKey: session.firstQuizCardKey,
        changesJson: JSON.stringify({
          question: "V5 MCP final return",
          timeSeconds: 31,
        }),
      },
    })
    check(
      "MCP native return advances exactly one revision",
      updated.revision,
      library.revision + 1,
    )
    check(
      "MCP native return preserves card/public IDs",
      updated.cardRefs,
      baseline.cardRefs,
    )
    const finalRead = await invoke(client, "get_studio_game", {
      quizId: session.quizId,
    })
    const finalAuthored = JSON.parse(finalRead.authoredShowJson)
    const finalQuiz = finalAuthored.cards.find(
      (card) => card.key === session.firstQuizCardKey,
    )
    assert.ok(finalQuiz)
    check(
      "MCP return content persisted",
      [finalQuiz.question, finalQuiz.timeSeconds],
      ["V5 MCP final return", 31],
    )
    check(
      "MCP return preserves both UI answers",
      finalQuiz.answers.map((answer) => answer.text),
      ["V5 UI answer A", "V5 UI Advanced answer B"],
    )
    check(
      "MCP return preserves advanced override",
      finalAuthored.defaults.showTheme.overrides.elements.title,
      style,
    )
    const nativeAfter = await readNative(session.nativeToken, session.quizId)
    check(
      "native timeline IDs survive full chain",
      nativeAfter.extras.timeline,
      baseline.nativeTimeline,
    )
    check(
      "native question IDs survive full chain",
      nativeAfter.extras.questionIds,
      baseline.nativeQuestionIds,
    )
    check(
      "native defaults survive full chain",
      nativeAfter.extras.defaults,
      baseline.nativeDefaults,
    )
    report.quizId = session.quizId
    report.beforeRevision = library.revision
    report.revision = finalRead.revision
    report.baseDigest = finalRead.baseDigest
    report.cardRefs = finalRead.cardRefs
    report.question = finalQuiz.question
    report.answers = finalQuiz.answers.map((answer) => answer.text)
    report.timeSeconds = finalQuiz.timeSeconds
    report.advancedOverride = style
  }

  await verifyIndex("after same-game chain")
  report.passed = true
  report.completedAt = new Date().toISOString()
} catch (error) {
  report.failedStage = stage
  report.error = redact(
    error instanceof Error ? error.message : String(error),
  ).slice(0, 1600)
  process.exitCode = 1
} finally {
  await Promise.allSettled(clients.map((client) => client.close()))
  checkpoint()
  console.log(
    JSON.stringify({
      phase,
      passed: report.passed,
      checks: checks.length,
      failedStage: report.failedStage,
      report: reportPath,
      quizId: report.quizId,
      privateFixture: phase === "create" ? privatePath : undefined,
    }),
  )
}
