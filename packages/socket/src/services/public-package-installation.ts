import { PackageError, type VerifiedPublicPackage } from "@razzia/extensions/server"
import { activeAccount } from "./account-scope"
import { packageRuntimeEnabled, packageStore } from "./package-installation"
import { themeWorkspacePrincipal } from "./theme-installation"

/** The manager middleware established this active account before the gallery writes. */
export function installPublishedCataloguePackage(publication: VerifiedPublicPackage) {
  const owner = activeAccount()

  if (!owner || !packageRuntimeEnabled()) {
    throw new PackageError("PACKAGE_INSTALL_UNAVAILABLE", 403)
  }

  const principal = themeWorkspacePrincipal(owner, owner)
  const store = packageStore()

  if (!store) {
    throw new PackageError("PACKAGE_INSTALL_UNAVAILABLE", 403)
  }

  store.installPublicPackage(principal, publication)
}
