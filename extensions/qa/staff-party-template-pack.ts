import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { packageManifestSchema, packagePath } from "../src/core/packages/index"
import { packPackage } from "../src/server/packages/archive"
import { inspectPackage } from "../src/server/packages/preflight"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const directory = path.join(root, "extensions/game-templates/staff-party")
const source = JSON.parse(
  fs.readFileSync(path.join(directory, "SOURCE.json"), "utf8"),
) as {
  base: string
  sourceFiles: Record<string, { bytes: number; sha256: string }>
  runtimeCoverWebpSha256: string
  theme: { path: string; commit: string; manifestSha256: string }
}
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex")
const { sourceFiles } = source

for (const [name, expected] of Object.entries(sourceFiles)) {
  const bytes = fs.readFileSync(
    path.join(directory, "source", packagePath(name)),
  )
  assert.equal(bytes.length, expected.bytes, name)
  assert.equal(digest(bytes), expected.sha256, name)
}

const original = JSON.parse(
  fs.readFileSync(
    path.join(directory, "source/original-staff-party.tada.json"),
    "utf8",
  ),
) as { cards: unknown[] }
const gameBytes = fs.readFileSync(path.join(directory, "staff-party.tada.json"))
const game = JSON.parse(gameBytes.toString("utf8")) as {
  cards: Array<{ kind: string }>
  posterUrl: string
}
const questions = game.cards.filter((card: { kind: string }) =>
  ["quiz", "survey"].includes(card.kind),
)
assert.deepEqual(
  questions,
  original.cards,
  "Every original question, choice, type, timer and note must be preserved",
)
assert.equal(questions.length, 34)
assert.equal(
  questions.filter((card: { kind: string }) => card.kind === "quiz").length,
  9,
)
assert.equal(
  questions.filter((card: { kind: string }) => card.kind === "survey").length,
  25,
)
assert.equal(game.posterUrl, "../shared/art/poster.webp")

const themePrefix = source.theme.path
const themeCommit = source.theme.commit
assert.match(themeCommit, /^[0-9a-f]{40}$/u)
const readTheme = (name: string) => {
  const relative = packagePath(name)

  try {
    return execFileSync(
      "git",
      ["-C", root, "show", `${themeCommit}:${themePrefix}/${relative}`],
      { maxBuffer: 5_000_000 },
    )
  } catch {
    // A shallow release checkout may omit the historical object. Only byte-exact
    // current files are accepted below; this never substitutes another theme.
    return fs.readFileSync(path.join(root, themePrefix, relative))
  }
}
const themeManifestBytes = readTheme("manifest.json")
assert.equal(digest(themeManifestBytes), source.theme.manifestSha256)
const themeManifest = packageManifestSchema.parse(
  JSON.parse(themeManifestBytes.toString("utf8")),
)
const files = new Map<string, Buffer>()
for (const item of themeManifest.files) {
  const bytes = readTheme(item.path)
  assert.equal(bytes.length, item.bytes, item.path)
  assert.equal(digest(bytes), item.sha256, item.path)
  files.set(item.path, bytes)
}
const poster = files.get("shared/art/poster.webp")
assert.ok(poster)
assert.equal(digest(poster), source.runtimeCoverWebpSha256)
files.set("games/staff-party.tada.json", gameBytes)

const manifest = packageManifestSchema.parse({
  ...themeManifest,
  id: "staff-party-template",
  displayName: "Staff Party — customizable template",
  contents: [
    {
      kind: "game",
      id: "staff-party",
      path: "games/staff-party.tada.json",
      posterPath: "shared/art/poster.webp",
      themeRef: "staff-party-original@1.2.1",
      demo: false,
    },
    ...themeManifest.contents,
  ],
  files: [
    ...themeManifest.files,
    {
      path: "games/staff-party.tada.json",
      kind: "descriptor",
      bytes: gameBytes.length,
      sha256: digest(gameBytes),
      rights: "owner-authorized",
      provenance:
        "Exact recovered 34-question Staff workbook, with original authoring notes and explicit school personalization. Native editable opening and source Help-sheet rounds; real host supplies scores and winners.",
      exportable: true,
    },
  ],
})

const archive = packPackage(manifest, files)
assert.ok(
  archive.length <= 5_000_000,
  "Staff template exceeds the Studio import limit",
)
const inspected = inspectPackage(archive)
assert.equal(inspected.report.type, "complete")
assert.equal(inspected.report.manifest.id, manifest.id)
assert.equal(
  inspected.report.manifest.contents.find((item) => item.kind === "game")
    ?.themeRef,
  "staff-party-original@1.2.1",
)
const output = path.join(
  root,
  "packages/web/public/tadazz-show/templates/staff-party/1.2.1/staff-party-template.tadazz",
)
const coverPath = path.join(
  path.dirname(output),
  "../1.0.0/cover-aa2c6b6b.webp",
)
assert.equal(digest(fs.readFileSync(coverPath)), source.runtimeCoverWebpSha256)

if (process.argv.includes("--check")) {
  assert.equal(
    digest(fs.readFileSync(output)),
    digest(archive),
    "The shipped archive must reproduce exactly",
  )
} else {
  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(output, archive)
}

const receipt = {
  format: "tadazz-staff-template-pack",
  sourceBase: source.base,
  themeCommit,
  originalWorkbookSha256:
    sourceFiles["Tadazz_Staff_Event_Questions.xlsx"].sha256,
  gameSha256: digest(gameBytes),
  artifact: {
    path: path.relative(root, output),
    bytes: archive.length,
    sha256: digest(archive),
  },
  coverSha256: source.runtimeCoverWebpSha256,
  themeInputs: themeManifest.files.map(({ path: filePath, bytes, sha256 }) => ({
    path: filePath,
    bytes,
    sha256,
  })),
  questionContentPreserved: true,
  questions: 34,
  completeQuestions: 16,
  personalizationQuestions: 18,
  creatorImages: 4,
  nativePackAndInspection: "PASS",
  nativeCompilation: "NOT_RUN_BY_THIS_COMMAND",
  browserAndInstallation: "NOT_RUN_BY_THIS_COMMAND",
}

if (!process.argv.includes("--check")) {
  fs.writeFileSync(
    path.join(directory, "PACK_RECEIPT.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
  )
}

console.log(JSON.stringify(receipt, null, 2))
