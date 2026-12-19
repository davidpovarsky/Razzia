/**
 * Explicit offline publication only. Supply an independently reviewed declaration
 * and the original worker's exact source, bundle and result. This does not build,
 * approve a review, install into an account, or contact any provider.
 */
import { z } from "zod"
import { PACKAGE_LIMITS } from "../src/core/packages/manifest"
import { readPublicationFile } from "../src/server/packages/public-publication"
import { publishReviewedPublicPackage } from "../src/server/packages/public-publisher"

const options = new Map<string, string>()
const names = new Set([
  "--root",
  "--catalogue",
  "--runtime-origin",
  "--source",
  "--bundle",
  "--build-receipt",
  "--review",
  "--qa-evidence",
])
const args = process.argv.slice(2)

for (let index = 0; index < args.length; index += 2) {
  const name = args[index]
  const value = args[index + 1]

  if (!names.has(name) || !value || options.has(name)) {
    throw new Error("Explicit publication arguments required")
  }

  options.set(name, value)
}

function required(name: string): string {
  const value = options.get(name)

  if (!value) {
    throw new Error(`Missing publication argument: ${name}`)
  }

  return value
}

const result = publishReviewedPublicPackage({
  root: required("--root"),
  catalogueId: z
    .enum([
      "number-quest",
      "time-travellers",
      "office-plot-twist",
      "staff-party",
    ])
    .parse(required("--catalogue")),
  runtimeOrigin: required("--runtime-origin"),
  source: readPublicationFile(
    required("--source"),
    PACKAGE_LIMITS.archiveBytes,
  ),
  build: readPublicationFile(required("--bundle"), 8_000_000),
  buildReceipt: JSON.parse(
    readPublicationFile(required("--build-receipt"), 65_536).toString(),
  ),
  review: JSON.parse(
    readPublicationFile(required("--review"), 32_768).toString(),
  ),
  qaEvidence: readPublicationFile(required("--qa-evidence"), 2_000_000),
})
process.stdout.write(`${JSON.stringify(result)}\n`)
