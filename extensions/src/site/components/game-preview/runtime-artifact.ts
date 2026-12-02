/** Only fixed first-party renderer files may use the public static fallback. */
export interface RuntimeArtifact {
  name: string
  bytes: number
  sha256: string
}

function canRecover(status: number) {
  return status === 404 || status === 408 || status === 429 || status >= 500
}

/** The deployed web and API bundles may briefly be on different revisions.
 * Both routes serve the same public immutable renderer, never game data.
 * Always verify the expected build bytes before importing either response.
 */
export async function readRuntimeArtifact(
  file: RuntimeArtifact,
  signal: AbortSignal,
  publicExample: boolean,
  token: string | null | undefined,
  request: typeof fetch = fetch,
): Promise<ArrayBuffer> {
  if (
    !["renderer.mjs", "renderer.css"].includes(file.name) ||
    !/^[a-f0-9]{64}$/u.test(file.sha256) ||
    file.bytes <= 0 ||
    file.bytes > 10_000_000 ||
    (!publicExample && !token)
  ) {
    throw new Error("Preview unavailable")
  }

  signal.throwIfAborted()
  const api =
    "/api/extensions/preview/" +
    (publicExample ? "public-runtime" : "runtime") +
    "/" +
    file.sha256 +
    "/" +
    file.name
  let response: Response | undefined

  try {
    response = await request(api, {
      headers:
        token && !publicExample ? { Authorization: "Bearer " + token } : {},
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    })
  } catch (error) {
    signal.throwIfAborted()
    if (
      !(error instanceof TypeError) &&
      !(error instanceof DOMException && error.name === "TimeoutError")
    ) {
      throw error
    }
  }

  if (!response || canRecover(response.status)) {
    signal.throwIfAborted()
    // No account token or cookies are sent to the public static asset route.
    response = await request("/tadazz-application-runtime/" + file.name, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    })
  }

  if (
    !response.ok ||
    Number(response.headers.get("Content-Length")) > file.bytes
  ) {
    throw new Error("Preview unavailable")
  }

  const bytes = await response.arrayBuffer()
  signal.throwIfAborted()
  if (bytes.byteLength !== file.bytes) {
    throw new Error("Preview artifact changed")
  }
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("")
  signal.throwIfAborted()
  if (digest !== file.sha256) {
    throw new Error("Preview artifact changed")
  }

  return bytes
}
