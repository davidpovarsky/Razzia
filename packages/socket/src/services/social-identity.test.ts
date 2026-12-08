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
const fetchKeys = vi.fn<typeof fetch>(() =>
  Promise.resolve(Response.json({ keys: [jwk] })),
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
      socialAuthorizationUrl(google, {
        state: "state",
        nonce: "nonce",
        verifier: "verifier",
      }),
    )
    expect(g.searchParams.get("code_challenge_method")).toBe("S256")
    expect(g.searchParams.get("code_challenge")).not.toBe("verifier")
    expect(g.searchParams.get("scope")).toBe("openid email profile")
    const a = new URL(
      socialAuthorizationUrl(
        { ...google, provider: "apple" },
        { state: "state", nonce: "nonce", verifier: "unused" },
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
      verifier.verify(token(), google, {
        nonce: "the-nonce",
        startedAt: clock,
      }),
    ).resolves.toEqual({
      provider: "google",
      subject: "subject-1",
      email: "user@example.com",
      emailAuthoritative: false,
    })
    await expect(
      verifier.verify(token({ email_verified: false }), google, {
        nonce: "the-nonce",
        startedAt: clock,
      }),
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
          { nonce: "the-nonce", startedAt: clock },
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
        { nonce: "the-nonce", startedAt: clock },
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
        { nonce: "the-nonce", startedAt: clock },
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
        { nonce: "the-nonce", startedAt: clock },
      ),
    ).rejects.toThrow()
    const duplicate = () => Promise.resolve(Response.json({ keys: [jwk, jwk] }))
    await expect(
      new SocialIdentityVerifier(duplicate as typeof fetch, () => clock).verify(
        token(),
        google,
        { nonce: "the-nonce", startedAt: clock },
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
        { nonce: "the-nonce", startedAt: clock },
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
        { nonce: "the-nonce", startedAt: clock },
      ),
    ).resolves.toMatchObject({
      subject: "subject-1",
      email: null,
      emailAuthoritative: false,
    })
  })
  it("exchanges a Google code with matching redirect and PKCE, never exposing other tokens", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = []
    const request: typeof fetch = (url, init) => {
      const requestUrl = url instanceof Request ? url.url : url.toString()
      requests.push({ url: requestUrl, init })

      return Promise.resolve(
        requestUrl.endsWith("/token")
          ? Response.json({
              id_token: token(),
              access_token: "must-not-persist",
              refresh_token: "must-not-persist",
            })
          : Response.json({ keys: [jwk] }),
      )
    }
    const identity = await new SocialIdentityVerifier(
      request,
      () => clock,
    ).exchange(google, {
      code: "single-use-code",
      nonce: "the-nonce",
      verifier: "verifier",
      startedAt: clock,
    })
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
    const huge = () => Promise.resolve(new Response(" ".repeat(65537)))
    await expect(
      new SocialIdentityVerifier(huge as typeof fetch, () => clock).verify(
        token(),
        google,
        { nonce: "the-nonce", startedAt: clock },
      ),
    ).rejects.toThrow()
    const failed = () =>
      Promise.resolve(
        Response.json(
          { error: "invalid_client", secret: "private" },
          { status: 400 },
        ),
      )
    await expect(
      new SocialIdentityVerifier(failed as typeof fetch).exchange(google, {
        code: "code",
        nonce: "nonce",
        verifier: "verifier",
        startedAt: clock,
      }),
    ).rejects.toThrow("social-provider-failed")
  })
  it("rejects an incomplete Google exchange before contacting the provider", async () => {
    const request = vi.fn<typeof fetch>()

    await expect(
      new SocialIdentityVerifier(request, () => clock).exchange(
        { ...google, clientSecret: undefined },
        {
          code: "code",
          nonce: "nonce",
          verifier: "verifier",
          startedAt: clock,
        },
      ),
    ).rejects.toThrow("social-provider-unavailable")
    expect(request).not.toHaveBeenCalled()
  })

  it.each(["success", "oversize", "read-error"] as const)(
    "retains reader ownership and cancels exactly once after %s",
    async (outcome) => {
      const failure = new Error("fixture-read-failed")
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (outcome === "read-error") {
            controller.error(failure)

            return
          }

          controller.enqueue(
            Buffer.from(
              outcome === "oversize"
                ? " ".repeat(65537)
                : JSON.stringify({ keys: [jwk] }),
            ),
          )

          if (outcome === "success") {
            controller.close()
          }
        },
      })
      const response = new Response(stream)
      const originalGetReader = stream.getReader.bind(stream)
      const trackReader = () => {
        const reader = originalGetReader()

        return {
          reader,
          read: vi.spyOn(reader, "read"),
          cancel: vi.spyOn(reader, "cancel"),
          release: vi.spyOn(reader, "releaseLock"),
        }
      }
      const tracked: Array<ReturnType<typeof trackReader>> = []
      const getReader = vi.spyOn(stream, "getReader").mockImplementation(() => {
        const entry = trackReader()
        tracked.push(entry)

        return entry.reader
      })
      const request: typeof fetch = () => Promise.resolve(response)

      try {
        const result = new SocialIdentityVerifier(request, () => clock).verify(
          token(),
          google,
          { nonce: "the-nonce", startedAt: clock },
        )

        if (outcome === "success") {
          await expect(result).resolves.toMatchObject({ subject: "subject-1" })
        } else if (outcome === "oversize") {
          await expect(result).rejects.toThrow("social-provider-failed")
        } else {
          await expect(result).rejects.toBe(failure)
        }

        expect(getReader).toHaveBeenCalledTimes(1)
        expect(tracked).toHaveLength(1)
        const [entry] = tracked
        expect(entry.read).toHaveBeenCalledTimes(outcome === "success" ? 2 : 1)
        expect(entry.cancel).toHaveBeenCalledTimes(1)
        expect(entry.release).not.toHaveBeenCalled()
        expect(stream.locked).toBe(true)
      } finally {
        getReader.mockRestore()
        for (const entry of tracked) {
          entry.read.mockRestore()
          entry.cancel.mockRestore()
          entry.release.mockRestore()
          entry.reader.releaseLock()
        }
      }
    },
  )
})
