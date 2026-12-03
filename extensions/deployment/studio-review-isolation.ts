/**
 * Review processes retain operating-system/toolchain settings only. Provider,
 * cloud, proxy, injected Node options and future application credentials never
 * enter the real application imported by the review launcher.
 */
const inheritedRuntimeNames = new Set([
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "HOME",
  "USERPROFILE",
  "USER",
  "LOGNAME",
  "TMP",
  "TEMP",
  "TMPDIR",
  "LANG",
  "LANGUAGE",
  "TZ",
  "TERM",
  "COLORTERM",
  "NO_COLOR",
  "FORCE_COLOR",
  "NODE_EXTRA_CA_CERTS",
])

export function isolateReviewEnvironment(environment: NodeJS.ProcessEnv): void {
  for (const name of Object.keys(environment)) {
    if (
      !inheritedRuntimeNames.has(name.toUpperCase()) &&
      !/^LC_[A-Z_]+$/u.test(name)
    ) {
      Reflect.deleteProperty(environment, name)
    }
  }
}

const providerHosts = [
  "stripe.com",
  "paddle.com",
  "creem.io",
  "resend.com",
  "twilio.com",
  "call2all.co.il",
  "yemot.co.il",
  "yemot.net",
  "aaisp.net.uk",
  "aa.net.uk",
  "tadazz.com",
]
const redirectStatuses = new Set([301, 302, 303, 307, 308])

export function reviewProviderTarget(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.+$/u, "")

  return providerHosts.some(
    (provider) => host === provider || host.endsWith(`.${provider}`),
  )
}

/**
 * The review UI still uses public read-only artwork and its own local APIs.
 * Payment/mail/telephone/production destinations and remote writes stay closed,
 * including redirects. The guard is installed before application imports.
 * This protects the fetch-based transports used by this application; it is
 * not represented as a kernel firewall for arbitrary third-party code.
 */
export function createReviewFetch(
  transport: typeof fetch,
  options: { origin: string; port: number },
): typeof fetch {
  const ownOrigins = new Set([
    new URL(options.origin).origin,
    `http://127.0.0.1:${options.port}`,
    `http://[::1]:${options.port}`,
  ])

  return async (input, init) => {
    let request = new Request(input, init)
    const { redirect } = request
    for (let hop = 0; hop <= 20; hop += 1) {
      const url = new URL(request.url)
      const local = ownOrigins.has(url.origin)

      if (
        reviewProviderTarget(url) ||
        (!local && request.method !== "GET" && request.method !== "HEAD")
      ) {
        throw new TypeError(
          "External provider operations are disabled in Studio review",
        )
      }

      // Redirect destinations must be inspected before the next transport.
      // oxlint-disable-next-line no-await-in-loop
      const response = await transport(request.clone(), { redirect: "manual" })
      const location = response.headers.get("location")

      if (
        !redirectStatuses.has(response.status) ||
        !location ||
        redirect === "manual"
      ) {
        return response
      }

      // Release the redirect body before following its validated target.
      // oxlint-disable-next-line no-await-in-loop
      await response.body?.cancel()

      if (redirect === "error" || hop === 20) {
        throw new TypeError("Studio review redirect is not permitted")
      }

      const next = new URL(location, url)
      const method =
        (response.status === 303 && request.method !== "HEAD") ||
        ((response.status === 301 || response.status === 302) &&
          request.method === "POST")
          ? "GET"
          : request.method
      const headers = new Headers(request.headers)

      if (next.origin !== url.origin) {
        headers.delete("authorization")
        headers.delete("proxy-authorization")
        headers.delete("cookie")
      }

      const following: RequestInit & { duplex?: "half" } = {
        method,
        headers,
        signal: request.signal,
        redirect,
        credentials: request.credentials,
        cache: request.cache,
        referrer: request.referrer,
        referrerPolicy: request.referrerPolicy,
      }

      if (method !== "GET" && method !== "HEAD" && request.body) {
        following.body = request.body
        following.duplex = "half"
      } else {
        headers.delete("content-length")
        headers.delete("content-type")
      }

      request = new Request(next, following)
    }
    throw new TypeError("Studio review redirect is not permitted")
  }
}
