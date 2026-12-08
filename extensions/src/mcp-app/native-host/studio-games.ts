import {
  withAccount,
  accountsEnabled,
  activeAccount,
} from "@razzia/socket/services/account-scope"
import {
  getPath,
  getQuizzById,
  updateQuizz,
  saveQuizz,
  deleteQuizz,
} from "@razzia/socket/services/config"
import { listMedia } from "@razzia/socket/services/media"
import { installedPackageAssets } from "@razzia/socket/services/package-installation"
import { installedThemeDefinitions } from "@razzia/socket/services/theme-installation"
import { createStudioNativeAuthoring } from "../../server/storage/studio-authoring"
import { inputs } from "../contracts/tools"
import type { AuthoringPolicy } from "../server/dependencies"
import type { StudioGamePort } from "../server/studio-games"
import { ToolError } from "../server/errors"

/** Caller must wrap this adapter with the actual issuer's live-grant authority. */
export function createNativeStudioGameAuthoring(
  authoring?: AuthoringPolicy,
): StudioGamePort {
  const native = createStudioNativeAuthoring(
    {
      getPath,
      getQuizzById,
      updateQuizz,
      saveQuizz,
      deleteQuizz,
      listMedia,
      getThemeDefinitions: () => {
        const owner = activeAccount()

        return owner ? installedThemeDefinitions(owner) : []
      },
      getInstalledAssets: () => {
        const owner = activeAccount()

        return owner ? installedPackageAssets(owner) : []
      },
    },
    authoring,
  )

  return Object.freeze<StudioGamePort>({
    call(principal, name, raw) {
      if (!accountsEnabled()) {
        return Promise.reject(new ToolError("ACCOUNT_UNAVAILABLE"))
      }

      return Promise.resolve(
        withAccount(principal.accountId, () => {
          if (activeAccount() !== principal.accountId) {
            throw new ToolError("SCOPE_REQUIRED")
          }

          if (name === "get_studio_game") {
            const input = inputs.get_studio_game.parse(raw)

            return native.get(input.quizId, input.expectedRevision)
          }

          const input = inputs.apply_studio_game_edit.parse(raw)

          return native.edit(
            input.quizId,
            {
              expectedRevision: input.expectedRevision,
              idempotencyKey: input.idempotencyKey,
              patch: input.patch,
            },
            `oauth:${principal.grantId}`,
          )
        }),
      )
    },
  })
}
