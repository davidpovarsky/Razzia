import { createAdaptorServer } from "@hono/node-server"
import { resolve } from "node:path"
import {
  recoverCreationReservations,
  recoverStartupOwnerJournals,
} from "@razzia/extensions/server"
import { resolveConfigRoot } from "@razzia/socket/services/config-scope"
import { initConfig } from "@razzia/socket/services/config"
import {
  checkAccountConfiguration,
  readStartupOwnerSnapshot,
} from "@razzia/socket/services/account-db"

// Disposable QA configuration only. Never start this fixture against an existing account root.
const root = resolve(import.meta.dirname, "../../..")
const expectedConfig = resolve(
  root,
  ".wave-evidence/wave7-native-attempt5/loopback-config",
)

if (
  process.env.CONFIG_PATH !== expectedConfig ||
  process.env.TADAZZ_ACCOUNTS_ENABLED !== "false"
) {
  throw new Error(
    "An explicit disposable host-command configuration is required",
  )
}

const port = Number(process.env.SOCKET_PORT)

if (port !== 33762) {
  throw new Error("Unexpected QA socket port")
}

const { app, createSocketServer } = await import("@razzia/socket/app")
const { default: Registry } = await import("@razzia/socket/services/registry")
readStartupOwnerSnapshot()
recoverCreationReservations(resolveConfigRoot())
initConfig()
checkAccountConfiguration()
recoverStartupOwnerJournals(readStartupOwnerSnapshot())
const server = createAdaptorServer({ fetch: app.fetch })
createSocketServer(server)
server.listen(port, "127.0.0.1", () =>
  console.log(`Owned QA backend on 127.0.0.1:${port}`),
)
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    Registry.getInstance().cleanup()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 1000).unref()
  })
}
