import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  timingSafeEqual,
  verify,
  type KeyObject,
} from "node:crypto"
import { readFileSync } from "node:fs"
import { accountsEnabled } from "./account-scope"

export type SocialProvider = "google" | "apple"

export const isSocialProvider = (value: string): value is SocialProvider =>
  value === "google" || value === "apple"

const endpoints = {
  google: {
    issuer: "https://accounts.google.com",
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    keys: "https://www.googleapis.com/oauth2/v3/certs",
  },
  apple: {
    issuer: "https://appleid.apple.com",
    authorize: "https://appleid.apple.com/auth/authorize",
    token: "https://appleid.apple.com/auth/token",
    keys: "https://appleid.apple.com/auth/keys",
  },
} as const

export const socialIssuer = (provider: SocialProvider) =>
  endpoints[provider].issuer

export interface SocialProviderConfig {
  provider: SocialProvider
  origin: string
  clientId: string
  redirectUri: string
  clientSecret?: string
  apple?: { teamId: string; keyId: string; key: KeyObject }
}

/** A configured origin is required; proxy/Host headers never choose callbacks. */
export function socialAuthOrigin(): string | null {
  try {
    const value = process.env.TADAZZ_SOCIAL_AUTH_ORIGIN

    if (!value) {
      return null
    }

    const url = new URL(value)

    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      (url.protocol !== "https:" &&
        !(
          process.env.NODE_ENV !== "production" &&
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        ))
    ) {
      return null
    }

    return url.origin
  } catch {
    return null
  }
}

/** Invalid/partial credentials fail closed without breaking password login. */
export function socialProviderConfig(
  provider: SocialProvider,
): SocialProviderConfig | null {
  if (!accountsEnabled()) {
    return null
  }

  const origin = socialAuthOrigin()

  if (!origin) {
    return null
  }

  const redirectUri = `${origin}/api/auth/${provider}/callback`

  if (provider === "google") {
    const clientId = process.env.TADAZZ_GOOGLE_CLIENT_ID?.trim()
    const clientSecret = process.env.TADAZZ_GOOGLE_CLIENT_SECRET?.trim()

    return clientId && clientSecret
      ? { provider, origin, redirectUri, clientId, clientSecret }
      : null
  }

  const clientId = process.env.TADAZZ_APPLE_CLIENT_ID?.trim()
  const teamId = process.env.TADAZZ_APPLE_TEAM_ID?.trim()
  const keyId = process.env.TADAZZ_APPLE_KEY_ID?.trim()

  if (!clientId || !teamId || !keyId || !origin.startsWith("https://")) {
    return null
  }

  try {
    const path = process.env.TADAZZ_APPLE_PRIVATE_KEY_FILE
    const pem = path
      ? readFileSync(path, "utf8")
      : process.env.TADAZZ_APPLE_PRIVATE_KEY?.replace(/\\n/gu, "\n")

    if (!pem) {
      return null
    }

    const key = createPrivateKey(pem)

    if (
      key.asymmetricKeyType !== "ec" ||
      key.asymmetricKeyDetails?.namedCurve !== "prime256v1"
    ) {
      return null
    }

    return {
      provider,
      origin,
      redirectUri,
      clientId,
      apple: { teamId, keyId, key },
    }
  } catch {
    return null
  }
}

export function availableSocialProviders(): SocialProvider[] {
  return (["google", "apple"] as const).filter(
    (provider) => socialProviderConfig(provider) !== null,
  )
}

export const opaqueSocialValue = () => randomBytes(32).toString("base64url")

export const pkceChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url")

export function socialAuthorizationUrl(
  config: SocialProviderConfig,
  {
    state,
    nonce,
    verifier,
  }: { state: string; nonce: string; verifier: string },
): string {
  const url = new URL(endpoints[config.provider].authorize)
  url.searchParams.set("client_id", config.clientId)
  url.searchParams.set("redirect_uri", config.redirectUri)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  url.searchParams.set("nonce", nonce)

  if (config.provider === "google") {
    url.searchParams.set("scope", "openid email profile")
    url.searchParams.set("code_challenge", pkceChallenge(verifier))
    url.searchParams.set("code_challenge_method", "S256")
  } else {
    // Apple's documented web endpoint uses a confidential client + nonce/state.
    // It does not document PKCE support; never depend on ignored PKCE fields.
    url.searchParams.set("scope", "email")
    url.searchParams.set("response_mode", "form_post")
  }

  return url.toString()
}

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url")

export function appleClientSecret(
  config: SocialProviderConfig,
  now = Date.now(),
): string {
  if (!config.apple) {
    throw new Error("social-provider-unavailable")
  }

  const iat = Math.floor(now / 1000)
  const input = `${encode({ alg: "ES256", kid: config.apple.keyId, typ: "JWT" })}.${encode(
    {
      iss: config.apple.teamId,
      iat,
      exp: iat + 300,
      aud: "https://appleid.apple.com",
      sub: config.clientId,
    },
  )}`
  const signature = sign("sha256", Buffer.from(input), {
    key: config.apple.key,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url")

  return `${input}.${signature}`
}

export interface VerifiedSocialIdentity {
  provider: SocialProvider
  subject: string
  /** Only a provider-verified email; no browser `user` payload is trusted. */
  email: string | null
  /** Whether the provider currently controls the mailbox used for recovery. */
  emailAuthoritative: boolean
}

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("social-invalid-identity")
  }

  return value as Record<string, unknown>
}

const sameValue = (a: string, b: string) => {
  const left = Buffer.from(a),
    right = Buffer.from(b)

  return left.length === right.length && timingSafeEqual(left, right)
}

/** Fixed trusted endpoints, bounded responses, no redirects or credential logging. */
async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) {
    throw new Error("social-provider-failed")
  }

  const reader = response.body?.getReader()

  if (!reader) {
    throw new Error("social-provider-failed")
  }

  const chunks: Uint8Array[] = []
  let size = 0

  const readNextChunk = async (): Promise<void> => {
    const { done, value } = await reader.read()

    if (done) {
      return
    }

    size += value.byteLength

    if (size > 64 * 1024) {
      throw new Error("social-provider-failed")
    }

    chunks.push(value)

    return readNextChunk()
  }

  try {
    await readNextChunk()
  } finally {
    await reader.cancel().catch(() => undefined)
  }

  return object(JSON.parse(Buffer.concat(chunks).toString("utf8")))
}

interface CachedKeys {
  until: number
  fetchedAt: number
  keys: Array<Record<string, unknown>>
}

export class SocialIdentityVerifier {
  private readonly cache = new Map<SocialProvider, CachedKeys>()
  private readonly request: typeof fetch
  private readonly now: () => number

  constructor(request: typeof fetch = fetch, now: () => number = Date.now) {
    this.request = request
    this.now = now
  }

  private async key(provider: SocialProvider, kid: string): Promise<KeyObject> {
    const now = this.now()
    let cached = this.cache.get(provider)
    // Unknown kids allow bounded key rotation, not one outbound fetch per attack.

    if (
      !cached ||
      cached.until <= now ||
      (!cached.keys.some((key) => key.kid === kid) &&
        now - cached.fetchedAt > 60_000)
    ) {
      const body = await readJson(
        await this.request(endpoints[provider].keys, {
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
          headers: { Accept: "application/json" },
        }),
      )

      if (!Array.isArray(body.keys) || body.keys.length > 20) {
        throw new Error("social-invalid-identity")
      }

      cached = {
        until: now + 300_000,
        fetchedAt: now,
        keys: body.keys.map(object),
      }
      this.cache.set(provider, cached)
    }

    const matches = cached.keys.filter(
      (key) =>
        key.kid === kid &&
        key.kty === "RSA" &&
        (key.alg === undefined || key.alg === "RS256") &&
        (key.use === undefined || key.use === "sig"),
    )

    if (matches.length !== 1) {
      throw new Error("social-invalid-identity")
    }

    const [jwk] = matches

    if (
      typeof jwk.n !== "string" ||
      typeof jwk.e !== "string" ||
      jwk.n.length > 1400 ||
      jwk.e.length > 16
    ) {
      throw new Error("social-invalid-identity")
    }

    return createPublicKey({
      key: { kty: "RSA", n: jwk.n, e: jwk.e },
      format: "jwk",
    })
  }

  async verify(
    token: string,
    config: SocialProviderConfig,
    { nonce, startedAt }: { nonce: string; startedAt: number },
  ): Promise<VerifiedSocialIdentity> {
    if (
      token.length > 16_384 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)
    ) {
      throw new Error("social-invalid-identity")
    }

    const [headerPart, payloadPart, signature] = token.split(".")
    const header = object(
      JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")),
    )

    if (
      header.alg !== "RS256" ||
      typeof header.kid !== "string" ||
      !header.kid ||
      header.kid.length > 128 ||
      header.crit !== undefined ||
      header.b64 !== undefined
    ) {
      throw new Error("social-invalid-identity")
    }

    const key = await this.key(config.provider, header.kid)

    if (
      !verify(
        "RSA-SHA256",
        Buffer.from(`${headerPart}.${payloadPart}`),
        key,
        Buffer.from(signature, "base64url"),
      )
    ) {
      throw new Error("social-invalid-identity")
    }

    const claims = object(
      JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")),
    )
    const now = Math.floor(this.now() / 1000)
    const audiences = typeof claims.aud === "string" ? [claims.aud] : claims.aud
    const issuerValid =
      claims.iss === socialIssuer(config.provider) ||
      (config.provider === "google" && claims.iss === "accounts.google.com")

    if (
      !issuerValid ||
      !Array.isArray(audiences) ||
      audiences.length !== 1 ||
      audiences[0] !== config.clientId ||
      (claims.azp !== undefined && claims.azp !== config.clientId) ||
      typeof claims.exp !== "number" ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= now ||
      typeof claims.iat !== "number" ||
      !Number.isSafeInteger(claims.iat) ||
      claims.iat > now + 30 ||
      claims.iat < Math.floor(startedAt / 1000) - 300 ||
      (claims.nbf !== undefined &&
        (typeof claims.nbf !== "number" ||
          !Number.isSafeInteger(claims.nbf) ||
          claims.nbf > now + 30)) ||
      typeof claims.sub !== "string" ||
      !claims.sub ||
      claims.sub.length > 255 ||
      typeof claims.nonce !== "string" ||
      !sameValue(claims.nonce, nonce)
    ) {
      throw new Error("social-invalid-identity")
    }

    const email =
      typeof claims.email === "string" &&
      claims.email.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(claims.email) &&
      (claims.email_verified === true ||
        (config.provider === "apple" && claims.email_verified === "true"))
        ? claims.email.trim().toLowerCase()
        : null
    // Google can retain email_verified for a third-party mailbox after its
    // ownership changes. Only Gmail or a signed Workspace hd claim establishes
    // current provider authority; other addresses need our own email challenge.
    const emailAuthoritative =
      email !== null &&
      (config.provider === "apple" ||
        email.endsWith("@gmail.com") ||
        (typeof claims.hd === "string" && claims.hd.trim().length > 0))

    return {
      provider: config.provider,
      subject: claims.sub,
      email,
      emailAuthoritative,
    }
  }

  async exchange(
    config: SocialProviderConfig,
    {
      code,
      nonce,
      verifier,
      startedAt,
    }: {
      code: string
      nonce: string
      verifier: string
      startedAt: number
    },
  ): Promise<VerifiedSocialIdentity> {
    if (!code || code.length > 4096) {
      throw new Error("social-invalid-identity")
    }

    const clientSecret =
      config.provider === "google"
        ? config.clientSecret
        : appleClientSecret(config, this.now())

    if (!clientSecret) {
      throw new Error("social-provider-unavailable")
    }

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      client_secret: clientSecret,
    })

    if (config.provider === "google") {
      body.set("code_verifier", verifier)
    }

    const result = await readJson(
      await this.request(endpoints[config.provider].token, {
        method: "POST",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }),
    )

    if (typeof result.id_token !== "string") {
      throw new Error("social-invalid-identity")
    }
    // Access/refresh tokens are neither needed nor retained by Tadazz login.

    return await this.verify(result.id_token, config, {
      nonce,
      startedAt,
    })
  }
}

export const socialIdentityVerifier = new SocialIdentityVerifier()
