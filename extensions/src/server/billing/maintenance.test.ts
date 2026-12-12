import { afterEach, describe, expect, it, vi } from "vitest"
import { startBillingMaintenance } from "./maintenance"
import type { BillingService } from "./service"

function fixture() {
  const nextTenant = vi.fn(() => ({ tenant_id: "fixture-tenant" }))
  const inbox = vi.fn()
  const creem = vi.fn()
  const stripe = vi.fn(() => Promise.resolve(undefined))
  const reconcile = vi.fn(() => Promise.resolve(undefined))

  return {
    nextTenant,
    inbox,
    creem,
    stripe,
    reconcile,
    service: {
      config: { apiKey: "fixture-provider" },
      database: { sql: { prepare: () => ({ get: nextTenant }) } },
      inbox: { drain: inbox },
      creem: { drain: creem },
      stripe: { drain: stripe },
      reconcile,
    } as unknown as BillingService,
  }
}

describe("billing maintenance during a release admission hold", () => {
  afterEach(() => vi.useRealTimers())

  it("performs no source writes or provider reconciliation while held, then resumes", async () => {
    vi.useFakeTimers()
    const f = fixture()
    let held = true
    const stop = startBillingMaintenance(f.service, () => !held)

    try {
      await vi.advanceTimersByTimeAsync(60_000)
      for (const operation of [
        f.inbox,
        f.creem,
        f.stripe,
        f.nextTenant,
        f.reconcile,
      ]) {
        expect(operation).not.toHaveBeenCalled()
      }
      held = false
      await vi.advanceTimersByTimeAsync(60_000)
      expect(f.inbox).toHaveBeenCalledTimes(6)
      expect(f.creem).toHaveBeenCalledTimes(6)
      expect(f.stripe).toHaveBeenCalledTimes(6)
      expect(f.reconcile).toHaveBeenCalledWith("fixture-tenant")
      held = true
      await vi.advanceTimersByTimeAsync(60_000)
      expect(f.inbox).toHaveBeenCalledTimes(6)
      expect(f.nextTenant).toHaveBeenCalledTimes(1)
      expect(f.reconcile).toHaveBeenCalledTimes(1)
    } finally {
      stop()
    }
  })

  it("preserves normal maintenance by default and cancels it on shutdown", async () => {
    vi.useFakeTimers()
    const f = fixture()
    const stop = startBillingMaintenance(f.service)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.inbox).toHaveBeenCalledTimes(6)
    expect(f.reconcile).toHaveBeenCalledTimes(1)
    stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.inbox).toHaveBeenCalledTimes(6)
    expect(f.reconcile).toHaveBeenCalledTimes(1)
  })
})
