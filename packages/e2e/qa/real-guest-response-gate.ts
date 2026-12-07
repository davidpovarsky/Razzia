import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { writeFile } from "node:fs/promises"
import {
  expect,
  type APIResponse,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test"

interface GuestResponse {
  route: Route
  response: APIResponse
  bytes: Buffer
  token: string
  receivedAtMs: number
}

export interface GuestGateObservation {
  kind: "original Hono response with controlled delivery"
  guestRequests: number
  bodySha256?: string
  bodyBytes?: number
  receivedAtMs?: number
  releasedAtMs?: number
  heldForMs?: number
  responseStatus?: number
  responseRole?: string
  fulfilled: boolean
  routeFailed: boolean
  cleanupComplete: boolean
}

export function storedRole(page: Page) {
  return page.evaluate(() => {
    const token = localStorage.getItem("token")

    if (!token) {
      return null
    }

    try {
      const [, payload] = token.split(".")
      const claims: unknown = JSON.parse(
        atob(payload.replace(/-/gu, "+").replace(/_/gu, "/")),
      )

      if (!claims || typeof claims !== "object" || !("role" in claims)) {
        return null
      }

      return typeof claims.role === "string" ? claims.role : null
    } catch {
      return null
    }
  })
}

export function tokenEquals(page: Page, token: string) {
  // The boolean assertion never includes credential values in error messages.
  return page.evaluate(
    (expected) => localStorage.getItem("token") === expected,
    token,
  )
}

export async function createRealGuestGate(page: Page, info: TestInfo) {
  const release = Promise.withResolvers<undefined>()
  const completed = Promise.withResolvers<undefined>()
  let guest: GuestResponse | undefined = undefined
  const observation: GuestGateObservation = {
    kind: "original Hono response with controlled delivery",
    guestRequests: 0,
    fulfilled: false,
    routeFailed: false,
    cleanupComplete: false,
  }
  const pattern = "http://localhost:3000/api/auth/session"
  const handler = async (route: Route) => {
    const request = route.request()
    const requestBody: unknown = request.postDataJSON()
    const anonymous =
      request.method() === "POST" &&
      requestBody !== null &&
      typeof requestBody === "object" &&
      !("token" in requestBody)

    if (!anonymous) {
      await route.continue()

      return
    }

    observation.guestRequests += 1

    if (observation.guestRequests !== 1) {
      observation.routeFailed = true
      await route.abort("failed")

      return
    }

    try {
      const response = await route.fetch()
      assert.equal(response.status(), 200)
      const bytes = await response.body()
      const value: unknown = JSON.parse(bytes.toString("utf8"))
      assert(value && typeof value === "object")
      assert("role" in value && value.role === "player")
      assert("token" in value && typeof value.token === "string")
      // Retain the exact decoded HTTP entity privately; no token enters metadata.
      await writeFile(info.outputPath("guest-body.private.json"), bytes, {
        flag: "wx",
        mode: 0o600,
      })
      guest = {
        route,
        response,
        bytes,
        token: value.token,
        receivedAtMs: performance.now(),
      }
      observation.receivedAtMs = guest.receivedAtMs
      observation.responseStatus = response.status()
      observation.responseRole = "player"
      observation.bodySha256 = createHash("sha256").update(bytes).digest("hex")
      observation.bodyBytes = bytes.length
      await release.promise
      observation.releasedAtMs = performance.now()
      observation.heldForMs = observation.releasedAtMs - guest.receivedAtMs
      await route.fulfill({ response, body: bytes })
      observation.fulfilled = true
    } catch {
      observation.routeFailed = true
    } finally {
      completed.resolve(undefined)
    }
  }
  await page.route(pattern, handler)

  return {
    observation,
    async waitForGuest() {
      await expect.poll(() => Boolean(guest)).toBe(true)
    },
    async deliver() {
      assert(guest, "Original anonymous response must be captured first")
      release.resolve(undefined)
      await completed.promise
      assert(observation.fulfilled && !observation.routeFailed)
    },
    isOriginalGuestStored() {
      assert(guest, "Original anonymous response must be captured first")

      return tokenEquals(page, guest.token)
    },
    async dispose() {
      release.resolve(undefined)
      await page.unroute(pattern, handler)

      if (observation.guestRequests === 0) {
        observation.cleanupComplete = true

        return
      }

      const cleanupDeadline = Promise.withResolvers<boolean>()
      const cleanupTimer = setTimeout(
        () => cleanupDeadline.resolve(false),
        20_000,
      )

      try {
        observation.cleanupComplete = await Promise.race([
          completed.promise.then(() => true),
          cleanupDeadline.promise,
        ])
      } finally {
        clearTimeout(cleanupTimer)
      }
    },
  }
}
