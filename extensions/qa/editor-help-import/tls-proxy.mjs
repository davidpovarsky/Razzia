#!/usr/bin/env node
/** Loopback-only TLS bridge for the existing isolated Studio review server. */
import assert from "node:assert/strict"
import { readFileSync, statSync } from "node:fs"
import http from "node:http"
import https from "node:https"

const flags = new Map()
for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index],
    value = process.argv[index + 1]
  assert(
    key?.startsWith("--") && value && !flags.has(key),
    "Use unique --flag value pairs",
  )
  flags.set(key, value)
}
for (const key of [
  "--listen-port",
  "--upstream-port",
  "--certificate",
  "--private-key",
]) {
  assert(flags.has(key), `${key} is required`)
}
const port = Number(flags.get("--listen-port"))
const upstreamPort = Number(flags.get("--upstream-port"))
for (const candidate of [port, upstreamPort]) {
  assert(Number.isInteger(candidate) && candidate >= 1024 && candidate <= 65535)
}
assert.notEqual(port, upstreamPort)
const keyPath = flags.get("--private-key")
assert.equal(
  statSync(keyPath).mode & 0o077,
  0,
  "Review private key must not be accessible to other users",
)

function probe() {
  return new Promise((resolve, reject) => {
    const request = http.get(
      {
        host: "127.0.0.1",
        port: upstreamPort,
        path: "/api/review-environment",
        headers: { host: `127.0.0.1:${port}`, "x-forwarded-proto": "https" },
      },
      (response) => {
        const chunks = []
        response.on("data", (chunk) => chunks.push(chunk))
        response.on("end", () => {
          try {
            assert.equal(response.statusCode, 200)
            assert.equal(response.headers["x-tadazz-environment"], "review")
            const metadata = JSON.parse(Buffer.concat(chunks))
            assert(
              metadata.review === true || metadata.environment === "review",
              "Upstream lacks the isolated review marker",
            )
            resolve()
          } catch (error) {
            reject(error)
          }
        })
      },
    )
    request.setTimeout(5000, () =>
      request.destroy(Error("Isolated upstream probe timed out")),
    )
    request.on("error", reject)
  })
}
await probe()
const options = (request) => ({
  hostname: "127.0.0.1",
  port: upstreamPort,
  method: request.method,
  path: request.url,
  headers: {
    ...request.headers,
    host: `127.0.0.1:${port}`,
    "x-forwarded-proto": "https",
    "x-forwarded-host": `127.0.0.1:${port}`,
  },
})
const server = https.createServer(
  {
    key: readFileSync(keyPath),
    cert: readFileSync(flags.get("--certificate")),
    minVersion: "TLSv1.2",
  },
  (request, response) => {
    const upstream = http.request(options(request), (reply) => {
      response.writeHead(reply.statusCode || 502, reply.headers)
      reply.pipe(response)
    })
    upstream.on("error", () => {
      if (response.headersSent) {
        response.destroy()
      } else {
        response.writeHead(502)
        response.end("Isolated review upstream unavailable")
      }
    })
    request.once("aborted", () => upstream.destroy())
    response.once("close", () => {
      if (!response.writableFinished) {
        upstream.destroy()
      }
    })
    request.pipe(upstream)
  },
)
server.on("upgrade", (request, socket, head) => {
  const upstream = http.request(options(request))
  upstream.once("upgrade", (reply, peer, upstreamHead) => {
    const lines = ["HTTP/1.1 101 Switching Protocols"]
    for (let index = 0; index < reply.rawHeaders.length; index += 2) {
      lines.push(`${reply.rawHeaders[index]}: ${reply.rawHeaders[index + 1]}`)
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`)

    if (head.length) {
      peer.write(head)
    }

    if (upstreamHead.length) {
      socket.write(upstreamHead)
    }

    peer.on("error", () => socket.destroy())
    socket.on("error", () => peer.destroy())
    peer.pipe(socket)
    socket.pipe(peer)
  })
  upstream.once("response", () => socket.destroy())
  upstream.once("error", () => socket.destroy())
  upstream.end()
})
const connections = new Set()
server.on("connection", (socket) => {
  connections.add(socket)
  socket.once("close", () => connections.delete(socket))
})
server.once("error", (error) => {
  console.error(error.message)
  process.exitCode = 1
})
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close(() => process.exit(0))
    for (const socket of connections) {
      socket.destroy()
    }
  })
}
server.listen(port, "127.0.0.1", () =>
  console.log(
    JSON.stringify({
      ready: true,
      origin: `https://127.0.0.1:${port}`,
      upstream: `127.0.0.1:${upstreamPort}`,
      environment: "review",
    }),
  ),
)
