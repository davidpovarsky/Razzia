/** Only fixed first-party renderer files may use the public static fallback. */
export interface RuntimeArtifact {
  name: string
  bytes: number
  sha256: string
}

interface RuntimeArtifactReadOptions {
  publicExample: boolean | "managed-client"
  token: string | null | undefined
  request?: typeof fetch
  managedHeaders?: HeadersInit
}

function canRecover(status: number) {
  return status === 404 || status === 408 || status === 429 || status >= 500
}

// The deployed web and API bundles may briefly be on different revisions.
// Both routes serve the same public immutable renderer, never game data.
// Always verify the expected build bytes before importing either response.
//
export async function readRuntimeArtifact(
  file: RuntimeArtifact,
  signal: AbortSignal,
  {
    publicExample,
    token,
    request = fetch,
    managedHeaders = {},
  }: RuntimeArtifactReadOptions,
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
    publicExample === "managed-client"
      ? `/api/client-access/preview/runtime/${file.sha256}/${file.name}`
      : `/api/extensions/preview/${
          publicExample ? "public-runtime" : "runtime"
        }/${file.sha256}/${file.name}`
  let response: Response | undefined = undefined

  try {
    let headers = managedHeaders

    if (publicExample !== "managed-client") {
      headers =
        token && !publicExample ? { Authorization: `Bearer ${token}` } : {}
    }

    response = await request(api, {
      headers,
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

  // Managed-client access remains fail-closed; no fallback may bypass that route.
  if (publicExample === "managed-client" && !response) {
    throw new Error("Preview unavailable")
  }

  if (
    publicExample !== "managed-client" &&
    (!response || canRecover(response.status))
  ) {
    signal.throwIfAborted()
    // No account token or cookies are sent to the public static asset route.
    response = await request(`/tadazz-application-runtime/${file.name}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    })
  }

  if (
    !response ||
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
