/* oxlint-disable no-await-in-loop -- Review provisioning and durable seed receipts are intentionally sequential to avoid duplicate creations. */
/**
 * Isolated Studio review runtime. Uses the actual native host, account service,
 * tenant storage and socket server. Never loads a production .env or config.
 *
 * Activation belongs to the release coordinator. Run via the checkout's tsx
 * with --state-dir, --site-dist and --origin; see the ops runbook.
 */
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
} from "node:crypto"
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { dirname, isAbsolute, join, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"

export const REVIEW_LABEL = "סביבת בדיקה — השינויים נשמרים כאן בלבד"

export const REVIEW_FORMAT = "tadazz-studio-review-v1"

export const REVIEW_THEMES = [
  ["royal-quiz", "Royal Quiz"],
  ["neon-arcade", "Neon Arcade"],
  ["mystery-noir", "Mystery Noir"],
  ["sports-arena", "Sports Arena"],
  ["magic-storybook", "Magic Storybook"],
  ["retro-tv", "Retro TV"],
] as const

export interface ReviewOptions {
  stateDir: string
  siteDist: string
  publicDir: string
  origin: string
  port: number
}

interface Reviewer {
  email: string
  password: string
}
interface ReviewSecrets {
  format: typeof REVIEW_FORMAT
  jwt: string
  managerPassword: string
  keyId: string
  signingPrivateKeyPem: string
  ticketEncryptionKey: string
  reviewer: Reviewer
  boundaryReviewer: Reviewer
}
interface SeedReceipt {
  format: typeof REVIEW_FORMAT
  completed: boolean
  games: Array<{ themeId: string; quizId: string; subject: string }>
}
const digest = (body: Uint8Array | string) =>
  createHash("sha256").update(body).digest("hex")
const within = (child: string, parent: string) =>
  child === parent || child.startsWith(parent + sep)

export function assertCanonicalPath(path: string, mustExist = true): string {
  if (!isAbsolute(path) || resolve(path) !== path) {
    throw Error("An absolute canonical path is required")
  }

  let current = path

  while (!existsSync(current)) {
    if (mustExist || dirname(current) === current) {
      throw Error("Required directory is unavailable")
    }

    current = dirname(current)
  }

  if (realpathSync(current) !== current) {
    throw Error("Symlinked review paths are not allowed")
  }

  let cursor = current

  while (dirname(cursor) !== cursor) {
    if (lstatSync(cursor).isSymbolicLink()) {
      throw Error("Symlinked review paths are not allowed")
    }

    cursor = dirname(cursor)
  }

  return path
}

/** Each review origin is paired with its own retained or disposable state. */
export function validateReviewTarget(
  options: Pick<ReviewOptions, "origin" | "stateDir" | "port">,
): "public-guest" | "loopback-qa" {
  if (
    options.origin === "https://studio-review-130-110-238-163.nip.io" &&
    options.stateDir ===
      "/mnt/development/runtime/studio-review-public-guest-20261201"
  ) {
    return "public-guest"
  }

  if (
    options.origin === "https://127.0.0.1:4391" &&
    options.port === 4391 &&
    options.stateDir === "/mnt/development/runtime/studio-review-v5-qa-20261201"
  ) {
    return "loopback-qa"
  }

  throw Error(
    "Guest review origin and state must match a dedicated review target",
  )
}

/** Consent remains scoped to either of the two isolated review targets. */
export function reviewMcpScopes(
  options: Pick<ReviewOptions, "origin" | "stateDir" | "port">,
) {
  validateReviewTarget(options)

  return [
    "tadazz.drafts.read",
    "tadazz.drafts.write",
    "tadazz.catalog.read",
    "tadazz.library.write",
  ] as const
}

export function validateReviewOptions(options: ReviewOptions): ReviewOptions {
  validateReviewTarget(options)
  const origin = new URL(options.origin)
  const hostname = origin.hostname.replace(/\.$/u, "")

  if (
    origin.protocol !== "https:" ||
    origin.origin !== options.origin ||
    origin.username ||
    origin.password ||
    hostname === "tadazz.com" ||
    hostname.endsWith(".tadazz.com")
  ) {
    throw Error("Review requires its own non-Tadazz HTTPS origin")
  }

  if (
    !Number.isInteger(options.port) ||
    options.port < 1024 ||
    options.port > 65535
  ) {
    throw Error("Review port must be an unprivileged TCP port")
  }

  assertCanonicalPath(options.stateDir, false)
  assertCanonicalPath(options.siteDist)
  assertCanonicalPath(options.publicDir)

  if (
    !/^studio-review-[a-zA-Z0-9_-]+$/u.test(
      options.stateDir.split(sep).at(-1) ?? "",
    )
  ) {
    throw Error("Dedicated state directory must be named studio-review-...")
  }

  for (const assets of [options.siteDist, options.publicDir]) {
    if (within(options.stateDir, assets) || within(assets, options.stateDir)) {
      throw Error("Private review state and served assets must be disjoint")
    }
  }

  if (
    !lstatSync(options.siteDist).isDirectory() ||
    !lstatSync(options.publicDir).isDirectory() ||
    !existsSync(join(options.siteDist, "index.html"))
  ) {
    throw Error("A compiled site directory with index.html is required")
  }

  return Object.freeze({ ...options })
}

function privateFile(path: string): string {
  const info = lstatSync(path)

  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1 ||
    (info.mode & 0o077) !== 0 ||
    (typeof process.getuid === "function" && info.uid !== process.getuid())
  ) {
    throw Error("Review private file ownership or permissions rejected")
  }

  return readFileSync(path, "utf8")
}
function writePrivate(path: string, value: unknown, first = false) {
  const text = `${JSON.stringify(value, null, 2)}\n`

  if (first) {
    writeFileSync(path, text, { flag: "wx", mode: 0o600 })

    return
  }

  if (existsSync(path)) {
    privateFile(path)
  }

  const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`
  writeFileSync(temporary, text, { flag: "wx", mode: 0o600 })
  renameSync(temporary, path)
}

export function initializeReviewState(options: ReviewOptions): ReviewSecrets {
  validateReviewOptions(options)
  const marker = join(options.stateDir, ".studio-review.json")

  if (existsSync(options.stateDir)) {
    const info = lstatSync(options.stateDir)

    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (typeof process.getuid === "function" && info.uid !== process.getuid())
    ) {
      throw Error("Review state ownership rejected")
    }

    if (!existsSync(marker) && readdirSync(options.stateDir).length) {
      throw Error("Refusing an existing unmarked state directory")
    }
  } else {
    mkdirSync(options.stateDir, { recursive: true, mode: 0o700 })
  }

  chmodSync(options.stateDir, 0o700)

  if (!existsSync(marker)) {
    writePrivate(
      marker,
      {
        format: REVIEW_FORMAT,
        stateDir: options.stateDir,
        origin: options.origin,
      },
      true,
    )
  } else {
    const known = JSON.parse(privateFile(marker)) as {
      format: unknown
      stateDir: unknown
      origin: unknown
    }

    if (
      known.format !== REVIEW_FORMAT ||
      known.stateDir !== options.stateDir ||
      known.origin !== options.origin
    ) {
      throw Error(
        "Review state marker does not match this origin and directory",
      )
    }
  }

  const secretFile = join(options.stateDir, "credentials.json")

  if (existsSync(secretFile)) {
    const value = JSON.parse(privateFile(secretFile)) as ReviewSecrets

    /* oxlint-disable typescript/no-unnecessary-condition -- A TS cast does not validate persisted JSON; retain these runtime guards. */
    if (
      value.format !== REVIEW_FORMAT ||
      value.jwt?.length < 64 ||
      value.reviewer?.password?.length < 24 ||
      value.boundaryReviewer?.password?.length < 24 ||
      !/^[A-Za-z0-9_-]{43}$/u.test(value.ticketEncryptionKey)
    ) {
      throw Error("Stored review credentials are invalid")
    }

    return value
  }

  if (existsSync(join(options.stateDir, "config"))) {
    throw Error(
      "Existing review config requires its retained credential receipt",
    )
  }

  const { privateKey } = generateKeyPairSync("ed25519")
  const value: ReviewSecrets = {
    format: REVIEW_FORMAT,
    jwt: randomBytes(48).toString("base64url"),
    managerPassword: randomBytes(32).toString("base64url"),
    keyId: `studio-review-${randomBytes(8).toString("hex")}`,
    signingPrivateKeyPem: privateKey.export({ format: "pem", type: "pkcs8" }),
    ticketEncryptionKey: randomBytes(32).toString("base64url"),
    reviewer: {
      email: "reviewer@studio-review.invalid",
      password: randomBytes(24).toString("base64url"),
    },
    boundaryReviewer: {
      email: "isolation@studio-review.invalid",
      password: randomBytes(24).toString("base64url"),
    },
  }
  writePrivate(secretFile, value, true)

  return value
}

export function configureReviewEnvironment(
  options: ReviewOptions,
  secrets: ReviewSecrets,
) {
  // Whitelist application configuration instead of inheriting live provider or
  // account credentials. No secret value is printed or copied from another app.
  for (const name of Object.keys(process.env)) {
    if (
      /^(TADAZZ_|VITE_TADAZZ_|CREEM_|PADDLE_|RESEND_|GOOGLE_|APPLE_|TWILIO_|YEMOT_|JWT_SECRET$|MANAGER_PASSWORD$|CONFIG_PATH$)/u.test(
        name,
      )
    ) {
      Reflect.deleteProperty(process.env, name)
    }
  }
  Object.assign(process.env, {
    NODE_ENV: "production",
    CONFIG_PATH: join(options.stateDir, "config"),
    JWT_SECRET: secrets.jwt,
    MANAGER_PASSWORD: secrets.managerPassword,
    SOCKET_PORT: String(options.port),
    TADAZZ_SITE_ENABLED: "true",
    TADAZZ_SITE_DIST_DIR: options.siteDist,
    TADAZZ_ACCOUNTS_ENABLED: "true",
    TADAZZ_INLINE_GAME_PREVIEW_ENABLED: "true",
    TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED: "true",
    TADAZZ_APPLICATION_PREVIEW_DIR: join(
      options.siteDist,
      "tadazz-application-runtime",
    ),
    TADAZZ_C1_CREATION_PROTOTYPE: "true",
    TADAZZ_BILLING_ENABLED: "false",
    TADAZZ_PRICING_PUBLISHED: "false",
    TADAZZ_PACKAGE_RUNTIME_ENABLED: "false",
    TADAZZ_PACKAGE_INSTALLER_ENABLED: "true",
    // Existing account startup requires a mail setting. These are inert labels,
    // never provider credentials. Review-only mail routes are closed below.
    RESEND_API_KEY: "disabled-studio-review-no-provider",
    TADAZZ_AUTH_EMAIL_FROM: "Studio Review <no-mail@studio-review.invalid>",
  })
}

const blockedAccountPaths = new Set([
  "/api/accounts/register",
  "/api/accounts/verify",
  "/api/accounts/resend",
  "/api/accounts/forgot",
  "/api/accounts/reset",
])

export function blockedReviewRequest(pathname: string): boolean {
  let path = ""

  try {
    path = decodeURIComponent(pathname).replace(/\/+$/u, "")
  } catch {
    return true
  }

  return (
    blockedAccountPaths.has(path) ||
    path === "/api/contact" ||
    path.startsWith("/api/telephony/") ||
    path === "/api/telephony" ||
    path.startsWith("/api/billing/checkout") ||
    path.startsWith("/api/billing/webhook")
  )
}

export function reviewResponse(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set("X-Tadazz-Environment", "review")
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")

  if ((headers.get("content-type") ?? "").includes("text/html")) {
    headers.set("Cache-Control", "no-store")
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const reviewMetadata = () =>
  Response.json(
    { review: true, label: REVIEW_LABEL },
    {
      headers: { "Cache-Control": "no-store" },
    },
  )
function safeFailure(message: string, status = 403) {
  return Response.json(
    { error: message, review: true },
    { status, headers: { "Cache-Control": "no-store" } },
  )
}

// Completes only the internal redirect returned by the real media auth route.
// Caddy does not implement nginx X-Accel-Redirect, so the review adapter uses
// the same safe native media reader after that route has authorized the cookie.
//
async function completeAuthorizedMedia(request: Request, response: Response) {
  const redirect = response.headers.get("X-Accel-Redirect")

  if (!redirect) {
    return response
  }

  const match = /^\/__private_media\/([0-9a-f-]{36})\/media\/([^/]+)$/iu.exec(
    redirect,
  )

  if (response.status !== 200 || !match) {
    return safeFailure("not-found", 404)
  }

  const { readAccountMedia, allowedMediaName } =
    await import("../../packages/socket/src/services/media-read")

  if (!allowedMediaName(match[2])) {
    return safeFailure("not-found", 404)
  }

  const media = await readAccountMedia(match[1], match[2])

  if (!media) {
    return safeFailure("not-found", 404)
  }

  const headers = new Headers(response.headers)
  headers.delete("X-Accel-Redirect")
  headers.set("Content-Type", media.type)
  headers.set("Accept-Ranges", "bytes")
  headers.set("Cache-Control", "private, no-store")
  const bytes = Uint8Array.from(media.bytes)
  let start = 0,
    end = bytes.length - 1,
    status = 200
  const range = request.headers.get("Range")

  if (range && !request.headers.has("If-Range")) {
    const parsed = /^bytes=(\d*)-(\d*)$/u.exec(range)

    if (parsed && (parsed[1] || parsed[2])) {
      if (parsed[1]) {
        start = Number(parsed[1])
        end = parsed[2] ? Math.min(Number(parsed[2]), end) : end
      } else {
        start = Math.max(0, bytes.length - Number(parsed[2]))
      }

      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= bytes.length
      ) {
        headers.set("Content-Range", `bytes */${bytes.length}`)

        return new Response(null, { status: 416, headers })
      }

      status = 206
      headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`)
    }
  }

  const body = bytes.slice(start, end + 1)
  headers.set("Content-Length", String(body.byteLength))

  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers,
  })
}

async function installBuiltinAssets(options: ReviewOptions) {
  const [
    { createBuiltinAssetResolver },
    { REVIEWED_BUILTIN_ASSETS },
    { installAccountPreviewBuiltinAssets },
  ] = await Promise.all([
    import("../src/mcp-app/native-host/builtin-asset-policy"),
    import("../src/mcp-app/native-host/reviewed-builtin-assets"),
    import("../src/server/api/account-preview-builtins"),
  ])
  const pinMap = new Map<
    string,
    { path: string; bytes: number; sha256: string }
  >()
  for (const asset of REVIEWED_BUILTIN_ASSETS) {
    const pin = {
      path: `packages/web/public${asset.url}`,
      bytes: asset.bytes,
      sha256: asset.sha256,
    }
    const known = pinMap.get(pin.path)

    if (known && (known.bytes !== pin.bytes || known.sha256 !== pin.sha256)) {
      throw Error("Conflicting reviewed public artifact identity")
    }

    pinMap.set(pin.path, pin)
  }
  const pins = [...pinMap.values()]
  const verify = (pin: { path: string; bytes: number; sha256: string }) => {
    const relativePath = pin.path.replace(/^packages\/web\/public\//u, "")

    if (
      !relativePath ||
      relativePath === pin.path ||
      relativePath
        .split("/")
        .some((part) => !part || part === "." || part === "..")
    ) {
      return false
    }

    const file = join(options.publicDir, ...relativePath.split("/"))

    try {
      assertCanonicalPath(file)
      const info = lstatSync(file)

      // Immutable public asset hardlinks are accepted only after exact byte/hash
      // verification. Private credentials/config are never hardlinked.
      return (
        info.isFile() &&
        info.size === pin.bytes &&
        digest(readFileSync(file)) === pin.sha256
      )
    } catch {
      return false
    }
  }
  for (const pin of pins) {
    if (!verify(pin)) {
      throw Error("Reviewed built-in artifact is missing or changed")
    }
  }
  // Canonical URLs are checked-in public artwork identities, not service origin
  // or a fetch destination. The existing policy deliberately fixes this value.
  const assets = createBuiltinAssetResolver({
    origin: "https://tadazz.com",
    publicAssets: pins,
    verifyCurrentAsset: verify,
  })
  installAccountPreviewBuiltinAssets(assets)

  return { assets, inventory: REVIEWED_BUILTIN_ASSETS }
}

export async function createReviewSample(
  themeId: string,
  name: string,
  mediaUrl: string,
) {
  const [
    { quizzValidator },
    { createDefaultQuizExtrasV2, quizExtrasV2Schema, sceneConfigSchema },
    { computeCanonicalBaseDigest },
  ] = await Promise.all([
    import("../../packages/common/src/validators/quizz"),
    import("../src/core/studio-timeline-schema"),
    import("../src/core/digest"),
  ])
  const quizz = quizzValidator.parse({
    gameMode: "quiz",
    subject: `בדיקת הסטודיו · ${name}`,
    questions: [
      {
        type: "single",
        playMode: "quiz",
        question: "איזה צבע מתקבל מערבוב כחול וצהוב?",
        answers: ["ירוק", "סגול", "כתום", "אדום"],
        solutions: [0],
        cooldown: 2,
        time: 30,
      },
      {
        type: "single",
        playMode: "survey",
        question: "מה תרצו להוסיף לערב המשחק שלנו?",
        answers: ["מוזיקה", "חידות", "סיפור משותף", "אתגר קבוצתי"],
        solutions: [],
        cooldown: 2,
        time: 20,
      },
    ],
  })
  const questionIds = [randomUUID(), randomUUID()]
  const extras = createDefaultQuizExtrasV2(
    "studio-review-template",
    questionIds,
    computeCanonicalBaseDigest(quizz),
  )
  extras.defaults = {
    ...extras.defaults,
    presentationLocale: "he",
    showTheme: {
      id: themeId,
      version: "1.1.0",
      overrides: {},
    },
  }
  const timeline: Array<Record<string, unknown>> = []
  const scene = (kind: string, config: Record<string, unknown>) => {
    const id = randomUUID()
    const parsed = sceneConfigSchema.parse({
      id,
      kind,
      advance: "manual",
      ...config,
    })
    extras.scenes[id] = parsed
    timeline.push({ id: randomUUID(), kind, sceneId: id })
  }
  scene("opening", {
    title: "ברוכים הבאים לסטודיו החדש",
    subtitle: "כל רכיב בתצוגה הוא חלק מהמשחק",
    durationMs: 5000,
  })
  scene("countdown", { title: "מוכנים להתחיל?", durationSeconds: 10 })
  timeline.push({
    id: randomUUID(),
    kind: "question",
    questionId: questionIds[0],
  })
  scene("transition", {
    title: "ממשיכים יחד",
    description: "מסך מעבר בין השאלות",
    durationMs: 5000,
  })
  timeline.push({
    id: randomUUID(),
    kind: "question",
    questionId: questionIds[1],
  })
  scene("animation", {
    preset: "interlude",
    subtitle: "רגע של הפתעה",
    durationMs: 3000,
  })
  scene("media", {
    title: "מקום לסיפור שלכם",
    mediaType: "image",
    mediaUrl,
    mediaFit: "contain",
    durationMs: 5000,
  })
  scene("interimResults", { title: "תוצאות ביניים", durationMs: 5000 })
  scene("answerRecap", {
    title: "מה בחרנו יחד?",
    startQuestionId: questionIds[0],
    durationMs: 8000,
  })
  scene("leaderboard", { title: "לוח המובילים", durationMs: 5000 })
  scene("closing", {
    title: "תודה שהשתתפתם!",
    subtitle: "נתראה במשחק הבא",
    durationMs: 5000,
  })

  return { quizz, extras: quizExtrasV2Schema.parse({ ...extras, timeline }) }
}

async function provisionReviewers(secrets: ReviewSecrets) {
  const [auth, directory] = await Promise.all([
    import("../../packages/socket/src/services/account-auth"),
    import("../../packages/socket/src/services/account-directory"),
  ])
  for (const credentials of [secrets.reviewer, secrets.boundaryReviewer]) {
    let user = auth.accountForEmail(credentials.email)

    user ??= await auth.registerAccount(credentials.email, credentials.password)

    if (!user.verified) {
      const code = auth.issueCode(user.id, "verify")
      user = auth.consumeCode(credentials.email, "verify", code)
    }

    if (!user?.verified) {
      throw Error("Review account provisioning failed")
    }

    directory.ensureAccountStorage(user.id)
  }
}

// oxlint-disable-next-line max-params -- Preserve the recovered activation initializer context and optional guest receipt contract.
async function seedReviewGames(
  options: ReviewOptions,
  secrets: ReviewSecrets,
  nativeFetch: (request: Request) => Promise<Response>,
  inventory: ReadonlyArray<{
    url: string
    purpose: string
    families: readonly string[]
  }>,
  receiptPath = join(options.stateDir, "sample-games.json"),
  guestLogin?: Response,
) {
  const receipt: SeedReceipt = existsSync(receiptPath)
    ? (JSON.parse(privateFile(receiptPath)) as SeedReceipt)
    : { format: REVIEW_FORMAT, completed: false, games: [] }

  // oxlint-disable-next-line typescript/no-unnecessary-condition -- Persisted receipts require their existing runtime format check.
  if (receipt.format !== REVIEW_FORMAT || !Array.isArray(receipt.games)) {
    throw Error("Review seed receipt is invalid")
  }

  if (receipt.completed) {
    return receipt
  }

  const login =
    guestLogin ??
    (await nativeFetch(
      new Request(`${options.origin}/api/accounts/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(secrets.reviewer),
      }),
    ))

  if (!login.ok) {
    throw Error("Normal review-account password login failed")
  }

  const { token } = (await login.json()) as { token?: string }

  if (!token) {
    throw Error("Review account session was not issued")
  }

  const call = (path: string, body?: unknown) =>
    nativeFetch(
      new Request(options.origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const listed = await call("/api/quizz")

  if (!listed.ok) {
    throw Error("Review account catalogue read failed")
  }

  const existing = (
    (await listed.json()) as { quizz: Array<{ id: string; subject: string }> }
  ).quizz
  for (const [themeId, name] of REVIEW_THEMES) {
    if (receipt.games.some((game) => game.themeId === themeId)) {
      continue
    }

    const subject = `בדיקת הסטודיו · ${name}`
    // A startup interrupted just after storage commit may not yet have written
    // its receipt. Adopt only this account's named sample, never overwrite it.
    const retained = existing.find((game) => game.subject === subject)
    let quizId = retained?.id

    if (!quizId) {
      const asset = inventory.find(
        (item) =>
          item.purpose === "background" && item.families.includes(themeId),
      )

      if (!asset) {
        throw Error("Theme sample artwork is unavailable")
      }

      const sample = await createReviewSample(themeId, name, asset.url)
      const response = await call("/api/extensions/quizzes", sample)

      if (response.status !== 201) {
        throw Error(`Review sample creation failed: HTTP ${response.status}`)
      }

      const created = (await response.json()) as { quizId: string }
      ;({ quizId } = created)
    }

    if (!quizId) {
      throw Error("Review sample storage returned no identity")
    }

    receipt.games.push({ themeId, quizId, subject })
    writePrivate(receiptPath, receipt)
  }
  receipt.completed = true
  writePrivate(receiptPath, receipt)

  return receipt
}

type ReviewEntryLocale = "en" | "he"

function reviewEntryLocale(
  value: string | null | undefined,
): ReviewEntryLocale | undefined {
  const language = value?.trim().toLowerCase().split("-")[0]
  return language === "en" || language === "he" ? language : undefined
}

/** The guest entry page keeps language selection separate from authentication. */
export function renderReviewGuestEntry(
  nonce: string,
  requestedLanguage: string | null,
  acceptLanguage?: string,
): string {
  const requested = reviewEntryLocale(requestedLanguage)
  const preferred = acceptLanguage
    ?.split(",")
    .map((entry) => reviewEntryLocale(entry.split(";")[0]))
    .find((entry) => entry !== undefined)
  const initial = requested ?? preferred ?? "en"
  return `<!doctype html>
<html lang="${initial}" dir="${initial === "he" ? "rtl" : "ltr"}">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tadazz Studio</title>
<style>
body{font:16px system-ui,sans-serif;color:#272231;background:#f7f7fb;display:grid;place-items:center;min-height:100vh;margin:0}
main{text-align:center;padding:24px;max-width:360px}h1{font-size:24px}p{color:#675d72}
.languages{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
button{background:#7151d3;color:white;border:0;border-radius:999px;padding:12px 24px;min-height:44px;font:inherit;font-weight:600;cursor:pointer}
button[disabled]{opacity:.6;cursor:wait}button:focus-visible{outline:3px solid #272231;outline-offset:3px}
#retry{margin-top:16px}
</style>
<main><h1>Tadazz Studio</h1>
<p id="status" role="status" aria-live="polite">${initial === "he" ? "בחרו שפה לפתיחת הסטודיו" : "Choose your language to open the Studio"}</p>
<div class="languages"><button id="en" type="button" lang="en" dir="ltr">English</button><button id="he" type="button" lang="he" dir="rtl">עברית</button></div>
<button id="retry" type="button" hidden>${initial === "he" ? "נסו שוב" : "Try again"}</button>
</main>
<script nonce="${nonce}">
const requested = ${JSON.stringify(requested ?? null)};
const status = document.getElementById("status");
const retry = document.getElementById("retry");
const buttons = [document.getElementById("en"), document.getElementById("he")];
const texts = {
  en: {choose:"Choose your language to open the Studio",opening:"Opening the Studio…",error:"Unable to open the Studio right now.",retry:"Try again"},
  he: {choose:"בחרו שפה לפתיחת הסטודיו",opening:"פותחים את הסטודיו…",error:"לא ניתן לפתוח את הסטודיו כרגע.",retry:"נסו שוב"}
};
function normalize(value){const key=String(value||"").trim().toLowerCase().split("-")[0];return key==="en"||key==="he"?key:null;}
let saved=null;
try{saved=normalize(localStorage.getItem("i18nextLng"));}catch{}
let language=requested||saved||(navigator.languages||[navigator.language]).map(normalize).find(Boolean)||${JSON.stringify(initial)};
let busy=false;
function setLanguage(next){language=next;document.documentElement.lang=next;document.documentElement.dir=next==="he"?"rtl":"ltr";retry.textContent=texts[next].retry;}
setLanguage(language);
status.textContent=texts[language].choose;
async function openStudio(next){
  if(busy)return;
  busy=true;setLanguage(next);retry.hidden=true;buttons.forEach(button=>button.disabled=true);status.textContent=texts[language].opening;
  try{
    localStorage.setItem("i18nextLng",language);
    const token=localStorage.getItem("token");
    if(token&&localStorage.getItem("tadazz-review-guest-v1")==="1"){
      const existing=await fetch("/api/quizz",{headers:{Authorization:"Bearer "+token},cache:"no-store"});
      if(existing.ok){location.replace("/studio/games");return;}
    }
    const response=await fetch("/api/review-guest-session",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",cache:"no-store",credentials:"same-origin"});
    if(!response.ok)throw Error("Guest unavailable");
    const session=await response.json();if(!session.token)throw Error("Missing session");
    localStorage.setItem("token",session.token);localStorage.setItem("tadazz-review-guest-v1","1");location.replace("/studio/games");
  }catch(e){status.textContent=texts[language].error;retry.hidden=false;busy=false;buttons.forEach(button=>button.disabled=false);}
}
buttons[0].addEventListener("click",()=>openStudio("en"));
buttons[1].addEventListener("click",()=>openStudio("he"));
retry.addEventListener("click",()=>openStudio(language));
if(requested)openStudio(requested);
</script></html>`
}

export async function startStudioReview(rawOptions: ReviewOptions) {
  process.umask(0o077)
  const options = validateReviewOptions(rawOptions)
  // The validated target always uses separate review-only state.
  const secrets = initializeReviewState(options)
  const guestReceipts = join(options.stateDir, "guest-receipts")
  mkdirSync(guestReceipts, { recursive: true, mode: 0o700 })
  let guestInFlight = 0
  let guestStarts: number[] = []
  configureReviewEnvironment(options, secrets)
  const configRoot = join(options.stateDir, "config")
  mkdirSync(configRoot, { recursive: true, mode: 0o700 })
  const { assets, inventory } = await installBuiltinAssets(options)
  const [
    { createNativeConsentHost, listenNativeConsentHost },
    { createPrincipalRateLimiter },
    { app },
  ] = await Promise.all([
    import("../src/mcp-app/native-host/index"),
    import("../src/mcp-app/first-party/index"),
    import("../../packages/socket/src/app"),
  ])
  // The real mail transport is never reachable in review. No fixed test JWT,
  // automatic login, exposed verification code or production account mutation.
  const realFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const target =
      typeof input === "string" || input instanceof URL ? input : input.url
    const url = new URL(target)

    if (
      url.hostname === "api.resend.com" ||
      /(^|\.)(creem\.io|paddle\.com|twilio\.com)$/u.test(url.hostname)
    ) {
      throw Error("External provider operations are disabled in Studio review")
    }

    return realFetch(input, init)
  }
  const nativeFetch = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname

    if (path === "/api/review-guest-session") {
      if (
        request.method !== "POST" ||
        request.headers.get("origin") !== options.origin
      ) {
        return safeFailure("guest-request-rejected")
      }

      const now = Date.now()
      guestStarts = guestStarts.filter((time) => now - time < 60000)

      if (
        guestInFlight >= 2 ||
        guestStarts.length >= 12 ||
        readdirSync(guestReceipts).length >= 100
      ) {
        return safeFailure("guest-capacity-reached", 429)
      }

      guestInFlight += 1
      guestStarts.push(now)

      try {
        const key = randomUUID()
        const guest: Reviewer = {
          email: `guest-${key}@studio-review.invalid`,
          password: randomBytes(24).toString("base64url"),
        }
        const guestSecrets = { ...secrets, reviewer: guest }
        await provisionReviewers(guestSecrets)
        const login = await app.fetch(
          new Request(`${options.origin}/api/accounts/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(guest),
          }),
        )

        if (!login.ok) {
          return safeFailure("guest-session-unavailable", 503)
        }

        await seedReviewGames(
          options,
          guestSecrets,
          nativeFetch,
          inventory,
          join(guestReceipts, `${key}.json`),
          login.clone(),
        )
        const headers = new Headers(login.headers)
        headers.set("Cache-Control", "no-store")

        return new Response(login.body, { status: login.status, headers })
      } catch {
        return safeFailure("guest-session-unavailable", 503)
      } finally {
        guestInFlight -= 1
      }
    }

    if (path === "/api/review-environment") {
      return reviewMetadata()
    }

    if (blockedReviewRequest(path)) {
      return safeFailure("review-operation-unavailable")
    }

    const response = await app.fetch(request)

    return completeAuthorizedMedia(request, response)
  }
  const host = await createNativeConsentHost({
    enabled: true,
    configRoot,
    siteDistDir: options.siteDist,
    initializeNativeRuntime: true,
    nativeAppFetch: nativeFetch,
    mcp: {
      keyId: secrets.keyId,
      signingPrivateKeyPem: secrets.signingPrivateKeyPem,
      ticketEncryptionKey: Buffer.from(
        secrets.ticketEncryptionKey,
        "base64url",
      ),
      config: {
        issuer: `${options.origin}/oauth`,
        resource: `${options.origin}/mcp`,
        resourceMetadataUrl: `${options.origin}/.well-known/oauth-protected-resource`,
        firstPartyOrigins: [options.origin],
      },
      clients: [
        {
          clientId: "studio-review-local",
          redirectUris: [`${options.origin}/oauth/callback`],
          // The public guest review can consent to the same Studio authoring tools
          // as local QA. Normal consent, tenant and tool scope checks still apply.
          scopes: [...reviewMcpScopes(options)],
        },
      ],
      consentPageUrl: `${options.origin}/studio/oauth-consent`,
      allowedOrigins: [options.origin],
      authoring: {
        allowedPublicAssetUrls: new Set<string>(),
        semantic: { assets },
      },
      rateLimit: createPrincipalRateLimiter(),
      nativeSave: {
        consentPageUrl: `${options.origin}/studio/native-save-consent`,
      },
    },
  })

  try {
    await provisionReviewers(secrets)
    const samples = await seedReviewGames(
      options,
      secrets,
      (request) => host.fetch(request),
      inventory,
    )
    const nativeListener = host.nodeListener
    const listenerHost = {
      ...host,
      nodeListener: ((req, res) => {
        res.setHeader("X-Tadazz-Environment", "review")
        res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive")
        // Anonymous entry point for disposable review accounts only.
        const entryUrl = new URL(req.url ?? "/", options.origin)
        const entry = entryUrl.pathname

        if (
          req.method === "GET" &&
          ["/", "/login", "/signup", "/review-start"].includes(entry)
        ) {
          const nonce = randomBytes(18).toString("base64url")
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${
              nonce
            }'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
            "Referrer-Policy": "no-referrer",
          })
          res.end(
            renderReviewGuestEntry(
              nonce,
              entryUrl.searchParams.get("lng"),
              req.headers["accept-language"],
            ),
          )

          return
        }

        // Same authorized rewrite as the production nginx /media location.
        if (req.url?.startsWith("/media/")) {
          req.url = req.url.replace(/^\/media\//u, "/api/media/raw/")
        }

        if (
          req.url?.startsWith("/__private_media/") ||
          req.url?.startsWith("/__legacy_media/")
        ) {
          res.writeHead(404)
          res.end()

          return
        }

        nativeListener(req, res)
      }) as typeof nativeListener,
      fetch: async (request: Request) =>
        reviewResponse(await host.fetch(request)),
    }
    const listener = await listenNativeConsentHost(listenerHost, {
      host: "127.0.0.1",
      port: options.port,
      attachSocketServer: true,
      ...(validateReviewTarget(options) === "loopback-qa"
        ? {
            tls: {
              key: privateFile(join(options.stateDir, "loopback-key.pem")),
              cert: privateFile(join(options.stateDir, "loopback-cert.pem")),
            },
          }
        : {}),
    })
    writePrivate(join(options.stateDir, "runtime.json"), {
      format: REVIEW_FORMAT,
      pid: process.pid,
      origin: options.origin,
      listen: `127.0.0.1:${options.port}`,
      configRoot,
      siteDist: options.siteDist,
      siteIndexSha256: digest(
        readFileSync(join(options.siteDist, "index.html")),
      ),
      sampleGames: samples.games,
      startedAt: new Date().toISOString(),
      authentication: "isolated-native-guest-sessions",
      outgoingMail: false,
      billing: false,
      productionDataMounted: false,
    })
    let closing = false
    const close = async () => {
      if (closing) {
        return
      }

      closing = true

      try {
        await listener.close()
      } finally {
        globalThis.fetch = realFetch
      }
    }

    return { options, listener, close }
  } catch (error) {
    await host.close()
    globalThis.fetch = realFetch
    throw error
  }
}

export function parseReviewArguments(argv: readonly string[]): ReviewOptions {
  const flags = new Map<string, string>()
  for (let i = 0; i < argv.length; i += 2) {
    if (
      ![
        "--state-dir",
        "--site-dist",
        "--public-dir",
        "--origin",
        "--port",
      ].includes(argv[i]) ||
      !argv[i + 1] ||
      flags.has(argv[i])
    ) {
      throw Error("Invalid or duplicate review argument")
    }

    flags.set(argv[i], argv[i + 1])
  }
  const stateDir = flags.get("--state-dir"),
    siteDist = flags.get("--site-dist"),
    origin = flags.get("--origin")

  if (!stateDir || !siteDist || !origin) {
    throw Error("--state-dir, --site-dist and --origin are required")
  }

  return validateReviewOptions({
    stateDir,
    siteDist,
    publicDir: flags.get("--public-dir") ?? siteDist,
    origin,
    port: Number(flags.get("--port") ?? "4390"),
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  startStudioReview(parseReviewArguments(process.argv.slice(2)))
    .then((runtime) => {
      console.log(
        JSON.stringify({
          ready: true,
          origin: runtime.options.origin,
          listen: `127.0.0.1:${runtime.options.port}`,
          environment: "review",
        }),
      )
      const shutdown = () => {
        const timeout = setTimeout(() => process.exit(1), 35000)
        runtime
          .close()
          .then(() => {
            clearTimeout(timeout)
            process.exit(0)
          })
          .catch(() => process.exit(1))
      }
      process.once("SIGTERM", shutdown)
      process.once("SIGINT", shutdown)
    })
    .catch((error: unknown) => {
      console.error(
        JSON.stringify({
          ready: false,
          error:
            error instanceof Error ? error.message : "Review startup failed",
        }),
      )
      process.exitCode = 1
    })
}
