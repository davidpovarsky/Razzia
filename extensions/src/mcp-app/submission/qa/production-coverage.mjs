// Bounded uncovered-tool acceptance on the isolated directory reviewer tenant.
// Existing draft content is restored; the saved native game is never written.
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
  path.isAbsolute(process.env.TADAZZ_REVIEW_CAPTURE_RECEIPT ?? "") &&
    path.isAbsolute(process.env.TADAZZ_REVIEW_CAPABILITY_RECEIPT ?? "") &&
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
let allowedDraft = undefined,
  accessExpiry = 0,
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
      "apply_game_edit",
      "list_editing_assets",
      "update_game_draft",
      "preview_game",
      "export_game",
      "begin_package_upload",
      "write_package_upload_chunk",
      "complete_package_upload",
      "get_package_status",
      "build_package",
      "preview_package",
      "delete_package_draft",
      "install_package",
      "export_package",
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

  const capturedBytes = fs.readFileSync(
    process.env.TADAZZ_REVIEW_CAPTURE_RECEIPT,
  )
  need(
    sha(capturedBytes) ===
      "390e1c2893e871306d3da485f53a1b4e272e0f0a92b597204907abd91e4a1302",
    "SETTLED_CAPTURE_EVIDENCE_CHANGED",
  )
  const captured = JSON.parse(capturedBytes)
  need(
    captured.status === "passed" &&
      captured.draftUnchanged === true &&
      captured.screenshots.length === 3,
    "SETTLED_CAPTURE_PASS_REQUIRED",
  )
  receipt.captureEvidenceSha256 = sha(capturedBytes)
  receipt.originalSave = {
    draftRevision: 3,
    nativeSavedRevision: 1,
    quizId: captured.saveRecovery.data.quizId,
    contentSha256: captured.nativeSavedGameReadback.contentSha256,
  }
  receipt.mode =
    "only previously uncovered tools plus bounded state/readback verification; no create_game_draft, update_game_title, undo_game_edit or save_game"
  receipt.tools = discovered.tools.map((tool) => tool.name)
  allowedDraft = captured.draftId
  receipt.draftId = allowedDraft
  stage = "reuse_capability_and_list_receipts"
  const capabilityBytes = fs.readFileSync(
    process.env.TADAZZ_REVIEW_CAPABILITY_RECEIPT,
  )
  need(
    sha(capabilityBytes) ===
      "ad3cc4ed33c4d3c0cd73daafefd399e175ce8c49a40521e9e3a54499d47874bf",
    "CAPABILITY_EVIDENCE_CHANGED",
  )
  const capabilityEvidence = JSON.parse(capabilityBytes)
  need(
    capabilityEvidence.identityVerified &&
      capabilityEvidence.release === receipt.release &&
      capabilityEvidence.calls.some(
        (item) => item.name === "get_authoring_capabilities" && item.ok,
      ) &&
      capabilityEvidence.packageList.ok,
    "CAPABILITY_RECEIPT_INVALID",
  )
  receipt.capabilityEvidenceSha256 = sha(capabilityBytes)
  receipt.authoringCapabilities = capabilityEvidence.authoringCapabilities
  receipt.packageList = capabilityEvidence.packageList
  need(
    receipt.authoringCapabilities.installer === true,
    "PACKAGE_INSTALLER_UNAVAILABLE",
  )
  record()
  stage = "capture_pinned_draft_read"
  const original = (await call("get_game_draft", { draftId: allowedDraft }))
    .structuredContent.data
  need(original.revision === 3, "ORIGINAL_DRAFT_REVISION_CHANGED")
  const originalJson = original.authoredShowJson
  const originalContent = JSON.parse(originalJson)
  need(
    originalContent.title === "Directory Review Quiz" &&
      originalContent.cards.length === 5,
    "ORIGINAL_CONTENT_CHANGED",
  )
  const target = original.questionRefs.find((ref) => ref.questionNumber === 1)
  need(target?.publicQuestionId, "SERVER_RETURNED_QUESTION_REF_MISSING")
  receipt.originalDraftContentSha256 = sha(originalJson)
  fs.writeFileSync(
    path.join(output, "original-draft-authored.json"),
    originalJson,
    { mode: 0o600 },
  )
  stage = "list_editing_assets"
  const assets = await call(
    "list_editing_assets",
    {
      draftId: allowedDraft,
      expectedRevision: original.revision,
      purpose: "background",
      locale: "en",
    },
    true,
  )
  receipt.editingAssets = {
    count: assets.structuredContent?.data?.assets?.length,
    errorCode: assets.structuredContent?.error?.code,
  }
  stage = "semantic_question_edit"
  const keys = {
    apply: randomBytes(24).toString("base64url"),
    restore: randomBytes(24).toString("base64url"),
    export: randomBytes(24).toString("base64url"),
  }
  fs.writeFileSync(
    path.join(output, "operation-keys.json"),
    JSON.stringify(keys),
    { mode: 0o600 },
  )
  const edited = (
    await call("apply_game_edit", {
      draftId: allowedDraft,
      expectedRevision: original.revision,
      idempotencyKey: keys.apply,
      patch: {
        kind: "set-question-text",
        publicQuestionId: target.publicQuestionId,
        text: "Which planet orbits nearest to the Sun?",
      },
    })
  ).structuredContent.data
  need(edited.revision === 4, "SEMANTIC_EDIT_REVISION_MISMATCH")
  receipt.draftRevisions = [
    { revision: 3, purpose: "original saved-and-captured fixture" },
    {
      revision: edited.revision,
      purpose: "one original question paraphrase through apply_game_edit",
    },
  ]
  record()
  stage = "restore_original_authored_content"
  const restored = (
    await call("update_game_draft", {
      draftId: allowedDraft,
      expectedRevision: edited.revision,
      authoredShowJson: originalJson,
      idempotencyKey: keys.restore,
    })
  ).structuredContent.data
  need(restored.revision === 5, "RESTORE_REVISION_MISMATCH")
  receipt.draftRevisions.push({
    revision: restored.revision,
    purpose:
      "original authored content restored through update_game_draft; not saved again",
  })
  const after = (await call("get_game_draft", { draftId: allowedDraft }))
    .structuredContent.data
  need(
    after.revision === restored.revision &&
      JSON.stringify(JSON.parse(after.authoredShowJson)) ===
        JSON.stringify(originalContent),
    "RESTORED_DRAFT_CONTENT_MISMATCH",
  )
  receipt.draftRestored = {
    revision: after.revision,
    contentSha256: sha(after.authoredShowJson),
    originalContentEqual: true,
  }
  record()
  stage = "legacy_preview"
  const preview = await call(
    "preview_game",
    { draftId: allowedDraft, expectedRevision: after.revision, locale: "en" },
    true,
  )
  receipt.previewGame = {
    ok: preview.structuredContent?.ok === true && !preview.isError,
    revision: preview.structuredContent?.data?.revision,
    errorCode: preview.structuredContent?.error?.code,
  }
  stage = "original_game_export"
  const exported = await call(
    "export_game",
    {
      draftId: allowedDraft,
      expectedRevision: after.revision,
      idempotencyKey: keys.export,
      format: "tada-json",
    },
    true,
  )

  if (exported.structuredContent?.ok && !exported.isError) {
    const value = exported.structuredContent.data
    const url = new URL(value.downloadUrl)
    need(url.origin === origin, "EXPORT_DOWNLOAD_ORIGIN_REJECTED")
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    })
    need(response.status === 200, `EXPORT_DOWNLOAD_FAILED_${response.status}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    need(
      bytes.length === value.bytes && sha(bytes) === value.sha256,
      "EXPORT_DOWNLOAD_DIGEST_MISMATCH",
    )
    fs.writeFileSync(
      path.join(output, "reviewer-original-game-export.json"),
      bytes,
      { mode: 0o600 },
    )
    receipt.exportGame = {
      verified: true,
      format: value.format,
      revision: value.revision,
      bytes: bytes.length,
      sha256: sha(bytes),
      downloadOrigin: url.origin,
    }
  } else {
    receipt.exportGame = {
      verified: false,
      errorCode: exported.structuredContent?.error?.code,
    }
  }

  stage = "saved_native_game_preservation"
  const savedResponse = await fetch(
    `${origin}/api/quizz/${encodeURIComponent(receipt.originalSave.quizId)}`,
    {
      headers: { Authorization: `Bearer ${nativeToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  )
  need(savedResponse.status === 200, "ORIGINAL_NATIVE_SAVE_UNAVAILABLE")
  const savedText = JSON.stringify(await savedResponse.json())
  need(
    sha(savedText) === receipt.originalSave.contentSha256,
    "ORIGINAL_NATIVE_SAVE_CHANGED",
  )
  receipt.nativeSavedGameUnchanged = true
  stage = "original_package_lifecycle"
  receipt.packageSteps = []
  const fixtureDirectory = process.env.TADAZZ_REVIEW_PACKAGE_FIXTURE_DIRECTORY
  const fixtureInventory = JSON.parse(
    fs.readFileSync(path.join(fixtureDirectory, "FIXTURES.json"), "utf8"),
  )
  const packageKeys = {}
  const key = (label) => {
    need(!packageKeys[label], "PACKAGE_OPERATION_KEY_REUSE")
    packageKeys[label] = randomBytes(24).toString("base64url")
    fs.writeFileSync(
      path.join(output, "package-operation-keys.json"),
      JSON.stringify(packageKeys),
      { mode: 0o600 },
    )

    return packageKeys[label]
  }
  const safeStatus = (label, value) => {
    receipt.packageSteps.push({
      label,
      uploadId: value.uploadId,
      revision: value.revision,
      phase: value.phase,
      sourceDigest: value.sourceDigest,
      buildDigest: value.buildDigest,
      reviewed: value.reviewed,
      contents: value.contents?.map(({ id, kind }) => ({ id, kind })),
    })
    record()
  }
  const upload = async (filename) => {
    const entry = fixtureInventory.find((item) => item.filename === filename)
    need(entry, "ORIGINAL_PACKAGE_FIXTURE_MISSING")
    const bytes = fs.readFileSync(path.join(fixtureDirectory, filename))
    need(
      sha(bytes) === entry.sha256 &&
        bytes.length === entry.bytes &&
        bytes.length < receipt.authoringCapabilities.archiveBytes,
      "ORIGINAL_PACKAGE_FIXTURE_CHANGED",
    )
    receipt.packageSteps.push({
      label: "original fixture",
      filename,
      sha256: sha(bytes),
      bytes: bytes.length,
      packageId: entry.packageId,
    })
    const begun = (
      await call("begin_package_upload", {
        filename,
        totalBytes: bytes.length,
        sha256: sha(bytes),
        idempotencyKey: key(`${filename}:begin`),
      })
    ).structuredContent.data
    need(
      begun.receivedBytes === 0 &&
        begun.chunkBytes > 0 &&
        begun.chunkBytes <= 24000,
      "PACKAGE_TRANSFER_CONTRACT_INVALID",
    )
    {
      const uploadPackageChunks = async (offset = 0) => {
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
            idempotencyKey: key(`${filename}:chunk:${offset}`),
          })
        ).structuredContent.data
        need(
          result.receivedBytes === offset + chunk.length,
          "PACKAGE_CHUNK_ACK_MISMATCH",
        )

        return uploadPackageChunks(offset + begun.chunkBytes)
      }
      await uploadPackageChunks()
    }
    const complete = (
      await call("complete_package_upload", {
        transferId: begun.transferId,
        idempotencyKey: key(`${filename}:complete`),
      })
    ).structuredContent.data
    safeStatus("upload complete", complete)

    return complete
  }
  let packageStatus = await upload("reviewer-original-complete.tadazz")
  packageStatus = (
    await call("get_package_status", { uploadId: packageStatus.uploadId })
  ).structuredContent.data
  safeStatus("status before build", packageStatus)
  packageStatus = (
    await call("build_package", {
      uploadId: packageStatus.uploadId,
      expectedRevision: packageStatus.revision,
      idempotencyKey: key("complete:build"),
    })
  ).structuredContent.data
  safeStatus("build requested", packageStatus)
  {
    const pollPackageBuild = async (attempt = 0) => {
      if (!(packageStatus.phase === "building" && attempt < 30)) {
        return
      }

      await new Promise((resolve) => {
        setTimeout(resolve, 1500)
      })
      packageStatus = (
        await call("get_package_status", { uploadId: packageStatus.uploadId })
      ).structuredContent.data

      return pollPackageBuild(attempt + 1)
    }
    await pollPackageBuild()
  }
  safeStatus("build terminal state", packageStatus)

  if (packageStatus.phase === "preview-ready") {
    const game = packageStatus.contents.find((item) => item.kind === "game")
    const theme = packageStatus.contents.find(
      (item) =>
        item.kind === "declarative-theme" ||
        item.kind === "sandboxed-react-theme",
    )
    need(game && theme, "PACKAGE_REQUIRED_CONTENT_MISSING")
    const capturedPackagePreview = await call(
      "preview_package",
      {
        uploadId: packageStatus.uploadId,
        expectedRevision: packageStatus.revision,
        gameId: game.id,
        locale: "en",
      },
      true,
    )
    receipt.packagePreview = {
      ok:
        capturedPackagePreview.structuredContent?.ok === true &&
        !capturedPackagePreview.isError,
      uploadId: packageStatus.uploadId,
      revision: packageStatus.revision,
      gameId: game.id,
      errorCode: capturedPackagePreview.structuredContent?.error?.code,
    }

    if (receipt.packagePreview.ok) {
      const url = new URL(
        capturedPackagePreview.structuredContent.data.previewUrl,
      )
      need(url.origin === origin, "PACKAGE_PREVIEW_ORIGIN_REJECTED")
      const response = await page.goto(url.href, {
        waitUntil: "domcontentloaded",
      })
      receipt.packagePreview.firstPartyPageStatus = response?.status()
      receipt.packagePreview.firstPartyPageTitle = (await page.title()).slice(
        0,
        160,
      )
    }

    const capturedPackageExport = await call(
      "export_package",
      {
        uploadId: packageStatus.uploadId,
        expectedRevision: packageStatus.revision,
        idempotencyKey: key("complete:export"),
      },
      true,
    )

    if (
      capturedPackageExport.structuredContent?.ok &&
      !capturedPackageExport.isError
    ) {
      const value = capturedPackageExport.structuredContent.data
      receipt.packageExport = {
        ok: true,
        uploadId: value.uploadId,
        revision: value.revision,
        bytes: value.bytes,
        sha256: value.sha256,
        downloaded: false,
      }

      if (value.downloadUrl) {
        const url = new URL(value.downloadUrl)
        need(url.origin === origin, "PACKAGE_EXPORT_ORIGIN_REJECTED")
        const response = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        })
        need(
          response.status === 200,
          `PACKAGE_EXPORT_DOWNLOAD_FAILED_${response.status}`,
        )
        const bytes = Buffer.from(await response.arrayBuffer())
        need(
          sha(bytes) === value.sha256 && bytes.length === value.bytes,
          "PACKAGE_EXPORT_DIGEST_MISMATCH",
        )
        fs.writeFileSync(
          path.join(output, "reviewer-original-export.tadazz"),
          bytes,
          { mode: 0o600 },
        )
        receipt.packageExport.downloaded = true
      }
    } else {
      receipt.packageExport = {
        ok: false,
        errorCode: capturedPackageExport.structuredContent?.error?.code,
      }
    }

    const installed = await call(
      "install_package",
      {
        uploadId: packageStatus.uploadId,
        expectedRevision: packageStatus.revision,
        selectedContentIds: [theme.id],
        idempotencyKey: key("complete:install-theme-only"),
      },
      true,
    )

    if (installed.structuredContent?.ok && !installed.isError) {
      const value = installed.structuredContent.data
      need(
        Array.isArray(value.installedGameIds) &&
          value.installedGameIds.length === 0,
        "THEME_ONLY_INSTALL_CREATED_GAME",
      )
      receipt.packageInstall = {
        ok: true,
        uploadId: value.uploadId,
        revision: value.revision,
        selectedContentIds: [theme.id],
        installedGameCount: 0,
      }
    } else {
      receipt.packageInstall = {
        ok: false,
        errorCode: installed.structuredContent?.error?.code,
      }
    }
  } else {
    receipt.packageBlockedCases = ["preview_package", "install_package"]
    receipt.packageBuildBlocker = {
      phase: packageStatus.phase,
      uploadId: packageStatus.uploadId,
      revision: packageStatus.revision,
    }
    const capturedQuizExport = await call(
      "export_package",
      {
        uploadId: packageStatus.uploadId,
        expectedRevision: packageStatus.revision,
        idempotencyKey: key("incomplete:export"),
      },
      true,
    )
    receipt.packageExport = {
      ok:
        capturedQuizExport.structuredContent?.ok === true &&
        !capturedQuizExport.isError,
      errorCode: capturedQuizExport.structuredContent?.error?.code,
    }
  }

  // An installed package cannot be deleted by this tool. A second original,
  // uninstalled fixture is the necessary setup for its independent delete case.
  const disposable = await upload("reviewer-original-delete.tadazz")
  const deleted = (
    await call("delete_package_draft", {
      uploadId: disposable.uploadId,
      expectedRevision: disposable.revision,
      idempotencyKey: key("disposable:delete"),
    })
  ).structuredContent.data
  need(deleted.deleted === true, "ORIGINAL_PACKAGE_DELETE_UNCONFIRMED")
  receipt.packageDelete = {
    uploadId: deleted.uploadId,
    revision: deleted.revision,
    deleted: true,
    previouslyInstalled: false,
  }
  stage = "final_native_game_preservation"
  const finalResponse = await fetch(
    `${origin}/api/quizz/${encodeURIComponent(receipt.originalSave.quizId)}`,
    {
      headers: { Authorization: `Bearer ${nativeToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  )
  need(
    finalResponse.status === 200 &&
      sha(JSON.stringify(await finalResponse.json())) ===
        receipt.originalSave.contentSha256,
    "ORIGINAL_NATIVE_SAVE_CHANGED_AFTER_PACKAGE_CASES",
  )
  receipt.nativeSavedGameUnchanged = true
  receipt.successfulUncoveredTools = [
    ...new Set(
      receipt.calls
        .filter((item) => item.ok && item.name !== "get_game_draft")
        .map((item) => item.name),
    ),
  ]
  receipt.reusedSuccessfulTools = [
    "get_authoring_capabilities",
    "list_packages",
  ]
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
