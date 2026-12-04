"use strict"
const test = require("node:test")
const assert = require("node:assert/strict")
const { createActivityReporter } = require("./tada-activity.cjs")

test("disabled reporter makes no request; enabled reporting never blocks caller and is capped at eight", async () => {
  let requests = 0
  const pending = []
  const request = () => {
    requests++
    return new Promise((resolve) => pending.push(resolve))
  }
  const config = {
    endpoint: "http://localhost/unused",
    secret: "synthetic",
    request,
  }
  const off = createActivityReporter({ ...config, enabled: false })
  off({ name: "phone.inbound" })
  await Promise.resolve()
  assert.equal(requests, 0)
  const report = createActivityReporter({ ...config, enabled: true })
  for (let i = 0; i < 20; i++)
    assert.equal(report({ name: "phone.inbound" }), undefined)
  await Promise.resolve()
  assert.equal(requests, 8)
  for (const resolve of pending) resolve(new Response(null))
  await new Promise((resolve) => setImmediate(resolve))
  report({ name: "phone.failed" })
  await Promise.resolve()
  assert.equal(requests, 9)
  pending.at(-1)(new Response(null))
})
test("reporter contains synchronous and asynchronous network failures", async () => {
  for (const request of [
    () => {
      throw Error("offline")
    },
    () => Promise.reject(Error("offline")),
  ]) {
    const report = createActivityReporter({
      endpoint: "http://localhost/unused",
      secret: "synthetic",
      enabled: true,
      request,
    })
    assert.doesNotThrow(() =>
      report({ name: "phone.playback", verification: "requested" }),
    )
    await new Promise((resolve) => setImmediate(resolve))
  }
})
