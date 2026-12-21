const ANONYMOUS_TOKENS = new Set([
  "anonymous",
  "withheld",
  "private",
  "restricted",
  "unknown",
  "unavailable",
  "blocked",
  "hidden",
  "no-caller-id",
  "nocallerid",
  "noparty",
])

const BIDI_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu
const SEPARATORS = /[\s().\-\u2010-\u2015\u2212]+/gu
const E164_RE = /^\+[1-9][0-9]{7,14}$/u
const IL_LOCAL_RE = /^0[2345789][0-9]{7,8}$/u
const IL_CC_RE = /^972[0-9]{8,9}$/u
const UK_LOCAL_RE = /^0[12378][0-9]{9}$/u
const UK_CC_RE = /^44[0-9]{9,10}$/u

export interface NormalizeSupportPhoneOptions {
  defaultRegion?: "he" | "en" | null
}

/**
 * Normalize a phone number to strict international E.164 (`+[1-9][0-9]{7,14}`).
 *
 * - Rejects anonymous/withheld/private/restricted/unknown/empty strings immediately.
 * - Strips spaces, dashes, parentheses, dots, and Unicode directional marks.
 * - Converts a leading `00` international exit prefix to `+`.
 * - When `defaultRegion` is `"he"`, converts Israeli local `0[2345789]...` or `972...` numbers to `+972...`.
 * - When `defaultRegion` is `"en"`, converts UK local `0[12378]...` or `44...` numbers to `+44...`.
 * - When `defaultRegion` is `null` or omitted, requires an explicit `+` or `00` prefix so there is no country ambiguity.
 */
export function normalizeSupportPhone(
  raw: unknown,
  opts?: NormalizeSupportPhoneOptions,
): string | null {
  if (typeof raw !== "string") {
    return null
  }

  const trimmed = raw.replace(BIDI_MARKS, "").trim()

  if (!trimmed || trimmed.length > 64) {
    return null
  }

  const lower = trimmed.toLowerCase()

  if (ANONYMOUS_TOKENS.has(lower) || /[a-z]/iu.test(lower)) {
    return null
  }

  const stripped = trimmed.replace(SEPARATORS, "")

  if (!stripped) {
    return null
  }

  let candidate = ""

  if (stripped.startsWith("+")) {
    candidate = stripped
  } else if (stripped.startsWith("00")) {
    candidate = `+${stripped.slice(2)}`
  } else {
    const region = opts?.defaultRegion ?? null

    if (region === "he") {
      if (IL_LOCAL_RE.test(stripped)) {
        candidate = `+972${stripped.slice(1)}`
      } else if (IL_CC_RE.test(stripped)) {
        candidate = `+${stripped}`
      } else {
        return null
      }
    } else if (region === "en") {
      if (UK_LOCAL_RE.test(stripped)) {
        candidate = `+44${stripped.slice(1)}`
      } else if (UK_CC_RE.test(stripped)) {
        candidate = `+${stripped}`
      } else {
        return null
      }
    } else {
      return null
    }
  }

  return E164_RE.test(candidate) ? candidate : null
}
