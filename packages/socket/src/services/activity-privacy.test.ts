import { describe, expect, it } from "vitest"
import {
  activityPseudonym,
  classifyActivityActor,
  coarseActivityDevice,
  parseActivityActorConfig,
  parseActivityConsent,
  permitsOptionalActivity,
  resolveActivityCountry,
  safeActivityCampaign,
  safeActivityCsvCell,
  safeActivityPageKey,
  safeActivityReferrerOrigin,
  sanitizeActivityMetadata,
} from "./activity-privacy"

const secret = "synthetic-test-key-not-for-production-123456789"
const unknownCountry = { countryCode: null, countrySource: "unknown" }

describe("activity privacy: credential minimization", () => {
  it("pseudonymizes credentials deterministically with domain and key separation", () => {
    const sid = "synthetic-live-credential-never-persist"
    const result = activityPseudonym("session", sid, secret)
    expect(result).toMatch(/^[a-f0-9]{64}$/u)
    expect(result).not.toContain(sid)
    expect(result).toBe(activityPseudonym("session", sid, secret))
    expect(result).not.toBe(activityPseudonym("call", sid, secret))
    expect(result).not.toBe(
      activityPseudonym("session", sid, `${secret}-rotated`),
    )
  })

  it("does not substitute a public hash or another secret when configuration is missing", () => {
    expect(activityPseudonym("session", "sid", "")).toBeNull()
    expect(activityPseudonym("session", "sid", "too-short")).toBeNull()
    expect(activityPseudonym("unsupported", "sid", secret)).toBeNull()
    expect(activityPseudonym("session", "x".repeat(4097), secret)).toBeNull()
    expect(activityPseudonym("session", { token: "sid" }, secret)).toBeNull()
  })
})

describe("activity privacy: server-owned actor classification", () => {
  const config = parseActivityActorConfig({
    TADAZZ_ACTIVITY_TEST_ACCOUNTS: "test-1, shared-1, <script>, \n",
    TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS: "developer-1, shared-1",
    TADAZZ_ACTIVITY_STAFF_ACCOUNTS: "staff-1, developer-1",
  })

  it("only attributes configured accounts after authentication", () => {
    expect(classifyActivityActor({ accountId: "staff-1" }, config)).toBe(
      "unknown",
    )
    expect(
      classifyActivityActor(
        { accountId: "staff-1", authenticated: true },
        config,
      ),
    ).toBe("staff")
    expect(
      classifyActivityActor(
        { accountId: "developer-1", authenticated: true },
        config,
      ),
    ).toBe("developer")
    expect(
      classifyActivityActor(
        { accountId: "shared-1", authenticated: true },
        config,
      ),
    ).toBe("automated_test")
    expect(
      classifyActivityActor(
        { accountId: "customer-1", managedClient: true },
        config,
      ),
    ).toBe("customer")
    expect(config.testAccounts.has("<script>")).toBe(false)
  })

  it("treats verified test sessions separately and leaves anonymous humans unknown", () => {
    expect(classifyActivityActor({ testSessionVerified: true }, config)).toBe(
      "automated_test",
    )
    expect(
      classifyActivityActor({ userAgent: "Mozilla/5.0 Safari/605.1" }, config),
    ).toBe("unknown")
    expect(
      classifyActivityActor(
        { userAgent: "TelegramBot (like TwitterBot)" },
        config,
      ),
    ).toBe("bot")
    expect(
      classifyActivityActor(
        {
          accountId: "customer-1",
          authenticated: true,
          userAgent: "Googlebot/2.1",
        },
        config,
      ),
    ).toBe("customer")
  })
})

describe("activity privacy: one explicit metadata catalog", () => {
  it("retains allowed operational values and drops nested payloads, phone numbers and tokens", () => {
    const output = sanitizeActivityMetadata("phone.failed", {
      provider: "bms",
      lineId: "uk-main",
      reasonCode: "invalid_room",
      latencyMs: 120,
      caller: "+447700900123",
      token: "not-real-secret",
      headers: { Authorization: "Bearer fake" },
      payload: { number: "+447700900123" },
      ip: "203.0.113.4",
    })
    expect(output).toEqual({
      provider: "bms",
      lineId: "uk-main",
      reasonCode: "invalid_room",
      latencyMs: 120,
    })
    expect(JSON.stringify(output)).not.toMatch(
      /447700|secret|Bearer|203\.0\.113/u,
    )
  })

  it("does not retain a full destination number disguised as a line ID", () => {
    expect(
      sanitizeActivityMetadata("phone.inbound", {
        provider: "bms",
        lineId: "447700900123",
      }),
    ).toEqual({ provider: "bms" })
  })

  it("will not turn free-text exceptions or arbitrary keys into stored data", () => {
    expect(
      sanitizeActivityMetadata("error.server", {
        reasonCode: "unknown",
        component: "api",
        message: "a@example.test token=secret",
        stack: "private stack",
      }),
    ).toEqual({ reasonCode: "unknown", component: "api" })
    expect(
      sanitizeActivityMetadata("error.server", {
        reasonCode: "User a@example.test failed",
      }),
    ).toEqual({})
    expect(
      sanitizeActivityMetadata("unknown.event", { message: "secret" }),
    ).toEqual({})
    expect(
      sanitizeActivityMetadata("constructor", { value: "secret" }),
    ).toEqual({})
  })

  it("rejects invalid required values and never coerces a checkout success", () => {
    expect(
      sanitizeActivityMetadata("checkout.succeeded", {
        amountMinor: 10000,
        currency: "GBP",
        card: "4242424242424242",
      }),
    ).toEqual({ amountMinor: 10000, currency: "GBP" })
    expect(
      sanitizeActivityMetadata("checkout.succeeded", {
        amountMinor: "10000",
        currency: "GBP",
      }),
    ).toEqual({})
    expect(
      sanitizeActivityMetadata("checkout.succeeded", {
        amountMinor: Number.NaN,
        currency: "GBP",
      }),
    ).toEqual({})
    expect(
      sanitizeActivityMetadata("phone.inbound", {
        callId: "raw-provider-credential",
      }),
    ).toEqual({})
  })

  it("removes log injection and does not execute property getters", () => {
    let called = false
    const data = {
      get provider() {
        called = true

        return "stripe"
      },
      reasonCode: "unknown",
    }
    expect(sanitizeActivityMetadata("checkout.failed", data)).toEqual({
      reasonCode: "unknown",
    })
    expect(called).toBe(false)
    expect(
      sanitizeActivityMetadata("editor.saved", {
        themeId: "theme\nsecret",
        durationMs: 30,
      }),
    ).toEqual({ durationMs: 30 })
  })

  it("requires configured campaign tokens and keeps only the referrer origin", () => {
    expect(
      sanitizeActivityMetadata(
        "page.viewed",
        {
          pageKey: "landing",
          referrerOrigin: "https://example.test/private?token=fake#secret",
          utmSource: "newsletter",
          utmCampaign: "customer-full-name",
          url: "/access/real-code",
        },
        new Set(["newsletter"]),
      ),
    ).toEqual({
      pageKey: "landing",
      referrerOrigin: "https://example.test",
      utmSource: "newsletter",
    })
  })
})

describe("activity privacy: optional analytics consent", () => {
  it.each([
    undefined,
    null,
    true,
    false,
    1,
    "true",
    "yes",
    "GRANTED",
    { consent: "granted" },
  ])("does not treat %j as consent", (value) => {
    expect(parseActivityConsent(value)).toBe("unset")
    expect(permitsOptionalActivity(value)).toBe(false)
  })
  it("accepts only the exact recorded choice and honors denial", () => {
    expect(permitsOptionalActivity("granted")).toBe(true)
    expect(parseActivityConsent("denied")).toBe("denied")
    expect(permitsOptionalActivity("denied")).toBe(false)
  })
})

describe("activity privacy: coarse browsing context", () => {
  it("never returns a credential-bearing route or referrer", () => {
    expect(safeActivityPageKey("editor")).toBe("editor")
    expect(
      safeActivityPageKey("/client/access/synthetic-code?token=fake"),
    ).toBe("unknown")
    expect(
      safeActivityReferrerOrigin("https://example.test/a?token=fake#private"),
    ).toBe("https://example.test")
    expect(
      safeActivityReferrerOrigin("https://user:password@example.test/"),
    ).toBeNull()
    expect(
      safeActivityReferrerOrigin("https://example.test/\nsecret"),
    ).toBeNull()
    expect(safeActivityReferrerOrigin("javascript:alert(1)")).toBeNull()
    expect(safeActivityReferrerOrigin("http://127.0.0.1/private")).toBeNull()
    expect(safeActivityCampaign("newspaper", new Set(["newspaper"]))).toBe(
      "newspaper",
    )
    expect(
      safeActivityCampaign("a@example.test", new Set(["a@example.test"])),
    ).toBeNull()
  })
  it("returns device/browser categories without the original user agent", () => {
    expect(
      coarseActivityDevice(
        "Mozilla/5.0 (iPad; CPU OS 27_0) AppleWebKit/605.1 Version/27.0 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ device: "tablet", browser: "safari" })
    expect(
      coarseActivityDevice(
        "Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/130.0 Safari/537.36 Edg/130.0",
      ),
    ).toEqual({ device: "desktop", browser: "edge" })
    expect(coarseActivityDevice(null)).toEqual({
      device: "unknown",
      browser: "unknown",
    })
  })
})

describe("activity privacy: verified edge geography", () => {
  it("ignores spoofed country and XFF headers from untrusted peers", () => {
    expect(
      resolveActivityCountry(
        {
          peerAddress: "8.8.8.8",
          headers: { "x-tadazz-country": "IL", "x-forwarded-for": "1.1.1.1" },
        },
        {
          trustedProxyAddresses: ["127.0.0.1"],
          trustedCountryHeader: "x-tadazz-country",
        },
      ),
    ).toEqual(unknownCountry)
  })
  it("requires explicit verified header configuration even for a trusted peer", () => {
    const context = {
      peerAddress: "127.0.0.1",
      headers: { "x-tadazz-country": "GB" },
    }
    expect(
      resolveActivityCountry(context, { trustedProxyAddresses: ["127.0.0.1"] }),
    ).toEqual(unknownCountry)
    expect(
      resolveActivityCountry(context, {
        trustedProxyAddresses: ["127.0.0.1"],
        trustedCountryHeader: "x-tadazz-country",
      }),
    ).toEqual({ countryCode: "GB", countrySource: "trusted_edge" })
  })
  it("rejects unknown, malformed and multi-valued countries", () => {
    const config = {
      trustedProxyAddresses: ["127.0.0.1"],
      trustedCountryHeader: "x-tadazz-country",
    }
    for (const value of [
      "XX",
      "ZZ",
      "GB,IL",
      "il",
      ["GB"],
      "GB\r\nInjected: true",
    ]) {
      expect(
        resolveActivityCountry(
          { peerAddress: "127.0.0.1", headers: { "x-tadazz-country": value } },
          config,
        ),
      ).toEqual(unknownCountry)
    }
  })
  it("only resolves a canonical overwritten single client IP at a trusted edge", () => {
    const seen: string[] = []
    const config = {
      trustedProxyAddresses: ["127.0.0.1"],
      trustedClientIpHeader: "x-tadazz-client-ip",
      geoLookup: (ip: string) => {
        seen.push(ip)

        return "IL"
      },
    }
    expect(
      resolveActivityCountry(
        {
          peerAddress: "::ffff:127.0.0.1",
          headers: new Headers({ "X-Tadazz-Client-IP": "1.1.1.1" }),
        },
        config,
      ),
    ).toEqual({ countryCode: "IL", countrySource: "local_geoip" })
    expect(seen).toEqual(["1.1.1.1"])
    expect(
      resolveActivityCountry(
        {
          peerAddress: "127.0.0.1",
          headers: { "x-tadazz-client-ip": "1.1.1.1, 8.8.8.8" },
        },
        config,
      ),
    ).toEqual(unknownCountry)
  })
  it("leaves private, documentation, malformed and failed lookup addresses unknown", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "192.168.2.1",
      "203.0.113.5",
      "2001:db8::1",
      "fd00::1",
      "127.0.0.1:8080",
      "::1",
      "bad",
    ]) {
      expect(
        resolveActivityCountry({ peerAddress: ip }, { geoLookup: () => "GB" }),
      ).toEqual(unknownCountry)
    }
    expect(
      resolveActivityCountry(
        { peerAddress: "8.8.8.8" },
        {
          geoLookup: () => {
            throw new Error("synthetic database failure")
          },
        },
      ),
    ).toEqual(unknownCountry)
  })
})

describe("activity privacy: spreadsheet-safe export", () => {
  it("escapes delimiters/quotes and neutralizes formulas including leading whitespace", () => {
    expect(safeActivityCsvCell('hello,"world"')).toBe('"hello,""world"""')
    for (const value of [
      '=HYPERLINK("https://example.test")',
      "+1",
      "-1",
      "@SUM(A1)",
      "  =1",
      "\t=1",
      "\r=1",
    ]) {
      expect(safeActivityCsvCell(value).startsWith("\"'")).toBe(true)
    }
    expect(safeActivityCsvCell(null)).toBe('""')
    expect(safeActivityCsvCell(120)).toBe('"120"')
  })
})
