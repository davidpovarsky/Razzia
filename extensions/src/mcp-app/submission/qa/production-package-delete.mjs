// One bounded continuation of the disposable package delete case after rate limiting.
// Reuses the exact rejected begin-upload key; no draft edit, install or save replay.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { createHash, randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"
import "node:http"

const mcpRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
)
const repo = path.resolve(mcpRoot, "../../..")
const origin = "https://tadazz.com"
const expectedAccount = "920be654-7b30-434c-a840-0bf51cf94696"
const expectedEmail = "directory-review@tadazz.com"
const expectedClient = "tadazz-claude-public-20261129"
const callback = "https://claude.ai/api/mcp/auth_callback"
const scopes = [
  "tadazz.catalog.read",
  "tadazz.drafts.read",
  "tadazz.drafts.write",
  "tadazz.library.write",
  "tadazz.exports.read",
]
const sha = (data) => createHash("sha256").update(data).digest("hex")

class AcceptanceFailure extends Error {}

const need = (condition, code) => {
  if (!condition) {
    throw new AcceptanceFailure(code)
  }
}

need(
  process.env.TADAZZ_REVIEW_CUTOVER_CONFIRMED === "true",
  "CUTOVER_CONFIRMATION_REQUIRED",
)
need(
  /^[a-f0-9]{40}$/.test(process.env.TADAZZ_REVIEW_RELEASE_SHA ?? ""),
  "RELEASE_SHA_REQUIRED",
)
need(process.platform === "win32", "PINNED_WINDOWS_RUNNER_REQUIRED")
const output = process.env.TADAZZ_REVIEW_EVIDENCE_DIRECTORY
need(output && path.isAbsolute(output), "ABSOLUTE_EVIDENCE_PATH_REQUIRED")
fs.mkdirSync(output, { recursive: true })
const receiptPath = path.join(output, "acceptance.json")
// Prevent accidental repeat writes after an interrupted or successful attempt.
const marker = fs.openSync(path.join(output, "RUN-STARTED"), "wx", 0o600)
fs.closeSync(marker)
const receipt = {
  startedAt: new Date().toISOString(),
  release: process.env.TADAZZ_REVIEW_RELEASE_SHA,
  context: "first-party UI plus MCP SDK; uncovered tool continuation",
  intendedAiHostTested: false,
  calls: [],
  pages: [],
  screenshots: [],
  status: "running",
}
const record = () =>
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, {
    mode: 0o600,
  })
need(
  path.isAbsolute(process.env.TADAZZ_REVIEW_COVERAGE_RECEIPT ?? "") &&
    path.isAbsolute(process.env.TADAZZ_REVIEW_PACKAGE_FIXTURE_DIRECTORY ?? ""),
  "PINNED_EVIDENCE_PATHS_REQUIRED",
)
record()
let stage = "preflight",
  browser = undefined,
  loginContext = undefined
const hostContext = undefined,
  server = undefined
let mcp = undefined,
  auth = undefined,
  nativeToken = undefined,
  credentials = undefined,
  page = undefined
let accessExpiry = 0,
  tokens = undefined,
  refreshPending = undefined

function loadDedicatedCredentials() {
  const script =
    "import json,sys; from pathlib import Path; p=Path('/home/ubuntu/.config/tadazz-social-auth-20261129'); json.dump({'reviewer':json.loads((p/'directory-reviewer.credentials.json').read_text()),'client':json.loads((p/'claude-client.credentials.json').read_text())},sys.stdout)"
  const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`
  const result = spawnSync(
    "C:\\Windows\\System32\\OpenSSH\\ssh.exe",
    [
      "-n",
      "-T",
      "-oBatchMode=yes",
      "-oStrictHostKeyChecking=yes",
      "-oConnectTimeout=8",
      "-i",
      "C:\\Users\\DAVID\\.ssh\\tadazz_oracle_2026",
      "ubuntu@132.145.25.168",
      `sudo -n python3 -c ${quote(script)}`,
    ],
    { stdio: ["ignore", "pipe", "pipe"], timeout: 30000, maxBuffer: 32768 },
  )
  need(result.status === 0, "PRIVATE_CREDENTIAL_READ_FAILED")
  let parsed = undefined

  try {
    parsed = JSON.parse(result.stdout.toString("utf8"))
  } finally {
    result.stdout.fill(0)
    result.stderr?.fill(0)
  }

  need(
    parsed.reviewer.accountId === expectedAccount &&
      parsed.reviewer.email === expectedEmail &&
      typeof parsed.reviewer.password === "string",
    "REVIEWER_IDENTITY_MISMATCH",
  )
  need(
    parsed.client.clientId === expectedClient &&
      parsed.client.redirectUri === callback &&
      parsed.client.tokenEndpointAuthMethod === "client_secret_post" &&
      typeof parsed.client.clientSecret === "string",
    "CLIENT_CONTRACT_MISMATCH",
  )

  return parsed
}

async function tokenRequest(fields) {
  const response = await fetch(`${origin}/oauth/token`, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      ...fields,
      client_id: expectedClient,
      client_secret: credentials.client.clientSecret,
      resource: `${origin}/mcp`,
    }),
    signal: AbortSignal.timeout(20000),
  })
  need(response.status === 200, `TOKEN_EXCHANGE_FAILED_${response.status}`)
  const body = await response.json()
  need(
    typeof body.access_token === "string" &&
      typeof body.refresh_token === "string" &&
      Number.isFinite(body.expires_in),
    "TOKEN_RESPONSE_INVALID",
  )
  tokens = body
  accessExpiry = Date.now() + body.expires_in * 1000
}

async function refresh() {
  if (!refreshPending) {
    refreshPending = tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    }).finally(() => {
      refreshPending = undefined
    })
  }

  await refreshPending
}

async function call(name, args, allowBlocked = false) {
  need(
    new Set([
      "get_game_draft",
      "begin_package_upload",
      "write_package_upload_chunk",
      "complete_package_upload",
      "delete_package_draft",
    ]).has(name),
    "UNCOVERED_CONTINUATION_SCOPE_REFUSED",
  )
  const result = await mcp.callTool({
    name,
    arguments: { contractVersion: "0.1.0", ...args },
  })
  const structured = result.structuredContent
  const item = {
    name,
    ok: structured?.ok === true && !result.isError,
    revision: structured?.data?.revision,
    errorCode: structured?.error?.code,
  }
  receipt.calls.push(item)
  record()

  if (!allowBlocked) {
    need(item.ok, `TOOL_FAILED_${name}_${item.errorCode ?? "UNKNOWN"}`)
  }

  return result
}

try {
  const requireExtensions = createRequire(
    path.join(repo, "extensions/package.json"),
  )
  const requireMcp = createRequire(path.join(mcpRoot, "package.json"))
  const { chromium } = requireExtensions("@playwright/test")
  void requireExtensions("esbuild").build
  const { Client, StreamableHTTPClientTransport } = requireMcp(
    "@modelcontextprotocol/client",
  )
  browser = await chromium.launch({ channel: "chrome", headless: true })
  loginContext = await browser.newContext({
    locale: "en-GB",
    viewport: { width: 1440, height: 1000 },
  })
  page = await loginContext.newPage()
  receipt.http = []
  receipt.uiCalls = []
  page.on("response", (response) => {
    const url = new URL(response.url())

    if (
      url.origin === origin &&
      (url.pathname.startsWith("/oauth/") ||
        [
          "/api/accounts/me",
          "/api/accounts/login",
          "/studio/oauth-consent",
        ].includes(url.pathname))
    ) {
      receipt.http.push({
        path: url.pathname,
        method: response.request().method(),
        status: response.status(),
      })
    }
  })
  page.setDefaultTimeout(30000)
  receipt.publicPagesEvidenceReused =
    "acceptance-927bc4db-20261129/acceptance.json"
  credentials = loadDedicatedCredentials()
  stage = "reviewer_login"
  await page.goto(`${origin}/login`, { waitUntil: "domcontentloaded" })
  await page
    .locator('.account-fields input[type="email"]')
    .fill(credentials.reviewer.email)
  await page
    .locator('.account-fields input[type="password"]')
    .fill(credentials.reviewer.password)
  const loginResponse = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/accounts/login" &&
      r.request().method() === "POST",
  )
  await page.locator('.account-fields button[type="submit"]').click()
  const loggedIn = await loginResponse
  need(loggedIn.status() === 200, "REVIEWER_LOGIN_FAILED")
  // The app immediately performs a document navigation after storing its real
  // session. Chrome may discard the POST response body across that navigation.
  stage = "reviewer_session_handoff"
  await page.waitForURL((u) => u.pathname.startsWith("/studio"))
  nativeToken = await page.evaluate(() => window.localStorage.getItem("token"))
  need(typeof nativeToken === "string", "NATIVE_SESSION_MISSING")
  const meResponse = await fetch(`${origin}/api/accounts/me`, {
    headers: { Authorization: `Bearer ${nativeToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  })
  need(meResponse.status === 200, "REVIEWER_IDENTITY_UNAVAILABLE")
  const me = await meResponse.json()
  need(
    me.id === expectedAccount &&
      me.email === expectedEmail &&
      me.verified === true,
    "REVIEWER_IDENTITY_MISMATCH",
  )
  receipt.identityVerified = true
  stage = "oauth_consent"
  auth = {
    verifier: randomBytes(32).toString("base64url"),
    state: randomBytes(24).toString("base64url"),
  }
  let callbackResult = undefined
  const callbackPromise = new Promise((resolve) => {
    callbackResult = resolve
  })
  await page.route(`${callback}**`, async (route) => {
    const url = new URL(route.request().url())
    callbackResult(url)
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Owner acceptance callback</title><p>OAuth response captured by the isolated owner test harness.</p>",
    })
  })
  const authorization = new URL(`${origin}/oauth/authorize`)
  authorization.search = new URLSearchParams({
    response_type: "code",
    client_id: expectedClient,
    redirect_uri: callback,
    scope: scopes.join(" "),
    resource: `${origin}/mcp`,
    state: auth.state,
    code_challenge: createHash("sha256")
      .update(auth.verifier)
      .digest("base64url"),
    code_challenge_method: "S256",
  }).toString()
  await page.goto(authorization.href, { waitUntil: "domcontentloaded" })
  await page
    .getByRole("heading", { name: "Connect an application", exact: true })
    .waitFor()
  await page
    .getByText(expectedEmail, { exact: false })
    .first()
    .waitFor({ state: "visible" })
  await page
    .getByText(expectedClient, { exact: true })
    .waitFor({ state: "visible" })
  await page.getByRole("button", { name: "Allow access", exact: true }).click()
  let callbackTimer = undefined
  const returned = await Promise.race([
    callbackPromise,
    new Promise((_, reject) => {
      callbackTimer = setTimeout(
        () => reject(new AcceptanceFailure("CALLBACK_TIMEOUT")),
        30000,
      )
    }),
  ]).finally(() => clearTimeout(callbackTimer))
  need(
    returned.origin + returned.pathname === callback &&
      returned.searchParams.get("state") === auth.state &&
      returned.searchParams.get("iss") === `${origin}/oauth`,
    "CALLBACK_BINDING_FAILED",
  )
  const code = returned.searchParams.get("code")
  need(code, "AUTHORIZATION_CODE_MISSING")
  await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: callback,
    code_verifier: auth.verifier,
  })
  receipt.oauth = {
    client: expectedClient,
    method: "client_secret_post",
    realFirstPartyUi: true,
    trustedConsentClick: true,
    registeredCallbackInterceptedByTestHarness: true,
    pkce: "S256",
  }
  record()
  stage = "mcp_discovery"
  mcp = new Client({
    name: "tadazz-owner-directory-acceptance",
    version: "0.2.0",
  })
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      authProvider: {
        token: async () => {
          if (Date.now() >= accessExpiry - 30000) {
            await refresh()
          }

          return tokens.access_token
        },
        onUnauthorized: refresh,
      },
    }),
  )
  const discovered = await mcp.listTools()
  need(
    discovered.tools.every(
      (tool) =>
        tool.title &&
        ["readOnlyHint", "destructiveHint", "openWorldHint"].every(
          (key) => typeof tool.annotations?.[key] === "boolean",
        ),
    ),
    "TOOL_METADATA_INCOMPLETE",
  )
  receipt.toolCount = discovered.tools.length

  stage = "verify_prior_rate_limited_operation"
  const priorBytes = fs.readFileSync(process.env.TADAZZ_REVIEW_COVERAGE_RECEIPT)
  need(
    sha(priorBytes) ===
      "0fc1967a2594d3623a0eb44e982a7181bb9f99ef17447ae74a089ef050d6bfde",
    "PRIOR_COVERAGE_RECEIPT_CHANGED",
  )
  const prior = JSON.parse(priorBytes)
  need(
    prior.release === receipt.release &&
      prior.identityVerified &&
      prior.failure === "TOOL_FAILED_begin_package_upload_RATE_LIMITED" &&
      prior.draftRestored.originalContentEqual &&
      prior.packageInstall.installedGameCount === 0,
    "PRIOR_OPERATION_CONTRACT_MISMATCH",
  )
  need(
    Date.now() - Date.parse(prior.finishedAt) >= 60000,
    "ORDINARY_RATE_WINDOW_NOT_ELAPSED",
  )
  const priorKeys = JSON.parse(
    fs.readFileSync(
      path.join(
        path.dirname(process.env.TADAZZ_REVIEW_COVERAGE_RECEIPT),
        "package-operation-keys.json",
      ),
      "utf8",
    ),
  )
  const filename = "reviewer-original-delete.tadazz"
  const stableBeginKey = priorKeys[`${filename}:begin`]
  need(typeof stableBeginKey === "string", "PRIOR_UPLOAD_KEY_MISSING")
  receipt.priorCoverageSha256 = sha(priorBytes)
  receipt.priorRateLimitedAt = prior.finishedAt
  receipt.mode =
    "one bounded retry after normal rate window; upload original uninstalled package and delete it; no draft edit or native save"
  receipt.draftId = prior.draftId
  receipt.originalSave = prior.originalSave
  const inventory = JSON.parse(
    fs.readFileSync(
      path.join(
        process.env.TADAZZ_REVIEW_PACKAGE_FIXTURE_DIRECTORY,
        "FIXTURES.json",
      ),
      "utf8",
    ),
  )
  const entry = inventory.find((item) => item.filename === filename)
  const bytes = fs.readFileSync(
    path.join(process.env.TADAZZ_REVIEW_PACKAGE_FIXTURE_DIRECTORY, filename),
  )
  need(
    entry && sha(bytes) === entry.sha256 && bytes.length === entry.bytes,
    "DISPOSABLE_ORIGINAL_FIXTURE_CHANGED",
  )
  receipt.fixture = {
    filename,
    bytes: bytes.length,
    sha256: sha(bytes),
    packageId: entry.packageId,
  }
  const keys = { begin: stableBeginKey }
  const key = (label) => {
    keys[label] = randomBytes(24).toString("base64url")
    fs.writeFileSync(
      path.join(output, "operation-keys.json"),
      JSON.stringify(keys),
      { mode: 0o600 },
    )

    return keys[label]
  }
  stage = "disposable_package_upload"
  const begun = (
    await call("begin_package_upload", {
      filename,
      totalBytes: bytes.length,
      sha256: sha(bytes),
      idempotencyKey: stableBeginKey,
    })
  ).structuredContent.data
  need(
    begun.receivedBytes === 0 &&
      begun.chunkBytes > 0 &&
      begun.chunkBytes <= 24000,
    "DISPOSABLE_TRANSFER_STATE_UNEXPECTED",
  )
  receipt.transfer = {
    transferId: begun.transferId,
    totalBytes: begun.totalBytes,
    stableOriginalBeginKeyReused: true,
  }
  record()
  {
    const uploadDisposableChunks = async (offset = 0) => {
      if (!(offset < bytes.length)) {
        return
      }

      const chunk = bytes.subarray(
        offset,
        Math.min(bytes.length, offset + begun.chunkBytes),
      )
      const result = (
        await call("write_package_upload_chunk", {
          transferId: begun.transferId,
          offset,
          bytesBase64: chunk.toString("base64"),
          sha256: sha(chunk),
          idempotencyKey: key(`chunk:${offset}`),
        })
      ).structuredContent.data
      need(
        result.receivedBytes === offset + chunk.length,
        "DISPOSABLE_CHUNK_ACK_MISMATCH",
      )

      return uploadDisposableChunks(offset + begun.chunkBytes)
    }
    await uploadDisposableChunks()
  }
  const complete = (
    await call("complete_package_upload", {
      transferId: begun.transferId,
      idempotencyKey: key("complete"),
    })
  ).structuredContent.data
  need(
    complete.phase === "validated" &&
      complete.contents.every((item) => item.kind === "declarative-theme"),
    "DISPOSABLE_PACKAGE_SCOPE_MISMATCH",
  )
  receipt.upload = {
    uploadId: complete.uploadId,
    revision: complete.revision,
    phase: complete.phase,
    packageId: complete.packageId,
    sourceDigest: complete.sourceDigest,
  }
  record()
  stage = "delete_owned_uninstalled_package"
  const deleted = (
    await call("delete_package_draft", {
      uploadId: complete.uploadId,
      expectedRevision: complete.revision,
      idempotencyKey: key("delete"),
    })
  ).structuredContent.data
  need(deleted.deleted === true, "DELETE_UNCONFIRMED")
  receipt.packageDelete = {
    uploadId: deleted.uploadId,
    revision: deleted.revision,
    deleted: true,
    previouslyInstalled: false,
  }
  stage = "final_draft_and_native_preservation"
  const draft = (await call("get_game_draft", { draftId: prior.draftId }))
    .structuredContent.data
  need(
    draft.revision === prior.draftRestored.revision &&
      sha(draft.authoredShowJson) === prior.draftRestored.contentSha256,
    "ORIGINAL_DRAFT_RESTORATION_CHANGED",
  )
  receipt.draftRestored = prior.draftRestored
  const response = await fetch(
    `${origin}/api/quizz/${encodeURIComponent(prior.originalSave.quizId)}`,
    {
      headers: { Authorization: `Bearer ${nativeToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  )
  need(
    response.status === 200 &&
      sha(JSON.stringify(await response.json())) ===
        prior.originalSave.contentSha256,
    "ORIGINAL_NATIVE_GAME_CHANGED",
  )
  receipt.nativeSavedGameUnchanged = true
  receipt.status = "completed"
} catch (error) {
  receipt.status = "failed"
  receipt.failedStage = stage
  receipt.failure =
    error instanceof AcceptanceFailure
      ? error.message
      : (error?.constructor?.name ?? "UnknownError")

  if (!(error instanceof AcceptanceFailure)) {
    receipt.failureOperation =
      String(error?.message ?? "").match(/^[A-Za-z0-9_.]{1,100}(?=:)/)?.[0] ??
      "unknown"
  }

  if (stage === "oauth_consent" && page) {
    try {
      const state = await page.evaluate(() => ({
        pathname: location.pathname,
        title: document.title,
        text: document.body.innerText,
        hasNativeSession: Boolean(localStorage.getItem("token")),
      }))
      state.text = state.text
        .replace(/https?:\/\/\S+/g, "[url]")
        .replace(/[A-Za-z0-9_-]{32,}/g, "[opaque]")
        .slice(0, 4000)
      receipt.consentPageState = state
      receipt.nativeSessionUnchanged = nativeToken
        ? await page.evaluate(
            (token) => localStorage.getItem("token") === token,
            nativeToken,
          )
        : false
    } catch {
      receipt.consentPageState = { unavailable: true }
    }
  }

  process.exitCode = 1
} finally {
  await mcp?.close().catch(() => {
    /* Best-effort cleanup keeps the original ignored rejection. */
  })

  if (tokens?.refresh_token && credentials) {
    try {
      const response = await fetch(`${origin}/oauth/revoke`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: expectedClient,
          client_secret: credentials.client.clientSecret,
          token: tokens.refresh_token,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      })
      receipt.revocationStatus = response.status
    } catch {
      receipt.revocationStatus = "unconfirmed"
    }
  }

  if (nativeToken) {
    try {
      const response = await fetch(`${origin}/api/auth/logout`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${nativeToken}`,
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: "{}",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      })
      receipt.logoutStatus = response.status
    } catch {
      receipt.logoutStatus = "unconfirmed"
    }
  }

  if (
    receipt.status === "completed" &&
    (receipt.revocationStatus !== 200 || receipt.logoutStatus !== 200)
  ) {
    receipt.status = "failed"
    receipt.failedStage = "cleanup"
    receipt.failure = "REVIEWER_SESSION_CLEANUP_UNCONFIRMED"
    process.exitCode = 1
  }

  await hostContext?.close().catch(() => {
    /* Best-effort cleanup keeps the original ignored rejection. */
  })
  await loginContext?.close().catch(() => {
    /* Best-effort cleanup keeps the original ignored rejection. */
  })
  await browser?.close().catch(() => {
    /* Best-effort cleanup keeps the original ignored rejection. */
  })

  if (server) {
    await new Promise((resolve) => {
      server.close(resolve)
    })
  }

  credentials = undefined
  tokens = undefined
  nativeToken = undefined
  receipt.finishedAt = new Date().toISOString()
  record()
  console.log(JSON.stringify(receipt, null, 2))
}
