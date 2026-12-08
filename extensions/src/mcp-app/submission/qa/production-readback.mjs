// Read-only recovery and capture of the existing reviewer fixture. No quiz writes.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { createHash, randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"
import { createServer } from "node:http"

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
  context: "first-party UI plus MCP SDK and local AppBridge acceptance host",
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
  path.isAbsolute(process.env.TADAZZ_REVIEW_PRIOR_RECEIPT ?? "") &&
    path.isAbsolute(process.env.TADAZZ_REVIEW_RECOVERED_SAVE_FILE ?? ""),
  "RECOVERY_EVIDENCE_PATHS_REQUIRED",
)
record()
let stage = "preflight",
  browser = undefined,
  loginContext = undefined,
  hostContext = undefined,
  server = undefined,
  mcp = undefined,
  auth = undefined,
  nativeToken = undefined,
  credentials = undefined,
  page = undefined
let currentPacket = undefined,
  widgetHtml = undefined,
  allowedDraft = undefined,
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

async function call(name, args) {
  need(
    new Set([
      "get_game_draft",
      "get_game_draft_summary",
      "list_themes",
      "list_editing_assets",
      "preview_show",
    ]).has(name),
    "READ_ONLY_CONTINUATION_REFUSED_WRITE",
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
  need(item.ok, `TOOL_FAILED_${name}_${item.errorCode ?? "UNKNOWN"}`)

  return result
}

const hostSource = `
import {AppBridge,PostMessageTransport} from "@modelcontextprotocol/ext-apps/app-bridge";
const frame=document.querySelector('iframe');
const bridge=new AppBridge(null,{name:'tadazz-owner-acceptance-harness',version:'0.2.0'},{serverTools:{},openLinks:{}},{hostContext:{locale:'en',theme:'light',availableDisplayModes:['inline']}});
bridge.oncalltool=async p=>{const r=await fetch('/call',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(p)});if(!r.ok)throw Error('Acceptance host refused an out-of-scope request');return r.json();};
bridge.onopenlink=async p=>{if(new URL(p.url).origin!=='https://tadazz.com')throw Error('External destination refused');return {};};
bridge.addEventListener('initialized',async()=>{try{const initial=await(await fetch('/initial')).json();await bridge.sendToolInput({arguments:initial.selection});await bridge.sendToolResult(initial.result);document.documentElement.dataset.hostReady='true';}catch{document.documentElement.dataset.hostFailed='true';}});
window.__reviewHost={dispose:async()=>{await bridge.teardownResource({});await bridge.close();frame.remove();}};
await bridge.connect(new PostMessageTransport(frame.contentWindow,frame.contentWindow));frame.src='/widget';
`

async function startHost(build) {
  const bundle = await build({
    stdin: {
      contents: hostSource,
      resolveDir: mcpRoot,
      sourcefile: "review-host.mjs",
      loader: "js",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
  })
  const javascript = bundle.outputFiles[0].contents
  const uiReads = new Set([
    "preview_show",
    "get_game_draft_summary",
    "list_themes",
    "list_editing_assets",
  ])
  server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store")
    const send = (status, type, data) => {
      response.writeHead(status, { "Content-Type": type })
      response.end(data)
    }

    try {
      if (request.method === "GET" && request.url === "/") {
        return send(
          200,
          "text/html",
          '<!doctype html><meta charset="utf-8"><title>Tadazz SDK acceptance host</title><style>body{margin:0;background:#f4f5f7;font:16px system-ui}header{padding:12px}iframe{display:block;width:1440px;height:1120px;border:0;background:white}</style><header>Actual Tadazz MCP response in an owner test host — not a ChatGPT or Claude session</header><iframe id="tadazz-response" title="Actual Tadazz app response" sandbox="allow-scripts"></iframe><script type="module" src="/host.js"></script>',
        )
      }

      if (request.method === "GET" && request.url === "/host.js") {
        return send(200, "text/javascript", javascript)
      }

      if (request.method === "GET" && request.url === "/widget") {
        return send(200, "text/html", widgetHtml)
      }

      if (request.method === "GET" && request.url === "/initial") {
        return send(200, "application/json", JSON.stringify(currentPacket))
      }

      if (request.method === "POST" && request.url === "/call") {
        need(request.headers.origin === auth.hostOrigin, "HOST_ORIGIN_REJECTED")
        let body = ""
        for await (const chunk of request) {
          body += chunk
          need(body.length <= 65536, "HOST_BODY_TOO_LARGE")
        }
        const parsed = JSON.parse(body)
        need(uiReads.has(parsed.name), "HOST_WRITE_NOT_ENABLED")

        if (parsed.name !== "list_themes") {
          need(
            parsed.arguments?.draftId === allowedDraft,
            "HOST_DRAFT_REJECTED",
          )
        }

        const result = await mcp.callTool(parsed)
        receipt.uiCalls.push({
          name: parsed.name,
          ok: result.structuredContent?.ok === true && !result.isError,
          revision: result.structuredContent?.data?.revision,
        })

        return send(200, "application/json", JSON.stringify(result))
      }

      send(404, "text/plain", "Not found")
    } catch {
      if (!response.headersSent) {
        send(403, "text/plain", "Acceptance scope refused")
      }
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  auth.hostOrigin = `http://127.0.0.1:${server.address().port}`
}

async function previewAndCapture(
  capturePage,
  revision,
  { title, filename, chapterId },
) {
  const selection = {
    contractVersion: "0.1.0",
    selectionVersion: 3,
    draftId: allowedDraft,
    expectedRevision: revision,
    context: {
      mode: "demo",
      role: "spectator",
      locale: "en",
      reducedMotion: false,
      join: "unavailable-demo",
      actions: "synthetic-only",
    },
  }

  if (chapterId) {
    selection.chapterId = chapterId
  }

  const result = await call("preview_show", selection)
  const inventory = result._meta?.["tadazz/full-show-v3"]?.inventory
  need(
    inventory && Array.isArray(inventory.chapters),
    "RETURNED_CHAPTER_INVENTORY_MISSING",
  )

  if (chapterId) {
    need(inventory.selectedChapterId === chapterId, "SELECTED_CHAPTER_MISMATCH")
  }

  need(
    result.structuredContent.data.revision === revision,
    "PREVIEW_REVISION_MISMATCH",
  )
  currentPacket = { selection, result }
  await capturePage.goto(auth.hostOrigin, { waitUntil: "domcontentloaded" })
  await capturePage
    .locator('html[data-host-ready="true"]')
    .waitFor({ timeout: 30000 })
  const frame = capturePage.frameLocator("#tadazz-response")
  await frame
    .getByText(title, { exact: true })
    .first()
    .waitFor({ state: "visible", timeout: 30000 })
  await frame
    .locator(".widget-native-stage [data-full-show-chapter]")
    .waitFor({ state: "visible", timeout: 30000 })
  await frame
    .locator(".widget-header-actions button:not(:disabled)")
    .first()
    .waitFor({ state: "visible", timeout: 20000 })
  await capturePage.waitForTimeout(6500)
  const target = path.join(output, filename)
  await capturePage.locator("#tadazz-response").screenshot({ path: target })
  const png = fs.readFileSync(target)
  need(png.readUInt32BE(16) >= 1000, "SCREENSHOT_TOO_NARROW")
  receipt.screenshots.push({
    filename,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    sha256: sha(png),
    revision,
    selectedChapterId: inventory.selectedChapterId,
    source: "actual server response in local SDK AppBridge host",
  })
  record()
  await capturePage.evaluate(() => window.__reviewHost.dispose())

  return inventory
}

try {
  const requireExtensions = createRequire(
    path.join(repo, "extensions/package.json"),
  )
  const requireMcp = createRequire(path.join(mcpRoot, "package.json"))
  const { chromium } = requireExtensions("@playwright/test")
  const { build } = requireExtensions("esbuild")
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

  stage = "recover_prior_evidence"
  const priorBytes = fs.readFileSync(process.env.TADAZZ_REVIEW_PRIOR_RECEIPT)
  need(
    sha(priorBytes) ===
      "62b24b49ccce09c38b12aba8e3f07fbefe68927281054b41a4dc4ff9d28bd23a",
    "PRIOR_EVIDENCE_CHANGED",
  )
  const prior = JSON.parse(priorBytes)
  const recoveryBytes = fs.readFileSync(
    process.env.TADAZZ_REVIEW_RECOVERED_SAVE_FILE,
  )
  need(
    sha(recoveryBytes) ===
      "2defaa7d508ab06aa04cb9df00221e6af8f850297839ac4243f57a151867edbf",
    "RECOVERED_SAVE_EVIDENCE_CHANGED",
  )
  const recovery = JSON.parse(recoveryBytes)
  const saved = recovery.data
  need(
    prior.release === receipt.release &&
      recovery.accountId === expectedAccount &&
      recovery.source === "issuer-durable-native-save-record" &&
      recovery.state === "saved",
    "RECOVERY_SCOPE_MISMATCH",
  )
  need(
    saved.draftId === prior.draftId &&
      saved.revision === 3 &&
      Number.isSafeInteger(saved.savedRevision) &&
      saved.savedRevision >= 1 &&
      typeof saved.quizId === "string" &&
      new URL(saved.studioUrl).origin === origin,
    "RECOVERY_OUTCOME_INVALID",
  )
  need(
    prior.calls.some(
      (item) =>
        item.name === "save_game" &&
        item.ok === true &&
        item.revision === saved.revision,
    ),
    "PRIOR_SAVE_SUCCESS_MISSING",
  )
  receipt.priorEvidence = {
    sha256: sha(priorBytes),
    status: prior.status,
    failedAssertion: prior.failure,
  }
  receipt.saveRecovery = {
    source: recovery.source,
    receiptSha256: recovery.sourceReceiptSha256,
    projectedOutcomeSha256: sha(recoveryBytes),
    data: saved,
  }
  receipt.mode = "read-only continuation; no create, edit, undo or save calls"
  receipt.tools = discovered.tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    annotations: tool.annotations,
  }))
  const fixture = JSON.parse(
    fs.readFileSync(
      path.join(mcpRoot, "submission/fixtures/review-quiz.json"),
      "utf8",
    ),
  )
  allowedDraft = saved.draftId
  receipt.draftId = allowedDraft
  stage = "existing_draft_read"
  const draft = (await call("get_game_draft", { draftId: allowedDraft }))
    .structuredContent.data
  const content = JSON.parse(draft.authoredShowJson)
  need(
    draft.revision === saved.revision &&
      content.title === fixture.title &&
      content.cards.length === 5 &&
      fixture.cards.every((card) =>
        content.cards.some((found) => found.question === card.question),
      ),
    "EXISTING_DRAFT_MISMATCH",
  )
  stage = "native_saved_game_readback"
  const savedResponse = await fetch(
    `${origin}/api/quizz/${encodeURIComponent(saved.quizId)}`,
    {
      headers: { Authorization: `Bearer ${nativeToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  )
  need(savedResponse.status === 200, "SAVED_GAME_READBACK_FAILED")
  const savedData = await savedResponse.json()
  const savedText = JSON.stringify(savedData)
  need(
    savedText.includes(fixture.title) &&
      fixture.cards.every((card) => savedText.includes(card.question)),
    "SAVED_GAME_CONTENT_MISMATCH",
  )
  fs.writeFileSync(
    path.join(output, "native-saved-game-readback.json"),
    `${JSON.stringify(savedData, null, 2)}\n`,
    { mode: 0o600 },
  )
  receipt.nativeSavedGameReadback = {
    verified: true,
    title: fixture.title,
    originalQuestionsVerified: 5,
    nativeRevision: saved.savedRevision,
    sourceDraftRevision: saved.revision,
    contentSha256: sha(savedText),
  }
  record()
  stage = "settled_read_only_previews"
  const resource = await mcp.readResource({
    uri: "ui://tadazz/full-show/v3.html",
  })
  widgetHtml = resource.contents.find(
    (item) => typeof item.text === "string",
  )?.text
  need(widgetHtml, "WIDGET_RESOURCE_UNAVAILABLE")
  await startHost(build)
  hostContext = await browser.newContext({
    locale: "en-GB",
    viewport: { width: 1440, height: 1180 },
    recordVideo: { dir: output, size: { width: 1440, height: 1180 } },
  })
  const hostPage = await hostContext.newPage()
  const inventory = await previewAndCapture(hostPage, draft.revision, {
    title: fixture.title,
    filename: "01-settled-question-1.png",
    chapterId: undefined,
  })
  need(inventory.chapters.length >= 3, "THREE_RETURNED_CHAPTERS_REQUIRED")
  receipt.returnedChapterSelection = {
    source: "preview_show._meta[tadazz/full-show-v3].inventory",
    chapterIds: inventory.chapters.slice(0, 3).map((chapter) => chapter.id),
  }
  {
    const serialValues = [1, 2]
    const captureSettledQuestions = async (serialPosition = 0) => {
      if (serialPosition >= serialValues.length) {
        return
      }

      const index = serialValues[serialPosition]

      const chapterId = inventory.chapters[index].id
      need(typeof chapterId === "string", "RETURNED_CHAPTER_ID_MISSING")
      await previewAndCapture(hostPage, draft.revision, {
        title: fixture.title,
        filename: `0${index + 1}-settled-question-${index + 1}.png`,
        chapterId,
      })

      return captureSettledQuestions(serialPosition + 1)
    }
    await captureSettledQuestions()
  }
  const after = (await call("get_game_draft", { draftId: allowedDraft }))
    .structuredContent.data
  need(
    after.revision === draft.revision &&
      after.authoredShowJson === draft.authoredShowJson,
    "READ_ONLY_CAPTURE_CHANGED_DRAFT",
  )
  need(
    receipt.uiCalls.every((item) => item.ok),
    "READ_ONLY_UI_TOOL_FAILURE",
  )
  receipt.draftUnchanged = true
  await hostContext.close()
  hostContext = undefined
  receipt.videos = fs
    .readdirSync(output)
    .filter((name) => name.endsWith(".webm"))
    .map((filename) => ({
      filename,
      sha256: sha(fs.readFileSync(path.join(output, filename))),
      context:
        "read-only local SDK acceptance host; not a ChatGPT/Claude recording",
      playbackVerified: false,
    }))
  receipt.status = "passed"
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
    receipt.status === "passed" &&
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
