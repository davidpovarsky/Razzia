import { SiteApiError } from "../../adapters/client"

function isTransient(error: unknown) {
  return (
    (error instanceof SiteApiError &&
      (error.status === 408 || error.status === 429 || error.status >= 500)) ||
    error instanceof TypeError ||
    (error instanceof DOMException && error.name === "TimeoutError")
  )
}

/** Retry only read-only validation, not playback mutations or access denials. */
export async function retryPreviewValidation<T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted()

  try {
    const value = await read(
      AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    )
    signal.throwIfAborted()

    return value
  } catch (error) {
    signal.throwIfAborted()

    if (!isTransient(error)) {
      throw error
    }
  }

  signal.throwIfAborted()

  try {
    const value = await read(
      AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    )
    signal.throwIfAborted()

    return value
  } catch (error) {
    signal.throwIfAborted()

    throw error
  }
}
