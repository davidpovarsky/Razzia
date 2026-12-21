// LOCAL QA ONLY. Real account/API/socket implementation, isolated files, no
// production data or outbound mail. This file is never imported by the product.
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { createAdaptorServer } from "@hono/node-server"
import { app, createSocketServer } from "../../packages/socket/src/app"
import { initConfig } from "../../packages/socket/src/services/config"
import { checkAccountConfiguration } from "../../packages/socket/src/services/account-db"
import Registry from "../../packages/socket/src/services/registry"
import { stopAccountActivityReconciliation } from "../../packages/socket/src/services/activity-reconcile"
import { stopActivity } from "../../packages/socket/src/services/activity-runtime"
import { createFixtureShutdownObservation } from "../../scripts/qa/socket_shutdown_observation.mjs"
import Game from "../../packages/socket/src/services/game"
import { ActivityStore } from "../../packages/socket/src/services/activity-store"
import { ExtensionGameSession } from "../src/server/game/session"
import { GameRoster } from "../src/server/game/roster"
import { installFixtureDisconnectAttribution } from "../../scripts/qa/socket_disconnect_attribution.mjs"
import { announceLoadFixtureReady } from "../../scripts/qa/socket_load_startup.mjs"

const root = process.env.CONFIG_PATH

const allowed = [
  resolve(import.meta.dirname, "../.site-test-config"),
  resolve(import.meta.dirname, "../../packages/e2e/.config"),
]

if (!root || !allowed.includes(resolve(root))) {
  throw new Error("QA requires its isolated config directory")
}

mkdirSync(root, { recursive: true })
const messages: Record<string, { subject: string; code: string }> = {}
globalThis.fetch = (input, init) => {
  if (
    typeof input !== "string" ||
    input !== "https://api.resend.com/emails" ||
    typeof init?.body !== "string"
  ) {
    throw new Error("QA outbound network blocked")
  }

  const message = JSON.parse(init.body) as {
    to: string[]
    text: string
    subject: string
  }
  const code = /\b\d{6}\b/u.exec(message.text)?.[0]

  if (!code) {
    throw new Error("Expected test email code")
  }

  messages[message.to[0]] = { code, subject: message.subject }
  writeFileSync(join(root, "test-mail.json"), JSON.stringify(messages))

  return Promise.resolve(
    new Response(JSON.stringify({ id: "local-test-mail" }), {
      status: 200,
    }),
  )
}
initConfig()
checkAccountConfiguration()
const server = createAdaptorServer({ fetch: app.fetch })
const io = createSocketServer(server)
server.listen(Number(process.env.SOCKET_PORT), "127.0.0.1", () => {
  announceLoadFixtureReady(server)
  console.log("Isolated site QA server ready")
})
const shutdownObservation = createFixtureShutdownObservation()

if (process.env.TQL_DISCONNECT_ATTRIBUTION === "1") {
  installFixtureDisconnectAttribution({
    Registry,
    Game,
    ExtensionGameSession,
    GameRoster,
    ActivityStore,
    DatabaseSync,
    adapter: io.sockets.adapter,
  })
}

const stop = () => {
  shutdownObservation.mark("handler-enter")
  // Match the original process lifecycle before transport disconnect handlers.
  Registry.getInstance().cleanup()
  shutdownObservation.mark("registry-returned")
  stopAccountActivityReconciliation()
  shutdownObservation.mark("reconciliation-returned")
  stopActivity()
  shutdownObservation.mark("activity-returned")
  io.close()
  shutdownObservation.mark("io-close-returned")
  server.close()
  shutdownObservation.mark("server-close-returned")
  shutdownObservation.mark("before-exit")
  process.exit(0)
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
shutdownObservation.mark("signals-armed")
