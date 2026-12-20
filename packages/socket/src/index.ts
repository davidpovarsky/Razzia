import { createAdaptorServer } from "@hono/node-server"
import { statSync } from "node:fs"
import { join } from "node:path"
import {
  acquireSiteMaintenanceLease,
  resolveSiteMaintenance,
} from "./services/site-maintenance"
import { verifyRoomLaunchOwnershipConfig } from "./services/room-launch-affinity"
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

async function startServer(
  maintenance: ReturnType<typeof resolveSiteMaintenance>,
  releaseMaintenance: (() => void) | undefined,
) {
  if (maintenance.kind !== "legacy" && !verifyRoomLaunchOwnershipConfig()) {
    throw new Error(
      "A release generation requires shared room launch ownership",
    )
  }

  const { app, createSocketServer } = await import("@razzia/socket/app")
  const { default: Registry } = await import("@razzia/socket/services/registry")
  const WS_PORT = Number(process.env.SOCKET_PORT) || 3001

  const ownsSiteMaintenance = maintenance.kind !== "follower"
  if (ownsSiteMaintenance) {
    // Finish owner recovery before opening the account DB in this process.
    readStartupOwnerSnapshot()
    recoverCreationReservations(resolveConfigRoot())
    initConfig()
    recoverStartupOwnerJournals(readStartupOwnerSnapshot())
  } else {
    // A serving peer uses the existing shared data instead of seeding it.
    const configRoot = resolveConfigRoot()
    if (
      !statSync(configRoot).isDirectory() ||
      !statSync(join(configRoot, "quizz")).isDirectory()
    ) {
      throw new Error("A serving generation requires initialized game storage")
    }
  }
  checkAccountConfiguration()
  startActivity()
  if (ownsSiteMaintenance) startAccountActivityReconciliation()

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

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(
      {
        port: WS_PORT,
        ...(process.env.SOCKET_HOST ? { host: process.env.SOCKET_HOST } : {}),
      },
      () => {
        server.off("error", reject)
        console.log("Server running on port " + WS_PORT)
        resolve()
      },
    )
  })

  const shutdown = () => {
    try {
      Registry.getInstance().cleanup()
      stopAccountActivityReconciliation()
      stopActivity()
    } finally {
      releaseMaintenance?.()
      process.exit(0)
    }
  }
  process.once("SIGINT", shutdown)
  process.once("SIGTERM", shutdown)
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

  const maintenance = resolveSiteMaintenance()
  const releaseMaintenance =
    maintenance.kind === "owner"
      ? acquireSiteMaintenanceLease(maintenance.databasePath)
      : undefined

  try {
    await startServer(maintenance, releaseMaintenance)
  } catch (error) {
    try {
      stopAccountActivityReconciliation()
      stopActivity()
    } finally {
      releaseMaintenance?.()
    }
    throw error
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Server startup failed",
  )
  process.exitCode = 1
})
