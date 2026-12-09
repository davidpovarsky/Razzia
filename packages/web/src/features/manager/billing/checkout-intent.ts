const pendingRequests = new Map<string, string>()
const fallbackCapacity = 256
// Once storage alone holds an identity, an unreadable uncached key is ambiguous.
// Keep that case closed for this page instead of inventing a replacement purchase.
let hasUncachedRequests = false

// oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
export function checkoutRequestId(
  account: string,
  planId: string,
  currency: string,
  gameId?: string,
  quizId?: string,
  grantId?: string,
) {
  const key = `tadazz-checkout:${account}:${planId}:${currency}:${gameId ?? ""}${quizId ? `:quiz:${quizId}` : ""}${grantId ? `:licence:${grantId}` : ""}`
  let stored: string | null = null
  let readable = true

  try {
    stored = sessionStorage.getItem(key)
  } catch {
    readable = false
  }

  const known = stored || pendingRequests.get(key)

  if (!known && !readable && hasUncachedRequests) {
    throw new Error("extensions:billing.errors.unavailable")
  }

  const id = known ?? crypto.randomUUID()
  let persisted = Boolean(stored)

  if (!stored) {
    try {
      sessionStorage.setItem(key, id)
      persisted = readable
    } catch {
      // A failed write must retain the same request through sequential retries.
    }
  }

  if (pendingRequests.has(key) || pendingRequests.size < fallbackCapacity) {
    pendingRequests.set(key, id)
  } else if (!persisted) {
    // Never evict a pending purchase to make room for a potentially duplicate one.
    throw new Error("extensions:billing.errors.unavailable")
  } else {
    hasUncachedRequests = true
  }

  return {
    id,
    clear: () => {
      const ownsFallback = pendingRequests.get(key) === id

      if (ownsFallback) {
        pendingRequests.delete(key)
      }

      try {
        if (sessionStorage.getItem(key) === id) {
          sessionStorage.removeItem(key)
        }
      } catch {
        // A late callback must not clear the replacement request's identity.
        if (ownsFallback) {
          try {
            sessionStorage.removeItem(key)
          } catch {
            // Restricted storage: the page-local fallback is already cleared.
          }
        }
      }
    },
  }
}
