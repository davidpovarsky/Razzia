import { afterEach, describe, expect, it, vi } from "vitest"
import { generateKeyPairSync, sign, verify } from "node:crypto"
import {
  SocialIdentityVerifier,
  appleClientSecret,
  availableSocialProviders,
  socialAuthorizationUrl,
  socialProviderConfig,
  socialAuthOrigin,
  type SocialProviderConfig,
} from "./social-identity"

const clock = 1_796_000_000_000
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 })
const jwk = {
  ...rsa.publicKey.export({ format: "jwk" }),
  kid: "fixture-key",
  alg: "RS256",
  use: "sig",
}
const google: SocialProviderConfig = {
  provider: "google",
  origin: "https://tadazz.test",
  clientId: "google-client",
  clientSecret: "test-secret-only",
  redirectUri: "https://tadazz.test/api/auth/google/callback",
}
const encode = (v: unknown) =>
  Buffer.from(JSON.stringify(v)).toString("base64url")
function token(
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
) {
  const input = `${encode({ alg: "RS256", kid: jwk.kid, ...header })}.${encode({
    iss: "https://accounts.google.com",
    aud: google.clientId,
    sub: "subject-1",
    nonce: "the-nonce",
    iat: clock / 1000,
    exp: clock / 1000 + 300,
    email: "User@example.com",
    email_verified: true,
    ...claims,
  })}`

  return `${input}.${sign("RSA-SHA256", Buffer.from(input), rsa.privateKey).toString("base64url")}`
}
const fetchKeys = vi.fn<typeof fetch>(async () =>
  Response.json({ keys: [jwk] }),
)
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe("provider configuration and protocol contracts", () => {
  it("hides incomplete providers and rejects a poisoned configured origin", () => {
    vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
    vi.stubEnv("TADAZZ_SOCIAL_AUTH_ORIGIN", "https://tadazz.test")
    vi.stubEnv("TADAZZ_GOOGLE_CLIENT_ID", "")
    vi.stubEnv("TADAZZ_GOOGLE_CLIENT_SECRET", "")
    vi.stubEnv("TADAZZ_APPLE_CLIENT_ID", "")
    expect(availableSocialProviders()).toEqual([])
    vi.stubEnv("TADAZZ_GOOGLE_CLIENT_ID", "configured-client")
    vi.stubEnv("TADAZZ_GOOGLE_CLIENT_SECRET", "configured-secret")
    expect(availableSocialProviders()).toEqual(["google"])
    expect(socialProviderConfig("google")?.redirectUri).toBe(
      "https://tadazz.test/api/auth/google/callback",
    )
    vi.stubEnv(
      "TADAZZ_SOCIAL_AUTH_ORIGIN",
      "https://user:secret@tadazz.test/evil",
    )
    expect(socialAuthOrigin()).toBeNull()
    expect(availableSocialProviders()).toEqual([])
  })
  it("uses Google S256 and Apple code/form_post with independent state and nonce", () => {
    const g = new URL(
      socialAuthorizationUrl(google, "state", "nonce", "verifier"),
    )
    expect(g.searchParams.get("code_challenge_method")).toBe("S256")
    expect(g.searchParams.get("code_challenge")).not.toBe("verifier")
    expect(g.searchParams.get("scope")).toBe("openid email profile")
    const a = new URL(
      socialAuthorizationUrl(
        { ...google, provider: "apple" },
        "state",
        "nonce",
        "unused",
      ),
    )
    expect(a.searchParams.get("response_mode")).toBe("form_post")
    expect(a.searchParams.get("response_type")).toBe("code")
    expect(a.searchParams.get("scope")).toBe("email")
    expect(a.searchParams.has("code_challenge")).toBe(false)
    expect(a.searchParams.get("nonce")).toBe("nonce")
  })
  it("signs an Apple client secret with the selected P-256 key and a five-minute expiry", () => {
    const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
    const config: SocialProviderConfig = {
      ...google,
      provider: "apple",
      clientId: "services.id",
      apple: { teamId: "TEAM", keyId: "KEY", key: pair.privateKey },
    }
    const [header, payload, signature] = appleClientSecret(config, clock).split(
      ".",
    )
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "KEY",
      typ: "JWT",
    })
    expect(
      JSON.parse(Buffer.from(payload, "base64url").toString()),
    ).toMatchObject({
      iss: "TEAM",
      sub: "services.id",
      aud: "https://appleid.apple.com",
      exp: clock / 1000 + 300,
    })
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${payload}`),
        { key: pair.publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true)
  })
})

describe("OIDC signature and claim validation", () => {
  it("accepts a genuine bound token and normalizes only its verified email", async () => {
    const verifier = new SocialIdentityVerifier(fetchKeys, () => clock)
    await expect(
      verifier.verify(token(), google, "the-nonce", clock),
    ).resolves.toEqual({
      provider: "google",
      subject: "subject-1",
      email: "user@example.com",
      emailAuthoritative: false,
    })
    await expect(
      verifier.verify(
        token({ email_verified: false }),
        google,
        "the-nonce",
        clock,
      ),
    ).resolves.toMatchObject({ email: null })
    expect(fetchKeys).toHaveBeenCalledTimes(1)
  })
  it.each([
    [{ email: "User@GMAIL.com" }, true],
    [{ email: "member@workspace.example", hd: "workspace.example" }, true],
    [{ email: "former-owner@external.example" }, false],
    [{ email: "member@gmail.com.attacker.example" }, false],
    [{ email: "member@external.example", hd: "" }, false],
    [{ email: "member@external.example", hd: 123 }, false],
    [
      {
        email: "member@workspace.example",
        hd: "workspace.example",
        email_verified: false,
      },
      false,
    ],
  ])(
    "requires current Google mailbox authority for direct account creation: %j",
    async (claims, emailAuthoritative) => {
      await expect(
        new SocialIdentityVerifier(fetchKeys, () => clock).verify(
          token(claims),
          google,
          "the-nonce",
          clock,
        ),
      ).resolves.toMatchObject({ emailAuthoritative })
    },
  )
  it.each([
    { iss: "https://attacker.test" },
    { aud: "another-client" },
    { aud: [google.clientId, "untrusted-client"] },
    { azp: "another-client" },
    { nonce: "wrong-nonce" },
    { nonce: undefined },
    { exp: clock / 1000 },
    { exp: "never" },
    { iat: clock / 1000 + 60 },
    { iat: clock / 1000 - 1000 },
    { nbf: clock / 1000 + 60 },
    { sub: "" },
    { sub: 123 },
  ])("rejects invalid signed claims %j", async (claims) => {
    await expect(
      new SocialIdentityVerifier(fetchKeys, () => clock).verify(
        token(claims),
        google,
        "the-nonce",
        clock,
      ),
    ).rejects.toThrow()
  })
  it.each([
    { alg: "none" },
    { alg: "HS256" },
    { kid: "missing-key" },
    { crit: ["unexpected"] },
    { b64: false },
  ])("rejects unsupported JWT headers %j", async (header) => {
    await expect(
      new SocialIdentityVerifier(fetchKeys, () => clock).verify(
        token({}, header),
        google,
        "the-nonce",
        clock,
      ),
    ).rejects.toThrow()
  })
  it("rejects a forged signature and ambiguous matching signing keys", async () => {
    const pieces = token().split(".")
    pieces[1] = encode({ sub: "forged" })
    await expect(
      new SocialIdentityVerifier(fetchKeys, () => clock).verify(
        pieces.join("."),
        google,
        "the-nonce",
        clock,
      ),
    ).rejects.toThrow()
    const duplicate = async () => Response.json({ keys: [jwk, jwk] })
    await expect(
      new SocialIdentityVerifier(duplicate as typeof fetch, () => clock).verify(
        token(),
        google,
        "the-nonce",
        clock,
      ),
    ).rejects.toThrow()
  })
  it("accepts Apple relay email and preserves identity when a later token omits email", async () => {
    const apple = { ...google, provider: "apple" as const }
    const verifier = new SocialIdentityVerifier(fetchKeys, () => clock)
    await expect(
      verifier.verify(
        token({
          iss: "https://appleid.apple.com",
          email: "private@privaterelay.appleid.com",
          email_verified: "true",
        }),
        apple,
        "the-nonce",
        clock,
      ),
    ).resolves.toMatchObject({
      provider: "apple",
      email: "private@privaterelay.appleid.com",
      emailAuthoritative: true,
    })
    await expect(
      verifier.verify(
        token({ iss: "https://appleid.apple.com", email: undefined }),
        apple,
        "the-nonce",
        clock,
      ),
    ).resolves.toMatchObject({
      subject: "subject-1",
      email: null,
      emailAuthoritative: false,
    })
  })
  it("exchanges a Google code with matching redirect and PKCE, never exposing other tokens", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = []
    const request: typeof fetch = async (url, init) => {
      requests.push({ url: String(url), init })

      return String(url).endsWith("/token")
        ? Response.json({
            id_token: token(),
            access_token: "must-not-persist",
            refresh_token: "must-not-persist",
          })
        : Response.json({ keys: [jwk] })
    }
    const identity = await new SocialIdentityVerifier(
      request,
      () => clock,
    ).exchange(google, "single-use-code", "the-nonce", "verifier", clock)
    expect(identity).toEqual({
      provider: "google",
      subject: "subject-1",
      email: "user@example.com",
      emailAuthoritative: false,
    })
    const body = requests[0].init!.body as URLSearchParams
    expect(body.get("code_verifier")).toBe("verifier")
    expect(body.get("redirect_uri")).toBe(google.redirectUri)
    expect(requests[0].init?.redirect).toBe("error")
  })
  it("bounds key responses and refuses token-server failures", async () => {
    const huge = async () => new Response(" ".repeat(65537))
    await expect(
      new SocialIdentityVerifier(huge as typeof fetch, () => clock).verify(
        token(),
        google,
        "the-nonce",
        clock,
      ),
    ).rejects.toThrow()
    const failed = async () =>
      Response.json(
        { error: "invalid_client", secret: "private" },
        { status: 400 },
      )
    await expect(
      new SocialIdentityVerifier(failed as typeof fetch).exchange(
        google,
        "code",
        "nonce",
        "verifier",
        clock,
      ),
    ).rejects.toThrow("social-provider-failed")
  })
})
