import { createAdaptorServer } from "@hono/node-server"
import {
  recoverStartupOwnerJournals,
  recoverCreationReservations,
} from "@razzia/extensions/server"
import { resolveConfigRoot } from "@razzia/socket/services/config-scope"
import { initConfig } from "@razzia/socket/services/config"
import {
  startActivity,
  stopActivity,
  recordActivity,
} from "@razzia/socket/services/activity-runtime"
import {
  checkAccountConfiguration,
  readStartupOwnerSnapshot,
} from "@razzia/socket/services/account-db"
import {
  startAccountActivityReconciliation,
  stopAccountActivityReconciliation,
} from "@razzia/socket/services/activity-reconcile"

async function startServer() {
  const { app, createSocketServer } = await import("@razzia/socket/app")
  const { default: Registry } = await import("@razzia/socket/services/registry")
  const WS_PORT = Number(process.env.SOCKET_PORT) || 3001

  // C1 reads only its trusted private registry, including explicit tenant roots.
  readStartupOwnerSnapshot()
  recoverCreationReservations(resolveConfigRoot())
  initConfig()
  // Complete raw owner snapshots and guarded journal recovery before opening
  // the live account DB; raw file closes would release its POSIX locks.
  recoverStartupOwnerJournals(readStartupOwnerSnapshot())
  checkAccountConfiguration()
  startActivity()
  startAccountActivityReconciliation()

  if (process.env.TADAZZ_ACTIVITY_ENABLED === "true") {
    const { getBilling } = await import("@razzia/socket/services/billing")

    try {
      getBilling()
    } catch {
      recordActivity({
        name: "error.server",
        outcome: "failure",
        metadata: { component: "billing", reasonCode: "storage_unavailable" },
      })
    }
  }

  process.on("uncaughtException", () => {
    console.error("Uncaught server exception")
    recordActivity({
      name: "error.server",
      outcome: "failure",
      metadata: { component: "api", reasonCode: "unknown" },
    })
  })

  process.on("unhandledRejection", () => {
    console.error("Unhandled server rejection")
    recordActivity({
      name: "error.server",
      outcome: "failure",
      metadata: { component: "api", reasonCode: "unknown" },
    })
  })

  const server = createAdaptorServer({ fetch: app.fetch })

  createSocketServer(server)

  server.listen(
    {
      port: WS_PORT,
      ...(process.env.SOCKET_HOST ? { host: process.env.SOCKET_HOST } : {}),
    },
    () => {
      console.log(`Server running on port ${WS_PORT}`)
    },
  )

  process.on("SIGINT", () => {
    Registry.getInstance().cleanup()
    stopAccountActivityReconciliation()
    stopActivity()
    process.exit(0)
  })

  process.on("SIGTERM", () => {
    Registry.getInstance().cleanup()
    stopAccountActivityReconciliation()
    stopActivity()
    process.exit(0)
  })
}

async function main() {
  if (process.argv.slice(2).includes("--managed-client-owner")) {
    if (process.argv.length !== 3) {
      throw new Error("Unexpected managed-client owner arguments")
    }

    checkAccountConfiguration()
    const { runManagedClientOwnerCli } =
      await import("@razzia/socket/services/managed-client-owner-cli")
    await runManagedClientOwnerCli()

    return
  }

  await startServer()
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Server startup failed",
  )
  process.exitCode = 1
})
