import type {
  ActivityMetadata,
  BrowserActivityInput,
  BrowserActivityName,
} from "@razzia/common/types/activity"
import { getToken } from "@razzia/web/lib/session"
import {
  isManagedClientMode,
  managedClientHeaders,
} from "@razzia/web/lib/managed-client-session"

export type ActivityConsent = "granted" | "denied" | null

export type ActivityPageKey =
  | "landing"
  | "pricing"
  | "game_details"
  | "design_preview"
  | "signup"
  | "signup_verify"
  | "login"
  | "studio"
  | "editor"
  | "gallery"
  | "client_access"
  | "client_games"
  | "game"
  | "checkout"
  | "account"
  | "unknown"

export const ACTIVITY_PREFERENCE_KEY = "tadazz.activity.preference.v1"

const MAX_QUEUE_EVENTS = 100
const MAX_BATCH_EVENTS = 25
const MAX_KEEPALIVE_BYTES = 64 * 1024

export interface CollectorConfig {
  enabled: boolean
  consentRequired: true
  allowedCampaigns: string[]
}

interface Snapshot {
  consent: ActivityConsent
  configured: boolean
  enabled: boolean
  failed: boolean
}
interface Dependencies {
  fetch: typeof fetch
  storage: Pick<Storage, "getItem" | "setItem">
  token: () => string | null
  managed?: () => boolean
  uuid: () => string
  now: () => number
}

/** A coarse route label only. Never return a path, code, game ID or search string. */
export function activityPageKey(
  pathname: string,
  search = "",
): ActivityPageKey {
  if (pathname === "/" || /^\/site\/?$/u.test(pathname)) {
    switch (new URLSearchParams(search).get("view")) {
      case "pricing":
        return "pricing"

      case "product":
        return "game_details"

      case "preview":

      case "demo":
        return "design_preview"

      case "store":
        return "gallery"

      default:
        return "landing"
    }
  }

  if (/^\/(?:site\/)?signup\/?$/u.test(pathname)) {
    return "signup"
  }

  if (/^\/verify\/?$/u.test(pathname)) {
    return "signup_verify"
  }

  if (/^\/(?:site\/)?login\/?$/u.test(pathname)) {
    return "login"
  }

  if (pathname === "/manager/checkout") {
    return "checkout"
  }

  if (pathname.startsWith("/studio/package-preview/")) {
    return "design_preview"
  }

  if (/^\/client(?:\/access)?\/?$/u.test(pathname)) {
    return "client_access"
  }

  if (pathname.startsWith("/client")) {
    return "client_games"
  }

  if (pathname.startsWith("/manager/quizz")) {
    return "editor"
  }

  if (pathname.startsWith("/studio/account")) {
    return "account"
  }

  if (pathname.startsWith("/studio/explore")) {
    return "gallery"
  }

  if (pathname.startsWith("/studio/create")) {
    return "editor"
  }

  if (pathname.startsWith("/studio")) {
    return "studio"
  }

  if (/^\/(?:manager|party|display|game)(?:\/|$)/u.test(pathname)) {
    return "game"
  }

  return "unknown"
}

/** Used only in memory to distinguish catalogue navigation. Never send this key. */
export function activityPageIdentity(pathname: string, search = ""): string {
  const pageKey = activityPageKey(pathname, search)
  const params = new URLSearchParams(search)
  const game =
    pageKey === "game_details" || pageKey === "design_preview"
      ? params.get("game")
      : null
  const catalogueSlug = game && /^[a-z0-9-]{1,64}$/u.test(game) ? game : ""

  return `${pathname}:${pageKey}:${catalogueSlug}`
}

export function activityPageMetadata(
  pageKey: ActivityPageKey,
  {
    referrer,
    search,
    allowedCampaigns,
  }: {
    referrer: string
    search: string
    allowedCampaigns: readonly string[]
  },
): ActivityMetadata {
  const metadata: ActivityMetadata = { pageKey }

  try {
    const url = new URL(referrer)

    if (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.origin.length <= 200
    ) {
      metadata.referrerOrigin = url.origin
    }
  } catch {
    /* No referrer is expected for direct navigation. */
  }

  const query = new URLSearchParams(search)
  for (const [input, output] of [
    ["utm_source", "utmSource"],
    ["utm_medium", "utmMedium"],
    ["utm_campaign", "utmCampaign"],
  ] as const) {
    const value = query.get(input)

    if (
      value &&
      allowedCampaigns.includes(value) &&
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(value)
    ) {
      metadata[output] = value
    }
  }

  return metadata
}

/** Optional observations are bounded in memory and discarded on revocation. */
export function createBrowserActivity(deps: Dependencies) {
  let consent: ActivityConsent = null

  try {
    const stored = deps.storage.getItem(ACTIVITY_PREFERENCE_KEY)

    if (stored === "granted" || stored === "denied") {
      consent = stored
    }
  } catch {
    /* Storage may be disabled. */
  }

  let snapshot: Snapshot = {
    consent,
    configured: false,
    enabled: false,
    failed: false,
  }
  let config: CollectorConfig = {
    enabled: false,
    consentRequired: true,
    allowedCampaigns: [],
  }
  let initialization: Promise<void> | undefined = undefined
  let queue: Array<{ event: BrowserActivityInput; attempts: number }> = []
  let timer: ReturnType<typeof setTimeout> | undefined = undefined
  const pending = new Map<
    Promise<void>,
    { controller: AbortController; bodyBytes: number }
  >()
  let generation = 0
  let queueCredential: string | null | undefined = undefined
  let queueManaged = false
  const listeners = new Set<() => void>()
  const publish = (changes: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...changes }
    for (const listener of listeners) {
      listener()
    }
  }
  const permitted = () => snapshot.consent === "granted" && snapshot.enabled
  const schedule = () => {
    if (!permitted() || timer || !queue.length) {
      return
    }

    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, 1000)
  }
  const flush = (beforeNavigation = false): Promise<void> => {
    if (!beforeNavigation && pending.size) {
      return Promise.all(pending.keys()).then(() => undefined)
    }

    if (!permitted() || !queue.length) {
      return Promise.resolve()
    }

    const managed = deps.managed?.() ?? false
    const token = managed ? null : deps.token()

    if (token !== queueCredential || managed !== queueManaged) {
      discard()

      return Promise.resolve()
    }

    const batch = queue.slice(0, MAX_BATCH_EVENTS),
      version = generation
    const body = JSON.stringify({
      schemaVersion: 1,
      consent: "granted",
      events: batch.map((item) => item.event),
    })
    const bodyBytes = new TextEncoder().encode(body).byteLength
    const inFlightBytes = [...pending.values()].reduce(
      (total, { bodyBytes: requestBytes }) => total + requestBytes,
      0,
    )

    if (beforeNavigation && inFlightBytes + bodyBytes > MAX_KEEPALIVE_BYTES) {
      return Promise.resolve()
    }

    queue.splice(0, batch.length)
    const controller = new AbortController()
    const headers = managed
      ? managedClientHeaders({ "Content-Type": "application/json" })
      : new Headers({ "Content-Type": "application/json" })

    if (token) {
      headers.set("Authorization", `Bearer ${token}`)
    }

    const request: Promise<void> = deps
      .fetch("/api/activity/collect", {
        method: "POST",
        headers,
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        keepalive: true,
        body,
      })
      .then((response) => {
        if (response.status >= 500 || response.status === 429) {
          throw new Error("retry")
        }
        // Invalid or disabled observations must not loop or affect the real action.

        if (response.status === 403) {
          publish({ enabled: false })
        }
      })
      .catch(() => {
        if (version !== generation || !permitted()) {
          return
        }

        queue = [
          ...batch
            .filter((item) => item.attempts < 2)
            .map((item) => ({ ...item, attempts: item.attempts + 1 })),
          ...queue,
        ].slice(0, MAX_QUEUE_EVENTS)
      })
      .finally(() => {
        pending.delete(request)
        schedule()
      })
    pending.set(request, { controller, bodyBytes })

    return request
  }
  // Start only already queued keepalive batches; never delay a real navigation.
  // The browser may still reject delivery. No consent or identity guard changes.
  const flushBeforeNavigation = (): Promise<void> => {
    const requests: Array<Promise<void>> = []
    let remaining = Math.min(queue.length, MAX_QUEUE_EVENTS)

    while (remaining > 0 && permitted()) {
      const queued = queue.length
      requests.push(flush(true))
      const dispatched = queued - queue.length

      if (dispatched === 0) {
        break
      }

      remaining -= dispatched
    }

    return Promise.all(requests).then(() => undefined)
  }
  const discard = () => {
    generation += 1
    queue = []
    queueCredential = undefined

    if (timer) {
      clearTimeout(timer)
    }

    timer = undefined
    for (const { controller } of pending.values()) {
      controller.abort()
    }
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    initialize() {
      initialization ??= Promise.resolve()
        .then(() =>
          deps.fetch("/api/activity/collect", {
            credentials: "same-origin",
            cache: "no-store",
          }),
        )
        .then(async (response) => {
          if (!response.ok) {
            throw new Error("configuration-unavailable")
          }

          const result = (await response.json()) as Partial<
            Record<keyof CollectorConfig, unknown>
          >
          config = {
            enabled: result.enabled === true && result.consentRequired === true,
            consentRequired: true,
            allowedCampaigns: Array.isArray(result.allowedCampaigns)
              ? result.allowedCampaigns
                  .filter(
                    (value: unknown): value is string =>
                      typeof value === "string" &&
                      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(value),
                  )
                  .slice(0, 128)
              : [],
          }
          publish({ configured: true, enabled: config.enabled })
        })
        .catch(() => publish({ configured: true, enabled: false }))

      return initialization
    },
    campaigns: () => config.allowedCampaigns,
    async choose(value: Exclude<ActivityConsent, null>, persist = true) {
      if (persist) {
        try {
          deps.storage.setItem(ACTIVITY_PREFERENCE_KEY, value)
        } catch {
          /* Keep the current choice in memory. */
        }
      }

      publish({ consent: value, failed: false })

      if (value === "granted") {
        schedule()

        return
      }

      const inFlight = [...pending.keys()]
      discard()
      await Promise.all(inFlight)

      try {
        const response = await deps.fetch("/api/activity/collect", {
          method: "DELETE",
          credentials: "same-origin",
          cache: "no-store",
          keepalive: true,
        })

        if (!response.ok) {
          throw new Error("revoke-unavailable")
        }
      } catch {
        publish({ failed: true })
      }
    },
    observe(name: BrowserActivityName, metadata: ActivityMetadata = {}) {
      if (!permitted()) {
        return false
      }

      const managed = deps.managed?.() ?? false
      const credential = managed ? null : deps.token()

      if (
        queueCredential !== undefined &&
        (credential !== queueCredential || managed !== queueManaged)
      ) {
        discard()
      }

      queueCredential = credential
      queueManaged = managed

      if (queue.length >= MAX_QUEUE_EVENTS) {
        return false
      }
      // UUIDs and timestamps are created only after explicit consent.

      queue.push({
        event: {
          eventId: deps.uuid(),
          name,
          occurredAt: new Date(deps.now()).toISOString(),
          metadata,
        },
        attempts: 0,
      })
      schedule()

      return true
    },
    flush: () => flush(),
    flushBeforeNavigation,
    discard,
  }
}

let browser: ReturnType<typeof createBrowserActivity> | undefined = undefined

export function browserActivity() {
  browser ??= createBrowserActivity({
    fetch: (...args) => fetch(...args),
    storage: {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
    },
    token: getToken,
    managed: isManagedClientMode,
    uuid: () => crypto.randomUUID(),
    now: Date.now,
  })

  return browser
}

export function observeActivity(
  name: BrowserActivityName,
  metadata: ActivityMetadata = {},
) {
  try {
    return browserActivity().observe(name, metadata)
  } catch {
    return false
  }
}

/** Capture the explicit action, not a successful game creation. */
export function noteCreateGameRequested() {
  if (
    observeActivity("editor.create.requested", {
      pageKey: activityPageKey(
        window.location.pathname,
        window.location.search,
      ),
    })
  ) {
    void browserActivity().flushBeforeNavigation()
  }
}

/** Only the fact of a successful native save/launch; no document payload. */
export function noteEditorProgress() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("tadazz:editor-progress"))
  }
}
