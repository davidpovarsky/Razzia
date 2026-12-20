import { PackageError } from "../packages/error"
import fs from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { themeSelectionKey } from "../../core/show-themes/sequence"
import { z } from "zod"
import { StatusCodes } from "http-status-codes"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import {
  getPublicDemo,
  staffEditableShow,
} from "../../core/show-library/public-demo-catalogue"
import { CompositeStorageError } from "../storage/error"
import { CompositeStorageService } from "../storage/service"
import type { StorageInjections } from "../storage/sidecar"
import { publicGameCatalogueEnabled } from "./public-preview-source"
import {
  publicPackageConfigured,
  readConfiguredPublicPackage,
} from "../packages/public-configuration"

const receiptFields = {
  catalogueId: z.string().regex(/^[a-z0-9-]{1,80}$/u),
  quizId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/u),
}
const receiptSchema = z.discriminatedUnion("version", [
  z.strictObject({ version: z.literal(1), ...receiptFields }),
  z.strictObject({
    version: z.literal(2),
    ...receiptFields,
    templateRevision: z.string().regex(/^[a-f0-9]{64}$/u),
  }),
])

// The authenticated storage adapter is the only source of account ownership.
// Reopening a template never overwrites a customer's edits. Each account gets
// a fresh native game, independent question identities and its own receipt.
//
export function installPublicCatalogueGame(
  injections: StorageInjections,
  catalogueId: string,
) {
  const example = getPublicDemo(catalogueId)

  if (!example || !publicGameCatalogueEnabled()) {
    throw new CompositeStorageError(
      "Public game unavailable",
      StatusCodes.NOT_FOUND,
    )
  }

  // Identity is taken from the approved, editable authored template, not
  // from the customer's subsequently edited copy.
  const packageConfigured = publicPackageConfigured(catalogueId)
  const publication = packageConfigured
    ? readConfiguredPublicPackage(catalogueId)
    : null

  if (packageConfigured && !publication) {
    throw new CompositeStorageError(
      "Public package unavailable",
      StatusCodes.NOT_FOUND,
    )
  }

  if (publication) {
    if (!injections.installPublicPackage) {
      throw new CompositeStorageError(
        "Package installation unavailable",
        StatusCodes.SERVICE_UNAVAILABLE,
      )
    }

    try {
      injections.installPublicPackage(publication)
    } catch (error) {
      if (error instanceof PackageError) {
        throw new CompositeStorageError(error.code, error.status)
      }

      throw error
    }
  }

  const celebration = celebrationGame(catalogueId)
  const editableExample = () => {
    if (catalogueId === "staff-party") {
      return staffEditableShow()
    }

    return celebration
      ? celebrationShow(celebration, { editable: true })
      : example.show
  }

  // The public show omits authoring notes. Keep them on new editable copies
  // while binding the same reviewed theme as the public preview.
  const show =
    publication && catalogueId === "staff-party"
      ? { ...staffEditableShow(), defaults: publication.show.defaults }
      : (publication?.show ?? editableExample())
  const templateRevision = publication
    ? publication.context.publicationDigest
    : createHash("sha256").update(JSON.stringify(show)).digest("hex")
  const service = new CompositeStorageService(injections)
  const receiptPath = injections.getPath(
    `extensions/gallery-installs/${example.metadata.id}.json`,
  )
  let existingId: string | undefined = undefined

  if (fs.existsSync(receiptPath)) {
    const stat = fs.lstatSync(receiptPath)

    if (!stat.isFile() || stat.size > 4096) {
      throw new CompositeStorageError(
        "Invalid gallery receipt",
        StatusCodes.CONFLICT,
      )
    }

    const receipt = receiptSchema.parse(
      JSON.parse(fs.readFileSync(receiptPath, "utf8")),
    )

    if (receipt.catalogueId !== example.metadata.id) {
      throw new CompositeStorageError(
        "Gallery receipt mismatch",
        StatusCodes.CONFLICT,
      )
    }

    try {
      const saved = service.getCompositeQuiz(receipt.quizId)
      // Old receipts cannot attest which version was installed. Reuse only a
      // demonstrably matching pin and cover; otherwise create a fresh current
      // copy while leaving the existing game, settings and entitlements intact.
      const current =
        saved.extras?.schemaVersion === 2 ? saved.extras : undefined
      const actual = current?.defaults.showTheme
      const expected = show.defaults?.showTheme
      const legacyMatches =
        actual &&
        expected &&
        themeSelectionKey(actual) === themeSelectionKey(expected) &&
        (current.authoring?.posterUrl === show.posterUrl ||
          current.authoring?.posterUrl?.startsWith("/media/"))

      if (
        receipt.version === 2 &&
        receipt.templateRevision === templateRevision
      ) {
        return installationResult(receipt.quizId, false)
      }

      if (receipt.version === 1 && legacyMatches) {
        existingId = receipt.quizId
      }
    } catch (error) {
      if (
        !(error instanceof CompositeStorageError) ||
        error.statusCode !== StatusCodes.NOT_FOUND
      ) {
        throw error
      }
    }
  }

  // The established importer validates media and allocates all native IDs.
  const created = existingId
    ? undefined
    : service.importEnhancedBundle(structuredClone(show))
  const quizId = existingId ?? created?.quizId

  if (!quizId) {
    throw new Error("Missing gallery installation identity")
  }

  const temporaryPath = `${receiptPath}.${randomUUID()}.tmp`

  try {
    fs.mkdirSync(path.dirname(receiptPath), { recursive: true })
    fs.writeFileSync(
      temporaryPath,
      JSON.stringify({
        version: 2,
        catalogueId: example.metadata.id,
        quizId,
        templateRevision,
      }),
      { encoding: "utf8", mode: 0o600, flag: "wx" },
    )
    fs.renameSync(temporaryPath, receiptPath)
  } catch (error) {
    // Roll back only the game this request just created, never an older copy.
    if (created) {
      service.deleteCompositeQuiz(created.quizId)
    }

    throw error
  } finally {
    fs.rmSync(temporaryPath, { force: true })
  }

  return installationResult(quizId, Boolean(created))
}

function installationResult(quizzId: string, created: boolean) {
  return {
    quizzId,
    created,
    editorUrl: `/manager/quizz/${encodeURIComponent(quizzId)}`,
    launchUrl: `/studio/prepare?quiz=${encodeURIComponent(quizzId)}`,
  }
}
