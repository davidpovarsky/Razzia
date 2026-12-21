/** Explicit offline administrator operation. This module is not exported by the HTTP server. */
import fs from "node:fs"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { canonicalJson } from "../../core/show-library/digest"
import type { PublicPackageCatalogueId } from "../../core/packages/publication-paths"
import {
  preparePublicPackagePublication,
  publicPackageReviewSchema,
  readPublicationFile,
  readPublicationIndex,
  type PublicPackageIndex,
} from "./public-publication"
import { packageSha } from "./archive"
import { PackageError } from "./error"

function requireOwnedDirectory(root: string) {
  const stat = fs.lstatSync(root)

  if (
    !path.isAbsolute(root) ||
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o022) !== 0
  ) {
    throw new PackageError("PUBLIC_PACKAGE_ADMIN_DIRECTORY", 403)
  }
}

export function publishReviewedPublicPackage(input: {
  root: string
  catalogueId: PublicPackageCatalogueId
  runtimeOrigin: string
  source: Buffer
  build: Buffer
  buildReceipt: unknown
  qaEvidence: Buffer
  review: unknown
}) {
  if (
    !path.isAbsolute(input.root) ||
    path.normalize(input.root) !== input.root ||
    fs.realpathSync(path.dirname(input.root)) !== path.dirname(input.root)
  ) {
    throw new PackageError("PUBLIC_PACKAGE_ADMIN_DIRECTORY", 403)
  }

  // Source preflight and exact reviewed pins complete before the first write.
  const record = preparePublicPackagePublication(input)
  const review = publicPackageReviewSchema.parse(input.review)

  if (canonicalJson(review.publication) !== canonicalJson(record.publication)) {
    throw new PackageError("PUBLIC_PACKAGE_REVIEW_PIN", 409)
  }

  const publicationDigest = packageSha(canonicalJson(record.publication))
  const parent = path.dirname(path.resolve(input.root))
  requireOwnedDirectory(parent)

  if (!fs.existsSync(input.root)) {
    fs.mkdirSync(input.root, { mode: 0o700 })
  }

  requireOwnedDirectory(input.root)
  const lock = path.join(input.root, ".publication.lock")
  const descriptor = fs.openSync(lock, "wx", 0o600)
  const temporary = path.join(
    input.root,
    `.${publicationDigest}.${randomUUID()}`,
  )
  const indexTemporary = path.join(input.root, `.index.${randomUUID()}`)

  try {
    const index: PublicPackageIndex = fs.existsSync(
      path.join(input.root, "index.json"),
    )
      ? readPublicationIndex(input.root)
      : { formatVersion: 1, entries: [] }

    for (const old of index.entries) {
      const oldReview = publicPackageReviewSchema.parse(
        JSON.parse(
          readPublicationFile(
            path.join(input.root, old.publicationDigest, "review.json"),
            32_768,
          ).toString(),
        ),
      ).publication

      if (packageSha(canonicalJson(oldReview)) !== old.publicationDigest) {
        throw new PackageError("PUBLIC_PACKAGE_HISTORY_PIN", 409)
      }

      if (
        oldReview.packageId === record.publication.packageId &&
        oldReview.packageVersion === record.publication.packageVersion &&
        (oldReview.sourceDigest !== record.publication.sourceDigest ||
          oldReview.buildDigest !== record.publication.buildDigest)
      ) {
        throw new PackageError("PUBLIC_PACKAGE_VERSION_COLLISION", 409)
      }
    }

    const destination = path.join(input.root, publicationDigest)
    const files = new Map([
      ["source.tadazz", input.source],
      ["bundle.json", input.build],
      ["build-result.json", Buffer.from(canonicalJson(input.buildReceipt))],
      ["qa-evidence", input.qaEvidence],
      ["review.json", Buffer.from(canonicalJson(review))],
      ["publication.json", Buffer.from(canonicalJson(record))],
    ])

    if (fs.existsSync(destination)) {
      requireOwnedDirectory(destination)

      for (const [name, bytes] of files) {
        const existing = readPublicationFile(
          path.join(destination, name),
          bytes.length,
        )

        if (!existing.equals(bytes)) {
          throw new PackageError("PUBLIC_PACKAGE_IMMUTABLE_COLLISION", 409)
        }
      }
    } else {
      fs.mkdirSync(temporary, { mode: 0o700 })

      for (const [name, bytes] of files) {
        fs.writeFileSync(path.join(temporary, name), bytes, {
          flag: "wx",
          mode: 0o600,
        })
      }

      fs.renameSync(temporary, destination)
    }

    const entries = index.entries
      .filter((entry) => entry.publicationDigest !== publicationDigest)
      .map((entry) => ({
        ...entry,
        enabled:
          entry.catalogueId === input.catalogueId ? false : entry.enabled,
      }))

    if (entries.length >= 32) {
      throw new PackageError("PUBLIC_PACKAGE_HISTORY_BUDGET", 409)
    }

    entries.push({
      catalogueId: input.catalogueId,
      publicationDigest,
      enabled: true,
    })
    fs.writeFileSync(
      indexTemporary,
      canonicalJson({ formatVersion: 1, entries }),
      { flag: "wx", mode: 0o600 },
    )
    fs.renameSync(indexTemporary, path.join(input.root, "index.json"))

    return { publicationDigest, publication: record.publication }
  } finally {
    fs.closeSync(descriptor)
    fs.rmSync(indexTemporary, { force: true })
    fs.rmSync(temporary, { recursive: true, force: true })
    fs.unlinkSync(lock)
  }
}
