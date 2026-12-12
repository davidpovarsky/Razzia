// Original synthetic package fixtures for the isolated directory reviewer only.
import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { createPackageFixture } from "../../../testkit/package-fixtures.ts"
const output = process.env.TADAZZ_REVIEW_PACKAGE_FIXTURE_DIRECTORY

if (!output || !path.isAbsolute(output)) {
  throw new Error("Absolute private fixture directory required")
}

fs.mkdirSync(output, { recursive: true })
const manifest = []
for (const [fixtureKind, style, name] of [
  [
    "complete",
    "directory-review-20261129",
    "reviewer-original-complete.tadazz",
  ],
  [
    "declarative",
    "directory-delete-20261129",
    "reviewer-original-delete.tadazz",
  ],
] as const) {
  const fixture = createPackageFixture(fixtureKind, style)
  fs.writeFileSync(path.join(output, name), fixture.bytes, { mode: 0o600 })
  manifest.push({
    filename: name,
    bytes: fixture.bytes.length,
    sha256: createHash("sha256").update(fixture.bytes).digest("hex"),
    packageId: fixture.manifest.id,
    contents: fixture.manifest.contents.map(({ id, kind }) => ({ id, kind })),
    provenance:
      "Source-controlled synthetic QA generation; no customer content or platform publication attestation",
  })
}
fs.writeFileSync(
  path.join(output, "FIXTURES.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
)
console.log(JSON.stringify(manifest))
