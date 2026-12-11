"use strict"

// Only aggregate the local test process's timing and HTTP outcomes.
const { channel } = require("node:diagnostics_channel")
const { appendFileSync } = require("node:fs")
const { monitorEventLoopDelay, performance } = require("node:perf_hooks")

const role = process.env.TADAZZ_QA_PROBE_ROLE

if (!["adapter", "fixture"].includes(role)) {
  throw new Error("Invalid probe role")
}

const file = `${role}-probe.jsonl`
const delay = monitorEventLoopDelay({ resolution: 20 })
delay.enable()
const inbound = new WeakMap()
const outbound = new WeakMap()
const counters = Object.create(null)
const histograms = Object.create(null)
const boundsMs = [1, 5, 10, 25, 100, 250, 500, 1200, 2500, 5000]
let outstanding = 0
let peakDelay = 0
let lastUtilization = performance.eventLoopUtilization()

function count(key) {
  counters[key] = (counters[key] || 0) + 1
}

function latency(key, started) {
  if (started === undefined) {
    return
  }

  const elapsed = performance.now() - started
  const bucket = boundsMs.find((bound) => elapsed <= bound) ?? "over"
  const histogram = histograms[key] ?? (histograms[key] = Object.create(null))
  histogram[bucket] = (histogram[bucket] || 0) + 1
}

function subscribe(name, listener) {
  channel(name).subscribe(listener)
}

subscribe("http.server.request.start", ({ request }) => {
  if (request.method === "POST") {
    inbound.set(request, performance.now())
  }
})
subscribe("http.server.response.finish", ({ request, response }) => {
  if (!inbound.has(request)) {
    return
  }

  count(`server.status.${response.statusCode}`)
  latency("server.response", inbound.get(request))
  inbound.delete(request)
})
subscribe("undici:request:create", ({ request }) => {
  outbound.set(request, performance.now())
  outstanding += 1
  count("client.requests")
})
subscribe("undici:request:headers", ({ request, response }) => {
  if (!outbound.has(request)) {
    return
  }

  count(`client.status.${response.statusCode}`)
  latency("client.headers", outbound.get(request))
})
subscribe("undici:request:trailers", ({ request }) => {
  if (!outbound.has(request)) {
    return
  }

  latency("client.complete", outbound.get(request))
  outstanding -= 1
  outbound.delete(request)
})
subscribe("undici:request:error", ({ request, error }) => {
  if (!outbound.has(request)) {
    return
  }

  const safeCode = typeof error.code === "string" ? error.code : error.name
  const code =
    typeof safeCode === "string" && /^[A-Za-z0-9_]+$/.test(safeCode)
      ? safeCode
      : "other"
  count(`client.error.${code}`)
  latency("client.error", outbound.get(request))
  outstanding -= 1
  outbound.delete(request)
})

function sample() {
  const utilization = performance.eventLoopUtilization(lastUtilization)
  lastUtilization = performance.eventLoopUtilization()
  peakDelay = Math.max(peakDelay, delay.max / 1e6)
  appendFileSync(
    file,
    `${JSON.stringify({
      unixSeconds: Date.now() / 1000,
      loopP95Ms: Number((delay.percentile(95) / 1e6).toFixed(2)),
      peakEventLoopLagMs: Number(peakDelay.toFixed(2)),
      eventLoopUtilization: Number(utilization.utilization.toFixed(3)),
      outstanding,
      counters,
      latencyBucketsMs: histograms,
    })}\n`,
  )
  delay.reset()
}

setInterval(sample, 5000).unref()
process.on("SIGUSR2", sample)
