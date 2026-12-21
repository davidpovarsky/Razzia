import {
  packageRuntimeEnabled,
  packageRuntimeSecret,
  packageStore,
} from "@razzia/socket/services/package-installation"
import { installedThemeForSelection } from "@razzia/socket/services/theme-installation"
import { readMcpPreviewMediaSource } from "@razzia/socket/services/mcp-preview-media"
import { accountsEnabled } from "@razzia/socket/services/account-scope"
import { issueMcpRuntimeAccess } from "../../server/packages/runtime-access.ts"
import {
  createPackagePreviewDelivery,
  type PackagePreviewDeliveryAuthority,
} from "../server/package-preview-delivery.ts"
import { ToolError } from "../server/errors.ts"
import type { FullShowRuntimePolicyV3 } from "../server/full-show-frame.ts"

export function createNativePackagePreviewDelivery(options: {
  origin: string
  runtimeOrigin?: string
  publicAsset: PackagePreviewDeliveryAuthority["publicAsset"]
}): NonNullable<FullShowRuntimePolicyV3["deliver"]> {
  return createPackagePreviewDelivery({
    ...options,
    secret: packageRuntimeSecret(),
    installedTheme(ownerId, ref) {
      if (!accountsEnabled()) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      return installedThemeForSelection(ownerId, ref)
    },
    readOwnedMedia: readMcpPreviewMediaSource,
    runtimeTicket(ownerId, definition, ancestors) {
      if (
        !packageRuntimeEnabled() ||
        !definition.runtime ||
        process.env.TADAZZ_PACKAGE_PARENT_ORIGIN !== options.origin ||
        process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN !== options.runtimeOrigin
      ) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      const store = packageStore()
      const rows = store.db
        .prepare(
          "SELECT upload FROM packages WHERE tenant=? AND phase='installed' AND EXISTS (SELECT 1 FROM json_each(packages.definitions) WHERE json_extract(value,'$.id')=? AND json_extract(value,'$.version')=?)",
        )
        .all(ownerId, definition.id, definition.version)

      if (rows.length !== 1) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      const principal = { tenantId: ownerId, userId: ownerId, grants: [] }
      const uploadId = String(rows[0].upload)
      const receipt = store.details(principal, uploadId)

      if (
        receipt.sourceDigest !== definition.runtime.sourceDigest ||
        receipt.buildDigest !== definition.runtime.buildDigest
      ) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      return issueMcpRuntimeAccess(
        store,
        principal,
        uploadId,
        packageRuntimeSecret(),
        definition.id,
        ancestors,
      )
    },
  })
}
