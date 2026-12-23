import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { isWithheldPublicMedia } from "../../core/packages/withheld-media"
import { packageManifestSchema } from "../../core/packages/manifest"
import { packageSha, packPackage, unpackPackage } from "./archive"
import { preparePublicPackagePublication } from "./public-publication"

const packages = new URL("../../../theme-packages/", import.meta.url)
const publicWeb = new URL("../../../../packages/web/public/", import.meta.url)
// Published versions cannot change. Never add a version here.
const frozen =
  /^office-plot-twist-original\/1\.0\.[012]\/shared\/(?:closed|last-frame|palette-trophy)\.webp$/u

function withheldIn(root: URL) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        !/[\\/]node_modules(?:[\\/]|$)/u.test(entry.parentPath),
    )
    .map((entry) => `${entry.parentPath}/${entry.name}`)
    .filter((file) => {
      const bytes = readFileSync(file)

      return (
        isWithheldPublicMedia(packageSha(bytes)) ||
        (file.endsWith(".tadazz") &&
          [...unpackPackage(bytes).files.values()].some((content) =>
            isWithheldPublicMedia(packageSha(content)),
          ))
      )
    })
    .map((file) => file.replaceAll("\\", "/").slice(root.pathname.length))
}

function officeArchive(version: string) {
  const root = new URL(`office-plot-twist-original/${version}/`, packages)
  const manifest = packageManifestSchema.parse(
    JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")),
  )

  return packPackage(
    manifest,
    new Map(
      manifest.files.map(({ path }) => [
        path,
        readFileSync(new URL(path, root)),
      ]),
    ),
  )
}

const publish = (version: string) => () =>
  preparePublicPackagePublication({
    catalogueId: "office-plot-twist",
    source: officeArchive(version),
    build: Buffer.from("{}"),
    buildReceipt: {},
    qaEvidence: Buffer.from("qa"),
    runtimeOrigin: "https://packages.example.test",
  })

// A private client's logos and event title were live in the public Office game.
describe("pictures with a private client's marks", () => {
  it("are in no theme package after the frozen Office versions", () => {
    const found = withheldIn(packages)
    // The nine frozen copies also prove that the scan recognises the files.
    expect(found.filter((file) => frozen.test(file))).toHaveLength(9)
    expect(found.filter((file) => !frozen.test(file))).toEqual([])
  })

  it("are in no public web file or template archive", () => {
    expect(withheldIn(publicWeb)).toEqual([])
  })

  it("stop a package from being published again", () => {
    for (const version of ["1.0.0", "1.0.1", "1.0.2"]) {
      expect(publish(version)).toThrow("PUBLIC_PACKAGE_WITHHELD_MEDIA")
    }
    // The clean version gets past this check and stops at the empty build.
    expect(publish("1.0.3")).toThrow()
    expect(publish("1.0.3")).not.toThrow("PUBLIC_PACKAGE_WITHHELD_MEDIA")
  })
})
