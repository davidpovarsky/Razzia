import { stripAsciiControls, hasAsciiControls } from "./activity-text"
import { createHmac } from "node:crypto"
import { isIP } from "node:net"
import { activityMetadataSchemas } from "@razzia/common/validators/activity"
import type {
  ActivityActorClass,
  ActivityEvent,
  ActivityEventName,
  ActivityMetadata,
} from "@razzia/common/types/activity"

/** This module accepts server-created context. Never spread a browser body into it. */
export interface ActivityActorContext {
  accountId?: string | null
  authenticated?: boolean
  managedClient?: boolean
  /** A server-verified fixture/session designation, not a query/header flag. */
  testSessionVerified?: boolean
  userAgent?: string | null
}

export interface ActivityActorConfig {
  testAccounts: ReadonlySet<string>
  developerAccounts: ReadonlySet<string>
  staffAccounts: ReadonlySet<string>
}

const ACCOUNT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u
const PSEUDONYM_KINDS = new Set([
  "session",
  "visitor",
  "account",
  "client",
  "call",
  "request",
])
const BOT_UA =
  /(?:\bbot\b|\b[a-z0-9_-]*bot\/|crawler|spider|facebookexternalhit|headlesschrome|slackbot|discordbot|telegrambot|linkedinbot|bingpreview|google-inspectiontool)/iu
function configuredAccounts(value: string | undefined): ReadonlySet<string> {
  // Bounds prevent a mistaken environment value from becoming an unbounded policy.
  return new Set(
    (value ?? "")
      .slice(0, 32768)
      .split(",")
      .slice(0, 256)
      .map((part) => part.trim())
      .filter((part) => ACCOUNT_ID.test(part)),
  )
}

export function parseActivityActorConfig(
  env: Record<string, string | undefined> = process.env,
): ActivityActorConfig {
  return {
    testAccounts: configuredAccounts(env.TADAZZ_ACTIVITY_TEST_ACCOUNTS),
    developerAccounts: configuredAccounts(
      env.TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS,
    ),
    staffAccounts: configuredAccounts(env.TADAZZ_ACTIVITY_STAFF_ACCOUNTS),
  }
}

export function classifyActivityActor(
  context: ActivityActorContext,
  config: ActivityActorConfig = parseActivityActorConfig(),
): ActivityActorClass {
  if (context.testSessionVerified === true) {
    return "automated_test"
  }

  const account = context.accountId

  // Merely knowing an account ID does not establish an authenticated actor.
  if (
    account &&
    ACCOUNT_ID.test(account) &&
    (context.authenticated === true || context.managedClient === true)
  ) {
    if (config.testAccounts.has(account)) {
      return "automated_test"
    }

    if (config.developerAccounts.has(account)) {
      return "developer"
    }

    if (config.staffAccounts.has(account)) {
      return "staff"
    }

    return "customer"
  }

  // This is a coarse, explicitly heuristic crawler category, not an identity.
  if (
    typeof context.userAgent === "string" &&
    BOT_UA.test(context.userAgent.slice(0, 1024))
  ) {
    return "bot"
  }

  return "unknown"
}

/** No fallback to auth/payment secrets. Missing key means an unknown pseudonym. */
export function activityPseudonym(
  kind: string,
  value: unknown,
  secret: string | undefined = process.env.TADAZZ_ACTIVITY_HMAC_KEY,
): string | null {
  if (
    !PSEUDONYM_KINDS.has(kind) ||
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 4096
  ) {
    return null
  }

  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    return null
  }

  return createHmac("sha256", secret)
    .update(`tadazz:activity:v1:${kind}\u0000`, "utf8")
    .update(value, "utf8")
    .digest("hex")
}

export const pseudonymizeActivityIdentifier = activityPseudonym

/** Project against the single shared event catalog before validation; no raw fallback. */
export function sanitizeActivityMetadata(
  name: string,
  input: unknown,
  allowedCampaignValues: ReadonlySet<string> = new Set(
    (process.env.TADAZZ_ACTIVITY_ALLOWED_CAMPAIGNS ?? "")
      .slice(0, 8192)
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  ),
): ActivityMetadata {
  if (!Object.hasOwn(activityMetadataSchemas, name)) {
    return {}
  }

  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return {}
  }

  const schema = activityMetadataSchemas[name as ActivityEventName]
  const projected = Object.create(null) as ActivityMetadata
  const source = input as Record<string, unknown>
  for (const key of Object.keys(schema.shape)) {
    if (!Object.hasOwn(source, key)) {
      continue
    }

    const descriptor = Object.getOwnPropertyDescriptor(source, key)

    // Refuse getters: telemetry must not execute arbitrary object accessors.
    if (!descriptor || !("value" in descriptor)) {
      continue
    }

    const value = descriptor.value as unknown

    if (typeof value === "string") {
      if (value.length > 512 || hasAsciiControls(value)) {
        continue
      }

      if (["utmSource", "utmMedium", "utmCampaign"].includes(key)) {
        const campaign = safeActivityCampaign(value, allowedCampaignValues)

        if (campaign) {
          projected[key] = campaign
        }
      } else if (key === "referrerOrigin") {
        const origin = safeActivityReferrerOrigin(value)

        if (origin) {
          projected[key] = origin
        }
      } else if (key === "lineId" && /^\+?\d{7,}$/u.test(value)) {
        continue
      } else {
        projected[key] = value
      }
    } else if (
      typeof value === "boolean" ||
      value === null ||
      (typeof value === "number" && Number.isFinite(value))
    ) {
      projected[key] = value
    }
  }
  const parsed = schema.safeParse(projected)

  return parsed.success ? parsed.data : {}
}

export type ActivityConsent = "granted" | "denied" | "unset"

export function parseActivityConsent(value: unknown): ActivityConsent {
  if (value === "granted") {
    return "granted"
  }

  if (value === "denied") {
    return "denied"
  }

  return "unset"
}

export function permitsOptionalActivity(value: unknown): boolean {
  return parseActivityConsent(value) === "granted"
}

export const ACTIVITY_PAGE_KEYS = [
  "landing",
  "studio",
  "editor",
  "gallery",
  "client_access",
  "client_games",
  "game",
  "checkout",
  "account",
  "unknown",
] as const

export type ActivityPageKey = (typeof ACTIVITY_PAGE_KEYS)[number]

/** Receives a known UI page key, never returns any part of an arbitrary URL. */
export function safeActivityPageKey(value: unknown): ActivityPageKey {
  return typeof value === "string" &&
    (ACTIVITY_PAGE_KEYS as readonly string[]).includes(value)
    ? (value as ActivityPageKey)
    : "unknown"
}

export function safeActivityReferrerOrigin(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    hasAsciiControls(value, true)
  ) {
    return null
  }

  try {
    const url = new URL(value)

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return null
    }

    // URLs with IP literals/localhost are not useful campaign provenance.
    if (
      isIP(url.hostname.replace(/^\[|\]$/gu, "")) ||
      url.hostname === "localhost"
    ) {
      return null
    }

    const origin = url.origin.toLowerCase()

    return origin.length <= 200 ? origin : null
  } catch {
    return null
  }
}

/** Campaign values must already be in a server-owned list; arbitrary UTM text is dropped. */
export function safeActivityCampaign(
  value: unknown,
  allowed: ReadonlySet<string>,
): string | null {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(value)
  ) {
    return null
  }

  return allowed.has(value) ? value : null
}

export function coarseActivityDevice(
  userAgent: unknown,
): Pick<ActivityEvent, "device" | "browser"> {
  if (typeof userAgent !== "string" || userAgent.length === 0) {
    return { device: "unknown", browser: "unknown" }
  }

  const ua = userAgent.slice(0, 1024)

  if (BOT_UA.test(ua)) {
    return { device: "bot", browser: "unknown" }
  }

  const browser: ActivityEvent["browser"] = (() => {
    if (/Edg(?:e|A|iOS)?\//u.test(ua)) {
      return "edge"
    }

    if (/(?:Firefox|FxiOS)\//u.test(ua)) {
      return "firefox"
    }

    if (/(?:Chrome|CriOS)\//u.test(ua)) {
      return "chrome"
    }

    if (/Safari\//u.test(ua)) {
      return "safari"
    }

    return "other"
  })()
  const device: ActivityEvent["device"] = (() => {
    if (
      /iPad|Tablet|PlayBook|Silk\//iu.test(ua) ||
      (/Android/iu.test(ua) && !/Mobile/iu.test(ua))
    ) {
      return "tablet"
    }

    if (/Mobile|iPhone|iPod|Android/iu.test(ua)) {
      return "mobile"
    }

    if (/Windows NT|Macintosh|X11|CrOS/iu.test(ua)) {
      return "desktop"
    }

    return "unknown"
  })()

  return { device, browser }
}

type ActivityHeaders = Headers | Record<string, unknown>

export interface ActivityCountryContext {
  peerAddress?: string | null
  headers?: ActivityHeaders
}

export interface ActivityCountryConfig {
  /** Exact socket peer addresses verified by the deployer. No trust-all/private-ranges default. */
  trustedProxyAddresses?: ReadonlySet<string> | readonly string[]
  /** Set ONLY after verifying the trusted edge strips/overwrites this incoming header. */
  trustedCountryHeader?: string
  /** Canonical single-IP header overwritten by the trusted edge; never an XFF chain. */
  trustedClientIpHeader?: string
  /** Local database lookup only. This helper makes no requests and never persists an IP. */
  geoLookup?: (address: string) => string | null | undefined
}

const COUNTRY_CODES = new Set(
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  ),
)
function canonicalIp(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64 || /[\s,%]/u.test(value)) {
    return null
  }

  let ip = value.toLowerCase()

  if (ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) {
    ip = ip.slice(7)
  }

  return isIP(ip) ? ip : null
}
function headerValue(
  headers: ActivityHeaders | undefined,
  name: string,
): string | null {
  if (!headers || !/^[a-z0-9-]{1,80}$/iu.test(name)) {
    return null
  }

  if (headers instanceof Headers) {
    return headers.get(name)
  }

  const key = Object.keys(headers).find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase(),
  )

  if (!key) {
    return null
  }

  const descriptor = Object.getOwnPropertyDescriptor(headers, key)

  return descriptor &&
    "value" in descriptor &&
    typeof descriptor.value === "string"
    ? descriptor.value
    : null
}
function countryCode(value: unknown): string | null {
  return typeof value === "string" && COUNTRY_CODES.has(value) ? value : null
}
function globallyRoutable(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a = 0, b = 0, c = 0] = ip.split(".").map(Number)

    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    )
  }

  // Global IPv6 unicast. Documentation prefix never establishes a geography.
  return /^[23][0-9a-f]{0,3}:/u.test(ip) && !ip.startsWith("2001:db8:")
}

export function resolveActivityCountry(
  context: ActivityCountryContext,
  config: ActivityCountryConfig = {},
): Pick<ActivityEvent, "countryCode" | "countrySource"> {
  const unknown = { countryCode: null, countrySource: "unknown" } as const
  const peer = canonicalIp(context.peerAddress)

  if (!peer) {
    return unknown
  }

  const trusted = [...(config.trustedProxyAddresses ?? [])].some(
    (address) => canonicalIp(address) === peer,
  )

  if (trusted && config.trustedCountryHeader) {
    const code = countryCode(
      headerValue(context.headers, config.trustedCountryHeader),
    )

    if (code) {
      return { countryCode: code, countrySource: "trusted_edge" }
    }
  }

  const address = (() => {
    if (trusted) {
      if (config.trustedClientIpHeader) {
        return canonicalIp(
          headerValue(context.headers, config.trustedClientIpHeader),
        )
      }

      return null
    }

    return peer
  })()

  if (!address || !globallyRoutable(address) || !config.geoLookup) {
    return unknown
  }

  try {
    const code = countryCode(config.geoLookup(address))

    return code ? { countryCode: code, countrySource: "local_geoip" } : unknown
  } catch {
    return unknown
  }
}

/** CSV syntax escaping does not prevent spreadsheet formulas; apply both protections. */
export function safeActivityCsvCell(
  value: string | number | boolean | null | undefined,
): string {
  let text = value === null || value === undefined ? "" : String(value)
  text = stripAsciiControls(text, true)

  if (/^[\s]*[=+@-]/u.test(text) || /^[\t\r\n]/u.test(text)) {
    text = `'${text}`
  }

  return `"${text.replace(/"/gu, '""')}"`
}
