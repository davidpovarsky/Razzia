import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { checkoutRequestId } from "./checkout-intent"

const handles: Array<ReturnType<typeof checkoutRequestId>> = []
let values = new Map<string, string>()
let storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
}
// oxlint-disable-next-line eslint/max-params -- Assert each original purchase identity coordinate independently.
const request = (
  account: string,
  plan = "single-20",
  currency = "GBP",
  game?: string,
  quiz = "quiz-a",
) => {
  const handle = checkoutRequestId(account, plan, currency, game, quiz)
  handles.push(handle)

  return handle
}
beforeEach(() => {
  values = new Map()
  storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    removeItem: (key) => {
      values.delete(key)
    },
  }
  vi.stubGlobal("sessionStorage", storage)
})
afterEach(() => {
  for (const handle of handles.splice(0)) {
    handle.clear()
  }
  vi.unstubAllGlobals()
})
const denied = () => {
  throw new Error("Synthetic storage denial")
}

describe("TQL checkout request identity under restricted storage", () => {
  it("resumes an existing persisted request and clears both lifecycles", () => {
    const owner = crypto.randomUUID()
    const existing = crypto.randomUUID()
    values.set(`tadazz-checkout:${owner}:single-20:GBP::quiz:quiz-a`, existing)
    const first = request(owner)
    expect(first.id).toBe(existing)
    expect(request(owner).id).toBe(existing)
    first.clear()
    expect(request(owner).id).not.toBe(existing)
  })

  it.each(["read-and-write", "read", "write"] as const)(
    "retains one request across sequential retries when %s storage access fails",
    (failure) => {
      const owner = crypto.randomUUID()

      if (failure !== "write") {
        storage.getItem = denied
      }

      if (failure !== "read") {
        storage.setItem = denied
      }

      const first = request(owner)
      expect(request(owner).id).toBe(first.id)
      first.clear()
      const next = request(owner)
      expect(next.id).not.toBe(first.id)
      expect(request(owner).id).toBe(next.id)
      // A late completion callback for the prior request cannot erase its replacement.
      first.clear()
      expect(request(owner).id).toBe(next.id)
    },
  )

  it("isolates owner, plan, currency, live-room and saved-quiz coordinates in fallback memory", () => {
    storage.getItem = denied
    storage.setItem = denied
    const owner = crypto.randomUUID()
    const coordinates: Array<
      [string, string, string, string | undefined, string]
    > = [
      [owner, "single-20", "GBP", undefined, "quiz-a"],
      [crypto.randomUUID(), "single-20", "GBP", undefined, "quiz-a"],
      [owner, "single-50", "GBP", undefined, "quiz-a"],
      [owner, "single-20", "USD", undefined, "quiz-a"],
      [owner, "single-20", "GBP", "room-a", "quiz-a"],
      [owner, "single-20", "GBP", undefined, "quiz-b"],
    ]
    const first = coordinates.map((args) => request(...args).id)
    expect(new Set(first).size).toBe(coordinates.length)
    expect(coordinates.map((args) => request(...args).id)).toEqual(first)
  })

  it("fails closed at 256 fallback identities without evicting a pending purchase", () => {
    storage.getItem = denied
    storage.setItem = denied
    const owner = crypto.randomUUID()
    const pending = Array.from({ length: 256 }, (_, i) =>
      request(owner, "single-20", "GBP", undefined, `quiz-${i}`),
    )
    expect(() =>
      request(owner, "single-20", "GBP", undefined, "overflow"),
    ).toThrow("unavailable")
    expect(request(owner, "single-20", "GBP", undefined, "quiz-0").id).toBe(
      pending[0].id,
    )
    pending[0].clear()
    const recovered = request(owner, "single-20", "GBP", undefined, "overflow")
    expect(request(owner, "single-20", "GBP", undefined, "overflow").id).toBe(
      recovered.id,
    )
  })

  it("keeps normal persisted requests usable beyond the fallback capacity", () => {
    const owner = crypto.randomUUID()
    const ids = Array.from(
      { length: 270 },
      (_, i) => request(owner, "single-20", "GBP", undefined, `stored-${i}`).id,
    )
    expect(ids).toHaveLength(270)
    expect(
      Array.from(
        { length: 270 },
        (_, i) =>
          request(owner, "single-20", "GBP", undefined, `stored-${i}`).id,
      ),
    ).toEqual(ids)
    storage.getItem = denied
    // An uncached persisted identity must not become a fresh purchase if reads later fail.
    expect(() =>
      request(owner, "single-20", "GBP", undefined, "stored-269"),
    ).toThrow("unavailable")
    expect(request(owner, "single-20", "GBP", undefined, "stored-0").id).toBe(
      ids[0],
    )
  })
})
