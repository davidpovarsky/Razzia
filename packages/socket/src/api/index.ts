import { installedPackageAssets } from "@razzia/socket/services/package-installation"
import { installPublishedCataloguePackage } from "@razzia/socket/services/public-package-installation"
import {
  createExtensionRoutes,
  createNativeCreationPort,
} from "@razzia/extensions/server"
import { readStoredPreviewPackage } from "../services/stored-preview-package"
import { accountsEnabled, activeAccount } from "../services/account-scope"
import { resolveConfigRoot } from "../services/config-scope"
import { auth } from "@razzia/socket/api/routes/auth"
import { contact } from "@razzia/socket/api/routes/contact"
import { accounts } from "@razzia/socket/api/routes/accounts"
import {
  clientAccess,
  managedClients,
} from "@razzia/socket/api/routes/managed-clients"
import { games } from "@razzia/socket/api/routes/games"
import { media } from "@razzia/socket/api/routes/media"
import { quizz } from "@razzia/socket/api/routes/quizz"
import { results } from "@razzia/socket/api/routes/results"
import { soundPacks } from "@razzia/socket/api/routes/sound-packs"
import { requireManager } from "@razzia/socket/api/middleware"
import { themeRoutes } from "@razzia/socket/api/extensions/theme-routes"
import { packageRoutes } from "@razzia/socket/api/extensions/package-routes"
import {
  deleteQuizz,
  getPath,
  getQuizzById,
  prepareNativeQuizCreation,
  saveQuizz,
  updateQuizz,
} from "@razzia/socket/services/config"
import { listMedia } from "@razzia/socket/services/media"
import { Hono } from "hono"
import { activityBrowser } from "./activity-browser"
import { activityRelease } from "./activity-release"
import { createActivityRouter } from "./activity"
import Registry from "../services/registry"
import { activityForRequest } from "../services/activity-instrumentation"
import { activityEnvironment } from "../services/activity-runtime"
import { billingRoutes } from "@razzia/socket/api/extensions/billing-routes"
import { supportRoutes, supportAuthorityRoutes } from "./support-routes"
import {
  isSavedThemeMediaReferenced,
  installedThemeDefinitions,
  readInstalledThemeMedia,
} from "@razzia/socket/services/theme-installation"

const extensionRoutes = createExtensionRoutes(
  {
    getPath,
    getQuizzById,
    updateQuizz,
    saveQuizz,
    deleteQuizz,
    listMedia,
    installPublicPackage: installPublishedCataloguePackage,
    getThemeDefinitions: () => {
      const owner = activeAccount()

      return owner ? installedThemeDefinitions(owner) : []
    },
    getInstalledAssets: () => {
      const owner = activeAccount()

      return owner ? installedPackageAssets(owner) : []
    },
    readPackageContext: (show, assets) => {
      const owner = activeAccount()

      return owner ? readStoredPreviewPackage(owner, show, assets) : undefined
    },
    readInstalledMedia: (name) => {
      const owner = activeAccount()

      return owner ? readInstalledThemeMedia(owner, name) : null
    },
    isThemeMediaReferenced: (name) => {
      const owner = activeAccount()

      return owner ? isSavedThemeMediaReferenced(owner, name) : false
    },
    creation:
      process.env.TADAZZ_C1_CREATION_PROTOTYPE === "true" &&
      process.platform === "linux"
        ? createNativeCreationPort({
            configuredRoot: resolveConfigRoot,
            accountsEnabled,
            activeOwner: activeAccount,
            getPath,
            prepare: prepareNativeQuizCreation,
          })
        : undefined,
  },
  requireManager,
  (input, context) => activityForRequest(input.name, context, input),
)

const activity = createActivityRouter({
  liveSnapshot: (filters, scope) => {
    const rooms = Registry.getInstance()
      .getAllGames()
      .filter((game) => {
        const snapshot = game.activitySnapshot

        return (
          (!scope.tenants || scope.tenants.includes(game.contentOwnerId)) &&
          (!filters.tenantId || filters.tenantId === game.contentOwnerId) &&
          (!filters.clientId || filters.clientId === game.managedClientId) &&
          (!filters.quizId || filters.quizId === game.sourceQuizId) &&
          (!filters.roomId || filters.roomId === game.gameId) &&
          (!filters.environment ||
            filters.environment === "all" ||
            filters.environment === activityEnvironment()) &&
          (filters.mode === "all" || filters.mode === "live") &&
          (filters.actorClass === "all" ||
            filters.actorClass === snapshot.actorClass) &&
          snapshot.endedAt === null
        )
      })

    return {
      liveRooms: rooms.length,
      peakParticipants: Math.max(
        0,
        ...rooms.map((game) => game.activitySnapshot.peakParticipants),
      ),
    }
  },
})

const routes = new Hono()
  .get("/health", (c) => c.json({ status: "ok" }))
  .route("/internal/activity-release", activityRelease)
  .route("/activity/collect", activityBrowser)
  .route("/activity", activity)
  .route("/auth", auth)
  .route("/accounts", accounts)
  .route("/managed-clients", managedClients)
  .route("/client-access", clientAccess)
  .route("/contact", contact)
  .route("/billing", billingRoutes)
  .route("/internal/support", supportAuthorityRoutes)
  .route("/support", supportRoutes)
  .route("/quizz", quizz)
  .route("/results", results)
  .route("/games", games)
  .route("/media", media)
  .route("/sound-packs", soundPacks)
  .route("/extensions", extensionRoutes)
  .route("/themes", themeRoutes)
  .route("/packages", packageRoutes)

export const api = routes

export type ApiType = typeof routes
