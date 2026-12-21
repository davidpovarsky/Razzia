import { SESSION_ROLES } from "@razzia/common/constants"
import type {
  SessionClaims,
  SessionResponse,
  SessionRole,
} from "@razzia/common/types/auth"

const TOKEN_KEY = "token"
const SIGNED_OUT_KEY = "tadazz.explicit-sign-out"

const EXPIRY_SKEW_SECONDS = 30

const withStorage = <T>(action: () => T): T | null => {
  try {
    return action()
  } catch {
    return null
  }
}

const readStorage = (key: string) =>
  withStorage(() => localStorage.getItem(key))

const writeStorage = (key: string, value: string) =>
  withStorage(() => localStorage.setItem(key, value))

const removeStorage = (key: string) =>
  withStorage(() => localStorage.removeItem(key))

removeStorage("client_id")

let memoryToken: string | null = null
let sessionRevision = 0

const decodeClaims = (token: string): SessionClaims | null => {
  try {
    const [, payload] = token.split(".")

    if (!payload) {
      return null
    }

    const json = atob(payload.replace(/-/gu, "+").replace(/_/gu, "/"))
    const claims = JSON.parse(json) as SessionClaims

    if (typeof claims.sub !== "string" || typeof claims.exp !== "number") {
      return null
    }

    return claims
  } catch {
    return null
  }
}

const explicitlySignedOut = () => readStorage(SIGNED_OUT_KEY) === "1"

export const getToken = (): string | null => {
  const token = memoryToken ?? readStorage(TOKEN_KEY)

  if (
    token &&
    explicitlySignedOut() &&
    decodeClaims(token)?.role === SESSION_ROLES.MANAGER
  ) {
    return null
  }

  return token
}

const writeSessionToken = (token: string) => {
  sessionRevision += 1
  memoryToken = token
  writeStorage(TOKEN_KEY, token)
}

/** An explicit successful account login ends a prior local sign-out. */
export const setToken = (token: string) => {
  if (decodeClaims(token)?.role === SESSION_ROLES.MANAGER) {
    removeStorage(SIGNED_OUT_KEY)
  }

  writeSessionToken(token)
}

export const clearToken = () => {
  sessionRevision += 1
  memoryToken = null
  removeStorage(TOKEN_KEY)
}

/** Even an offline sign-out must not silently reuse a persistent cookie. */
export const markExplicitLogout = () => {
  writeStorage(SIGNED_OUT_KEY, "1")
  clearToken()
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key === TOKEN_KEY || event.key === SIGNED_OUT_KEY) {
      sessionRevision += 1
      memoryToken = null
    }
  })
}

const getClaims = (): SessionClaims | null => {
  const token = getToken()

  return token ? decodeClaims(token) : null
}

export const getClientId = (): string => getClaims()?.sub ?? ""

export const isExpired = (skew = EXPIRY_SKEW_SECONDS): boolean => {
  const claims = getClaims()

  if (!claims) {
    return true
  }

  return claims.exp - skew <= Math.floor(Date.now() / 1000)
}

export const getRole = (): SessionRole => {
  if (isExpired()) {
    return SESSION_ROLES.PLAYER
  }

  return getClaims()?.role ?? SESSION_ROLES.PLAYER
}

const requestSession = async (
  token: string | null,
  revision: number,
): Promise<SessionResponse> => {
  let session: SessionResponse | null = null

  try {
    const response = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(token ? { token } : {}),
      credentials: explicitlySignedOut() ? "omit" : "same-origin",
      cache: "no-store",
    })

    if (!response.ok) {
      throw new Error("errors:auth.sessionFailed")
    }

    session = (await response.json()) as SessionResponse
  } catch (error) {
    // Explicit login or logout owns the current session even if an older
    // request subsequently fails. Return that identity to pending callers too.
    if (revision !== sessionRevision) {
      return ensureSession()
    }

    throw error
  }

  if (revision !== sessionRevision) {
    return ensureSession()
  }

  if (explicitlySignedOut() && session.role === SESSION_ROLES.MANAGER) {
    // A response started by another tab before sign-out cannot undo it.
    clearToken()

    return ensureSession()
  }

  writeSessionToken(session.token)

  return session
}

interface PendingSession {
  revision: number
  promise: Promise<SessionResponse>
}

let inFlight: PendingSession | null = null

export const ensureSession = (): Promise<SessionResponse> => {
  const token = getToken()
  const claims = token ? decodeClaims(token) : null

  if (token && claims && !isExpired()) {
    return Promise.resolve({
      token,
      clientId: claims.sub,
      role: claims.role,
      expiresAt: claims.exp,
    })
  }

  if (inFlight?.revision === sessionRevision) {
    return inFlight.promise
  }

  const revision = sessionRevision
  const promise = requestSession(token, revision).finally(() => {
    // A cleared session may have started another request before this settles.
    if (inFlight?.promise === promise) {
      inFlight = null
    }
  })
  inFlight = { revision, promise }

  return promise
}
