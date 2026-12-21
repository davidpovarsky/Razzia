import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  randomUUID,
  sign,
  timingSafeEqual,
} from "node:crypto"
import { z } from "zod"
import { scopes as toolScopes } from "../contracts/tools.ts"
import { validateConfig } from "../server/authorization.ts"
import type { ServerConfig } from "../server/dependencies.ts"
import { canonicalJson } from "../contracts/canonical.ts"

export class OAuthError extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "invalid_client"
      | "invalid_grant"
      | "invalid_scope"
      | "access_denied"
      | "temporarily_unavailable",
  ) {
    super(code)
  }
}

const opaque = z.string().regex(/^[A-Za-z0-9_-]{22,128}$/u)
const bounded = z.string().min(1).max(256)
const seconds = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER / 1000)
// OAuth authorization requests are extensible. ChatGPT may append standard
// hints (prompt, login_hint, id_token_hint, target_flow). Discard unknown
// fields rather than rejecting the whole request; only the validated, listed
// parameters are ever sealed into the consent ticket and grant.
const requestSchema = z.object({
  response_type: z.literal("code"),
  client_id: bounded,
  redirect_uri: z.url().max(2048),
  resource: z.url().max(2048),
  scope: z.string().min(1).max(1024),
  state: z.string().min(16).max(1024),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  code_challenge_method: z.literal("S256"),
})
const ticketSchema = requestSchema.extend({
  nonce: opaque,
  expires_at: seconds,
})

export type AuthorizationTicket = z.infer<typeof ticketSchema>

export interface OAuthClient {
  clientId: string
  redirectUris: readonly string[]
  scopes: readonly string[]
  /** Omission retains the existing public-client + PKCE contract. */
  tokenEndpointAuthMethod?:
    "none" | "client_secret_post" | "client_secret_basic"
  /** SHA-256 of a deployment-generated high-entropy secret; never the secret. */
  clientSecretSha256?: string
}

export interface OAuthCryptoOptions {
  config: ServerConfig
  clients: readonly OAuthClient[]
  keyId: string
  /** Deployment-owned persistent keys; never generated/defaulted by production. */
  signingPrivateKeyPem: string
  ticketEncryptionKey: Uint8Array
}

export const authorizationCodeSchema = z.strictObject({
  accountId: z.uuid(),
  grantId: opaque,
  clientId: bounded,
  nonce: opaque,
  expiresAt: seconds,
})

const persistentRefreshTokenSchema = authorizationCodeSchema
  .omit({ expiresAt: true })
  .extend({ version: z.literal(2) })

export const refreshTokenSchema = z.union([
  persistentRefreshTokenSchema,
  authorizationCodeSchema,
])

export type OAuthCode = z.infer<typeof authorizationCodeSchema>

export type OAuthRefreshToken = z.infer<typeof refreshTokenSchema>
// The existing durable grant/delegation interfaces use a numeric deadline.
// This reserved value denotes a connection with no time-based expiry; access
// tokens and individual save/export authorizations still have short deadlines.

export const PERSISTENT_GRANT_EXPIRES_AT = Number.MAX_SAFE_INTEGER

const tokenResponseSchema = z.strictObject({
  access_token: z.string().min(40).max(8192),
  refresh_token: z.string().min(40).max(8192),
  token_type: z.literal("Bearer"),
  expires_in: z.number().int().min(1).max(300),
  scope: z.string().min(1).max(1024),
})

export type OAuthTokenResponse = z.infer<typeof tokenResponseSchema>

const tokenRetrySchema = z.strictObject({
  version: z.literal(1),
  accountId: z.uuid(),
  grantId: opaque,
  clientId: bounded,
  resource: z.url().max(2048),
  requestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  refreshCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  issuedAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  expiresAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  accessExpiresAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  tokens: tokenResponseSchema,
})

export type OAuthTokenRetry = z.infer<typeof tokenRetrySchema>

const downloadTicketSchema = z.strictObject({
  accountId: z.uuid(),
  grantId: opaque,
  requestKey: opaque,
  exportId: opaque,
  draftId: opaque,
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  format: z.enum(["tada-json", "enhanced-bundle"]),
  authoredSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  expiresAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
})

export type OAuthDownloadTicket = z.infer<typeof downloadTicketSchema>

const fail = (code: ConstructorParameters<typeof OAuthError>[0]): never => {
  throw new OAuthError(code)
}

export const tokenDigest = (value: string) =>
  createHash("sha256").update(value).digest("hex")

export const pkceChallenge = (verifier: string) => {
  if (!/^[A-Za-z0-9._~-]{43,128}$/u.test(verifier)) {
    return fail("invalid_grant")
  }

  return createHash("sha256").update(verifier, "ascii").digest("base64url")
}

export const randomOpaque = () => randomBytes(24).toString("base64url")

/**
 * Explicit preregistered public/confidential clients + PKCE. No metadata
 * fetch/DCR, redirect wildcard, signing-key fallback or manager-token reuse.
 */

export function createOAuthProtocol(options: OAuthCryptoOptions) {
  const config = validateConfig(options.config)

  if (
    !bounded.safeParse(options.keyId).success ||
    options.ticketEncryptionKey.byteLength !== 32
  ) {
    throw new Error("Explicit persistent OAuth key configuration required")
  }

  const encryptionKey = Buffer.from(options.ticketEncryptionKey)
  const signingKey = createPrivateKey(options.signingPrivateKeyPem)

  if (signingKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Explicit Ed25519 OAuth issuer key required")
  }

  const publicKey = createPublicKey(signingKey).export({ format: "jwk" })
  const knownScopes = new Set(Object.values(toolScopes).flat())
  const clients = new Map<string, Readonly<OAuthClient>>()

  if (!options.clients.length || options.clients.length > 20) {
    throw new Error("Explicit OAuth clients required")
  }

  for (const client of options.clients) {
    const method = client.tokenEndpointAuthMethod ?? "none"

    if (
      !bounded.safeParse(client.clientId).success ||
      clients.has(client.clientId) ||
      !client.redirectUris.length ||
      client.redirectUris.length > 4 ||
      !client.scopes.length ||
      client.scopes.some((scope) => !knownScopes.has(scope)) ||
      !["none", "client_secret_post", "client_secret_basic"].includes(method) ||
      (method === "none"
        ? client.clientSecretSha256 !== undefined
        : typeof client.clientSecretSha256 !== "string" ||
          !/^[a-f0-9]{64}$/u.test(client.clientSecretSha256))
    ) {
      throw new Error("Invalid OAuth client configuration")
    }

    for (const redirect of client.redirectUris) {
      const url = new URL(redirect)

      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.hash ||
        url.search ||
        url.href !== redirect
      ) {
        throw new Error("Exact HTTPS OAuth redirect required")
      }
    }
    clients.set(
      client.clientId,
      Object.freeze({
        ...client,
        redirectUris: Object.freeze([...client.redirectUris]),
        scopes: Object.freeze([...client.scopes]),
      }),
    )
  }
  const client = (id: string) => clients.get(id) ?? fail("invalid_client")
  const seal = (
    purpose: "request" | "code" | "refresh" | "download" | "token-retry",
    value: unknown,
  ) => {
    const iv = randomBytes(12)
    const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv)
    cipher.setAAD(Buffer.from(`tadazz-oauth-v1:${purpose}`))
    const body = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final(),
    ])

    return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url")
  }
  const open = (
    purpose: "request" | "code" | "refresh" | "download" | "token-retry",
    value: string,
  ): unknown => {
    try {
      if (!/^[A-Za-z0-9_-]{40,8192}$/u.test(value)) {
        throw new Error()
      }

      const bytes = Buffer.from(value, "base64url")

      if (bytes.toString("base64url") !== value) {
        throw new Error()
      }

      const decipher = createDecipheriv(
        "aes-256-gcm",
        encryptionKey,
        bytes.subarray(0, 12),
      )
      decipher.setAAD(Buffer.from(`tadazz-oauth-v1:${purpose}`))
      decipher.setAuthTag(bytes.subarray(-16))

      return JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(12, -16)),
          decipher.final(),
        ]).toString("utf8"),
      )
    } catch {
      return fail("invalid_grant")
    }
  }
  const parseRequest = (raw: unknown) => {
    const result = requestSchema.safeParse(raw)

    if (!result.success) {
      return fail("invalid_request")
    }

    const request = result.data
    const selected = client(request.client_id)

    if (
      !selected.redirectUris.includes(request.redirect_uri) ||
      request.resource !== config.resource
    ) {
      return fail("invalid_request")
    }

    if (
      Buffer.from(request.code_challenge, "base64url").toString("base64url") !==
      request.code_challenge
    ) {
      return fail("invalid_request")
    }

    const requested = request.scope.split(" ")

    if (
      new Set(requested).size !== requested.length ||
      requested.length > 20 ||
      requested.some((scope) => !selected.scopes.includes(scope))
    ) {
      return fail("invalid_scope")
    }

    return request
  }
  const readTicket = (ticket: string) => {
    const parsed = ticketSchema.safeParse(open("request", ticket))

    if (!parsed.success || parsed.data.expires_at * 1000 <= Date.now()) {
      return fail("invalid_grant")
    }

    parseRequest(
      requestSchema.parse(
        Object.fromEntries(
          Object.entries(parsed.data).filter(
            ([name]) => name !== "nonce" && name !== "expires_at",
          ),
        ),
      ),
    )

    return parsed.data
  }
  const readCode = (purpose: "code" | "refresh", encoded: string) => {
    const result = authorizationCodeSchema.safeParse(open(purpose, encoded))

    if (!result.success || result.data.expiresAt * 1000 <= Date.now()) {
      return fail("invalid_grant")
    }

    client(result.data.clientId)

    return result.data
  }

  return Object.freeze({
    config,
    client,
    authenticateClient(
      fields: Readonly<Record<string, string>>,
      authorization: string | null,
    ): Record<string, string> {
      let id = fields.client_id
      let secret: string | undefined = undefined
      let method: "none" | "client_secret_post" | "client_secret_basic" = "none"

      if (authorization !== null) {
        // RFC 6749: one client-authentication method per request. Reject even
        // an empty body secret rather than choosing between credentials.
        if (Object.hasOwn(fields, "client_secret")) {
          return fail("invalid_client")
        }

        const match = /^Basic ([A-Za-z0-9+/]+={0,2})$/iu.exec(authorization)

        if (!match || match[1].length > 4096) {
          return fail("invalid_client")
        }

        const [, encoded] = match
        const decoded = Buffer.from(encoded, "base64")

        if (decoded.toString("base64") !== encoded) {
          return fail("invalid_client")
        }

        const text = decoded.toString("utf8")

        if (!Buffer.from(text, "utf8").equals(decoded)) {
          return fail("invalid_client")
        }

        const colon = text.indexOf(":")

        if (colon < 1) {
          return fail("invalid_client")
        }

        try {
          // OAuth Basic encodes each component with application/x-www-form-urlencoded.
          id = decodeURIComponent(text.slice(0, colon).replace(/\+/gu, " "))
          secret = decodeURIComponent(
            text.slice(colon + 1).replace(/\+/gu, " "),
          )
        } catch {
          return fail("invalid_client")
        }

        if (Object.hasOwn(fields, "client_id") && fields.client_id !== id) {
          return fail("invalid_client")
        }

        method = "client_secret_basic"
      } else if (Object.hasOwn(fields, "client_secret")) {
        secret = fields.client_secret
        method = "client_secret_post"
      }

      if (!bounded.safeParse(id).success) {
        return fail("invalid_client")
      }

      const selected = client(id)

      if ((selected.tokenEndpointAuthMethod ?? "none") !== method) {
        return fail("invalid_client")
      }

      if (method !== "none") {
        if (!secret || secret.length > 1024 || !selected.clientSecretSha256) {
          return fail("invalid_client")
        }

        const actual = createHash("sha256").update(secret, "utf8").digest()
        const expected = Buffer.from(selected.clientSecretSha256, "hex")

        if (!timingSafeEqual(actual, expected)) {
          return fail("invalid_client")
        }
      }

      const authenticated: Record<string, string> = { ...fields, client_id: id }
      delete authenticated.client_secret

      return authenticated
    },
    readTicket,
    catalogCursorProof(value: unknown) {
      return createHmac("sha256", encryptionKey)
        .update(
          canonicalJson({
            domain: "tadazz-mcp-native-catalog-cursor-v1",
            value,
          }),
        )
        .digest("base64url")
    },
    checkCatalogCursorProof(value: unknown, proof: string) {
      if (!/^[A-Za-z0-9_-]{43}$/u.test(proof)) {
        return fail("access_denied")
      }

      const actual = Buffer.from(proof, "base64url")

      if (actual.length !== 32 || actual.toString("base64url") !== proof) {
        return fail("access_denied")
      }

      const expected = createHmac("sha256", encryptionKey)
        .update(
          canonicalJson({
            domain: "tadazz-mcp-native-catalog-cursor-v1",
            value,
          }),
        )
        .digest()

      if (!timingSafeEqual(expected, actual)) {
        return fail("access_denied")
      }
    },
    nativeSaveMac(
      purpose: "intent" | "consent" | "approval" | "delegated-tool" | "outcome",
      value: unknown,
    ) {
      return createHmac("sha256", encryptionKey)
        .update(
          canonicalJson({ domain: `tadazz-native-save-v1:${purpose}`, value }),
        )
        .digest("hex")
    },
    checkNativeSaveMac(
      purpose: "intent" | "consent" | "approval" | "delegated-tool" | "outcome",
      value: unknown,
      proof: string,
    ) {
      if (!/^[a-f0-9]{64}$/u.test(proof)) {
        return fail("access_denied")
      }

      const expected = createHmac("sha256", encryptionKey)
        .update(
          canonicalJson({ domain: `tadazz-native-save-v1:${purpose}`, value }),
        )
        .digest()

      if (!timingSafeEqual(expected, Buffer.from(proof, "hex"))) {
        return fail("access_denied")
      }
    },
    downloadTicket(value: OAuthDownloadTicket) {
      return seal("download", downloadTicketSchema.parse(value))
    },
    readDownloadTicket(
      encoded: string,
      requireFresh = true,
    ): OAuthDownloadTicket {
      const parsed = downloadTicketSchema.safeParse(open("download", encoded))

      if (
        !parsed.success ||
        (requireFresh && parsed.data.expiresAt <= Date.now())
      ) {
        return fail("invalid_grant")
      }

      return parsed.data
    },
    consentProof(accountId: string, sid: string, ticket: string) {
      readTicket(ticket)

      return createHmac("sha256", encryptionKey)
        .update(
          JSON.stringify([
            "tadazz-oauth-consent-v1",
            accountId,
            sid,
            tokenDigest(ticket),
          ]),
        )
        .digest("hex")
    },
    checkConsentProof(
      ...[accountId, sid, ticket, proof]: [
        accountId: string,
        sid: string,
        ticket: string,
        proof: string,
      ]
    ) {
      if (!/^[a-f0-9]{64}$/u.test(proof)) {
        return fail("access_denied")
      }

      const expected = createHmac("sha256", encryptionKey)
        .update(
          JSON.stringify([
            "tadazz-oauth-consent-v1",
            accountId,
            sid,
            tokenDigest(ticket),
          ]),
        )
        .digest()

      if (!timingSafeEqual(expected, Buffer.from(proof, "hex"))) {
        return fail("access_denied")
      }

      readTicket(ticket)
    },
    begin(raw: unknown) {
      const request = parseRequest(raw)
      const ticket = {
        ...request,
        nonce: randomOpaque(),
        expires_at: Math.floor(Date.now() / 1000) + 300,
      }
      const encoded = seal("request", ticket)

      if (encoded.length > 8192) {
        return fail("invalid_request")
      }

      return {
        ticket: encoded,
        clientId: request.client_id,
        scopes: request.scope.split(" "),
        expiresAt: ticket.expires_at * 1000,
      }
    },
    code(value: OAuthCode) {
      return seal("code", authorizationCodeSchema.parse(value))
    },
    readCode: (value: string) => readCode("code", value),
    refresh(value: OAuthRefreshToken) {
      return seal("refresh", refreshTokenSchema.parse(value))
    },
    readRefresh(value: string, requireFresh = true): OAuthRefreshToken {
      const parsed = refreshTokenSchema.safeParse(open("refresh", value))

      if (
        !parsed.success ||
        (requireFresh &&
          "expiresAt" in parsed.data &&
          parsed.data.expiresAt * 1000 <= Date.now())
      ) {
        return fail("invalid_grant")
      }

      client(parsed.data.clientId)

      return parsed.data
    },
    tokenRetry(value: OAuthTokenRetry) {
      return seal("token-retry", tokenRetrySchema.parse(value))
    },
    readTokenRetry(value: string): OAuthTokenRetry {
      return tokenRetrySchema.parse(open("token-retry", value))
    },
    access(grant: {
      grantId: string
      accountId: string
      subject: string
      clientId: string
      scopes: readonly string[]
      expiresAt: number
    }) {
      const now = Math.floor(Date.now() / 1000)
      const expires = Math.min(now + 300, Math.floor(grant.expiresAt / 1000))

      if (expires <= now) {
        return fail("invalid_grant")
      }

      const unsigned = [
        { alg: "EdDSA", typ: "at+jwt", kid: options.keyId },
        {
          iss: config.issuer,
          aud: config.resource,
          sub: grant.subject,
          client_id: grant.clientId,
          grant_id: grant.grantId,
          account_id: grant.accountId,
          scope: grant.scopes.join(" "),
          iat: now,
          exp: expires,
          jti: randomUUID(),
        },
      ]
        .map((value) =>
          Buffer.from(JSON.stringify(value)).toString("base64url"),
        )
        .join(".")

      return {
        access_token: `${unsigned}.${sign(null, Buffer.from(unsigned), signingKey).toString("base64url")}`,
        token_type: "Bearer" as const,
        expires_in: expires - now,
        scope: grant.scopes.join(" "),
      }
    },
    authorizationResponse(ticket: AuthorizationTicket, code: string) {
      const request = parseRequest(
        requestSchema.parse(
          Object.fromEntries(
            Object.entries(ticket).filter(
              ([name]) => name !== "nonce" && name !== "expires_at",
            ),
          ),
        ),
      )
      const url = new URL(request.redirect_uri)
      url.searchParams.set("code", code)
      url.searchParams.set("state", request.state)
      url.searchParams.set("iss", config.issuer)

      return url.href
    },
    metadata() {
      const issuer = new URL(config.issuer)
      const endpoint = (path: string) =>
        new URL(issuer.pathname.replace(/\/$/u, "") + path, issuer.origin).href

      return {
        issuer: config.issuer,
        authorization_endpoint: endpoint("/authorize"),
        token_endpoint: endpoint("/token"),
        revocation_endpoint: endpoint("/revoke"),
        jwks_uri: endpoint("/jwks.json"),
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: [
          ...new Set(
            [...clients.values()].map(
              (value) => value.tokenEndpointAuthMethod ?? "none",
            ),
          ),
        ],
        revocation_endpoint_auth_methods_supported: [
          ...new Set(
            [...clients.values()].map(
              (value) => value.tokenEndpointAuthMethod ?? "none",
            ),
          ),
        ],
        code_challenge_methods_supported: ["S256"],
        authorization_response_iss_parameter_supported: true,
        scopes_supported: [...knownScopes],
      }
    },
    jwks() {
      return {
        keys: [{ ...publicKey, kid: options.keyId, alg: "EdDSA", use: "sig" }],
      }
    },
  })
}

export type OAuthProtocol = ReturnType<typeof createOAuthProtocol>
