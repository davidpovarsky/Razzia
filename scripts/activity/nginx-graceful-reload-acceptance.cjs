/* Isolated exact-image acceptance only. Never run inside a production container. */
const fs = require("node:fs")
const http = require("node:http")
const crypto = require("node:crypto")
const { execFileSync } = require("node:child_process")
const assert = (value, code) => {
  if (!value) {
    throw new Error(code)
  }
}
const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
const until = async (predicate, code, milliseconds = 8000) => {
  const deadline = Date.now() + milliseconds

  const poll = async () => {
    if (!predicate()) {
      assert(Date.now() < deadline, code)
      await sleep(25)
      await poll()
    }
  }

  await poll()
}
const digest = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex")
const nginx = (...args) =>
  execFileSync("nginx", args, { stdio: ["ignore", "pipe", "pipe"] })
const nginxProcesses = () =>
  fs
    .readdirSync("/proc")
    .filter((name) => {
      if (!/^\d+$/u.test(name)) {
        return false
      }

      try {
        return fs.readFileSync(`/proc/${name}/comm`, "utf8").trim() === "nginx"
      } catch {
        return false
      }
    })
    .map(Number)
let origin = undefined,
  idleAgent = undefined,
  activeRequest = undefined,
  wsRequest = undefined,
  wsSocket = undefined,
  upstreamWs = undefined,
  heldResponse = undefined
const checks = []
let activeBody = "",
  activeCompleted = false,
  wsBytes = Buffer.alloc(0)
const deadline = setTimeout(() => {
  console.error(
    JSON.stringify({
      success: false,
      code: "isolated-reload-deadline",
      checks,
    }),
  )
  process.exit(1)
}, 30000)
;(async () => {
  assert(
    process.env.TADAZZ_ISOLATED_NGINX_RELOAD_QA === "1",
    "isolated-execution-gate",
  )
  assert(fs.existsSync("/.dockerenv"), "container-required")
  assert(
    !fs.existsSync("/app/config/tadazz-accounts.sqlite"),
    "production-data-must-not-be-present",
  )
  const config = nginx("-T")
  assert(
    !/\bworker_shutdown_timeout\s+[^;]+;/u.test(config.toString()),
    "forced-worker-shutdown-not-permitted",
  )
  nginx("-t")
  const before = nginxProcesses()
  assert(
    before.includes(1) && before.length >= 2,
    "isolated-nginx-master-must-be-pid1",
  )
  const configSha256 = digest(config)
  origin = http.createServer((request, response) => {
    if (request.url !== "/api/activity-isolated-reload") {
      response.writeHead(404).end()

      return
    }

    heldResponse = response
    response.writeHead(200, { "Content-Type": "text/plain" })
    response.flushHeaders()
    response.write("before-")
  })
  const key = Buffer.from("activity-reload-fixture").toString("base64")
  origin.on("upgrade", (request, socket) => {
    assert(
      request.url === "/ws/activity-isolated-reload",
      "unexpected-upgrade-route",
    )
    const accept = crypto
      .createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64")
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
    upstreamWs = socket
    socket.write(Buffer.from([0x81, 6, ...Buffer.from("before")]))
  })
  await new Promise((resolve, reject) => {
    origin.once("error", reject)
    origin.listen(3001, "127.0.0.1", resolve)
  })
  idleAgent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  let idleSocket = undefined
  await new Promise((resolve, reject) => {
    const request = http.get(
      {
        hostname: "127.0.0.1",
        port: 3000,
        path: "/index.html",
        agent: idleAgent,
      },
      (response) => {
        assert(response.statusCode === 200, "static-fixture-read-failed")
        response.resume()
        response.on("end", resolve)
      },
    )
    request.on("socket", (socket) => {
      idleSocket = socket
    })
    request.once("error", reject)
  })
  activeRequest = http.get(
    {
      hostname: "127.0.0.1",
      port: 3000,
      path: "/api/activity-isolated-reload",
      agent: false,
    },
    (response) => {
      assert(response.statusCode === 200, "active-http-status")
      response.on("data", (chunk) => {
        activeBody += chunk
      })
      response.once("end", () => {
        activeCompleted = true
      })
    },
  )
  activeRequest.on("error", (error) => {
    throw error
  })
  wsRequest = http.get({
    hostname: "127.0.0.1",
    port: 3000,
    path: "/ws/activity-isolated-reload",
    agent: false,
    headers: {
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": key,
    },
  })
  wsRequest.once("upgrade", (response, socket, head) => {
    assert(response.statusCode === 101, "websocket-upgrade-status")
    wsSocket = socket
    wsBytes = Buffer.concat([wsBytes, head])
    socket.on("data", (chunk) => {
      wsBytes = Buffer.concat([wsBytes, chunk])
    })
  })
  wsRequest.on("error", (error) => {
    throw error
  })
  await until(
    () => heldResponse && wsSocket && wsBytes.includes(Buffer.from("before")),
    "active-transports-not-ready",
  )
  assert(
    !idleSocket.destroyed && !activeCompleted && !wsSocket.destroyed,
    "pre-reload-connections-not-open",
  )
  checks.push(
    "Exact isolated nginx serves an idle keepalive, active HTTP response, and upgraded WebSocket",
  )
  const started = Date.now()
  nginx("-s", "reload")
  await until(
    () => nginxProcesses().some((pid) => !before.includes(pid)),
    "new-worker-not-started",
  )
  await until(() => idleSocket.destroyed, "idle-keepalive-not-closed")
  const idleClosedMs = Date.now() - started
  checks.push(
    "Graceful reload starts a new worker and closes the idle keepalive",
  )
  await sleep(750)
  assert(
    !activeCompleted && !wsSocket.destroyed && !upstreamWs.destroyed,
    "active-transport-interrupted",
  )
  assert(
    before
      .filter((pid) => pid !== 1)
      .some((pid) => nginxProcesses().includes(pid)),
    "old-worker-retired-with-active-transports",
  )
  upstreamWs.write(Buffer.from([0x81, 5, ...Buffer.from("after")]))
  await until(
    () => wsBytes.includes(Buffer.from("after")),
    "websocket-not-forwarding-after-reload",
  )
  heldResponse.end("after")
  await until(() => activeCompleted, "http-response-not-completed")
  assert(activeBody === "before-after", "http-response-bytes-differ")
  checks.push(
    "Active HTTP completes intact and existing WebSocket forwards data after reload",
  )
  assert(digest(nginx("-T")) === configSha256, "nginx-config-changed")
  checks.push("Complete nginx configuration bytes remain unchanged")
  wsSocket.destroy()
  upstreamWs.destroy()
  idleAgent.destroy()
  await until(
    () =>
      before
        .filter((pid) => pid !== 1)
        .every((pid) => !nginxProcesses().includes(pid)),
    "old-worker-not-retired-after-clients-closed",
  )
  checks.push(
    "Old workers retire only after the owned active connections finish",
  )
  console.log(
    JSON.stringify({
      success: true,
      mode: "isolated_exact_image_nginx_reload",
      checks,
      idleClosedMs,
      configSha256,
      productionDataMounted: false,
      network: "none",
    }),
  )
})()
  .catch((error) => {
    console.error(
      JSON.stringify({
        success: false,
        code: /^[a-z0-9-]+$/u.test(error.message)
          ? error.message
          : "isolated-reload-failed",
        checks,
      }),
    )
    process.exitCode = 1
  })
  .finally(async () => {
    clearTimeout(deadline)
    idleAgent?.destroy()
    activeRequest?.destroy()
    wsRequest?.destroy()
    wsSocket?.destroy()
    upstreamWs?.destroy()

    if (origin) {
      await new Promise((resolve) => {
        origin.close(resolve)
      })
    }
  })
