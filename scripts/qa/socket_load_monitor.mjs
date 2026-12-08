// Isolated probe preload only. It observes this child; it never alters the engine.
import { appendFileSync, readFileSync } from "node:fs"
import { monitorEventLoopDelay } from "node:perf_hooks"
import { loadavg } from "node:os"

if (
  process.env.TQL_LOAD_ISOLATED !== "1" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error("Socket load monitor requires an isolated process")
}

const output = process.env.TQL_LOAD_MONITOR_OUTPUT

if (!output) {
  throw new Error("Monitor output required")
}

const delay = monitorEventLoopDelay({ resolution: 10 })
delay.enable()
let previous = process.resourceUsage(),
  previousAt = performance.now()
const timer = setInterval(() => {
  const at = performance.now(),
    usage = process.resourceUsage()
  const memory = process.memoryUsage()
  let phase = "startup"

  try {
    phase = readFileSync(process.env.TQL_LOAD_PHASE_FILE, "utf8").trim()
  } catch {
    // Preserve the explicit startup label until the parent phase file exists.
  }

  const row = {
    at: new Date().toISOString(),
    phase,
    pid: process.pid,
    elapsedMs: at - previousAt,
    cpuMs:
      (usage.userCPUTime +
        usage.systemCPUTime -
        previous.userCPUTime -
        previous.systemCPUTime) /
      1000,
    memory,
    maxRssKiB: usage.maxRSS,
    loadavg: loadavg(),
    eventLoopDelayMs: {
      p50: delay.percentile(50) / 1e6,
      p95: delay.percentile(95) / 1e6,
      p99: delay.percentile(99) / 1e6,
      max: delay.max / 1e6,
    },
  }

  if (memory.rss > 1_073_741_824) {
    row.resourceHold = "Owned server exceeded 1 GiB RSS"
  }

  appendFileSync(output, `${JSON.stringify(row)}\n`)
  previous = usage
  previousAt = at
  delay.reset()

  if (row.resourceHold) {
    process.kill(process.pid, "SIGTERM")
  }
}, 1000)
timer.unref()
