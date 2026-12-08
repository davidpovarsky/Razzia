import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActivityFilters } from "@razzia/common/types/activity"

let dir = ""
let runtime: typeof import("./activity-runtime") | undefined = undefined
function currentRuntime() {
  if (!runtime) {
    throw new Error("The isolated runtime fixture has not started")
  }

  return runtime
}
const filters = (): ActivityFilters => ({
  from: new Date(Date.now() - 3_600_000).toISOString(),
  to: new Date(Date.now() + 1000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 50,
})
beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  dir = mkdtempSync(join(tmpdir(), "tql-runtime-health-"))
  vi.stubEnv("CONFIG_PATH", dir)
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  runtime = await import("./activity-runtime")
})
afterEach(() => {
  vi.restoreAllMocks()
  runtime?.stopActivity()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})
describe("TQL-15 independent failure and recovery signals", () => {
  it("reports retention failure even when no producer event was lost, and clears only after successful retention", () => {
    expect(currentRuntime().startActivity()).toBe(true)
    const store = currentRuntime().getActivityStore()!
    const maintain = vi.spyOn(store, "maintain").mockImplementationOnce(() => {
      throw new Error("isolated retention fault")
    })
    vi.advanceTimersByTime(3_600_000)
    const failed = currentRuntime().activityHealth(filters(), {})
    expect(failed.status).toBe("degraded")
    expect(failed.droppedEvents).toBe(0)
    expect(failed.alerts).toContainEqual(
      expect.objectContaining({
        code: "runtime_maintenance_failed",
        severity: "warning",
      }),
    )
    vi.advanceTimersByTime(1000)
    expect(
      currentRuntime().activityHealth(filters(), {}).alerts,
    ).toContainEqual(
      expect.objectContaining({ code: "runtime_maintenance_failed" }),
    )
    vi.advanceTimersByTime(3_599_000)
    expect(maintain).toHaveBeenCalledTimes(2)
    expect(currentRuntime().activityHealth(filters(), {}).status).toBe(
      "healthy",
    )
  })
  it("reports a background drain exception without counting durable queued events as lost", () => {
    expect(currentRuntime().startActivity()).toBe(true)
    expect(
      currentRuntime().recordActivity({ name: "auth.login" }).accepted,
    ).toBe(true)
    const store = currentRuntime().getActivityStore()!
    vi.spyOn(store, "drain").mockImplementationOnce(() => {
      throw new Error("isolated drain fault")
    })
    vi.advanceTimersByTime(1000)
    const failed = currentRuntime().activityHealth(filters(), {})
    expect(failed.status).toBe("degraded")
    expect(failed.queueDepth).toBe(1)
    expect(failed.droppedEvents).toBe(0)
    expect(failed.alerts).toContainEqual(
      expect.objectContaining({
        code: "runtime_drain_failed",
        severity: "critical",
      }),
    )
    vi.advanceTimersByTime(1000)
    expect(currentRuntime().activityHealth(filters(), {}).status).toBe(
      "healthy",
    )
    expect(store.events(filters()).items).toHaveLength(1)
  })
  it("keeps an initial retention failure visible even if storage opens successfully", async () => {
    const { ActivityStore } = await import("./activity-store")
    const maintain = vi
      .spyOn(ActivityStore.prototype, "maintain")
      .mockImplementationOnce(() => {
        throw new Error("isolated initial retention fault")
      })
    expect(currentRuntime().startActivity()).toBe(false)
    expect(currentRuntime().activityHealth(filters(), {}).status).toBe(
      "degraded",
    )
    expect(
      currentRuntime().activityHealth(filters(), {}).alerts,
    ).toContainEqual(
      expect.objectContaining({ code: "runtime_maintenance_failed" }),
    )
    vi.advanceTimersByTime(3_600_000)
    expect(maintain).toHaveBeenCalledTimes(2)
    expect(currentRuntime().activityHealth(filters(), {}).status).toBe(
      "healthy",
    )
  })
})
