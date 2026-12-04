/**
 * Root host must apply these to the actual consent HTML/HEAD route before send.
 * This additive policy does not activate an issuer or configure a listener.
 */

export const oauthConsentSecurityHeaders = Object.freeze({
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
})

/**
 * Fetch joins enforced CSP fields with commas. Policies intersect, while the
 * browser uses only the first occurrence of a directive within each policy.
 */
export function hasFrameAncestorsNonePolicy(value: string | null): boolean {
  return (value ?? "").split(",").some((policy) => {
    const directive = policy
      .split(";")
      .map((part) => part.trim().split(/\s+/u))
      .find((tokens) => tokens[0]?.toLowerCase() === "frame-ancestors")

    return directive?.length === 2 && directive[1]?.toLowerCase() === "'none'"
  })
}
