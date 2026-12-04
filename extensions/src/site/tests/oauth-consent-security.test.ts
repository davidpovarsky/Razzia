import { describe, expect, it } from "vitest"
import { hasFrameAncestorsNonePolicy } from "../oauth-consent-headers"

describe("enforced consent CSP policy lists", () => {
  it.each([
    "frame-ancestors 'none'",
    "default-src 'self'; frame-ancestors 'none'; object-src 'none'",
    "frame-ancestors 'none', object-src 'none'; base-uri 'self'",
    "object-src 'none'; base-uri 'self', frame-ancestors 'none'",
    "frame-ancestors https://host.invalid, frame-ancestors 'none'",
    "frame-ancestors 'none'; frame-ancestors *",
    "  FRAME-ANCESTORS  'NONE'  ",
  ])("recognizes an enforced framing denial in %s", (value) => {
    expect(hasFrameAncestorsNonePolicy(value)).toBe(true)
  })

  it.each([
    null,
    "",
    "default-src 'none'",
    "frame-src 'none'",
    "not-frame-ancestors 'none'",
    "frame-ancestors 'self'",
    "frame-ancestors *; frame-ancestors 'none'",
    "frame-ancestors 'none' https://host.invalid",
    "frame-ancestors 'none-more'",
    "frame-ancestors; frame-ancestors 'none'",
    "frame-ancestors 'none' garbage, object-src 'none'",
  ])("rejects absent, permissive or shadowed denial in %s", (value) => {
    expect(hasFrameAncestorsNonePolicy(value)).toBe(false)
  })
})
