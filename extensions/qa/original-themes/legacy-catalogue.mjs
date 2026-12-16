// Run only in the QA checkout. The release build never imports this module.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { stripTypeScriptTypes } from "node:module"
import { ids, legacyIds } from "./contract.mjs"

const revision = "f151c26a646ee811f15380b39f9d27ed0b0fb454"
const read = (name) =>
  execFileSync("git", ["show", revision + ":" + name], { encoding: "utf8" })

export async function legacyCatalogue() {
  const root = mkdtempSync(join(tmpdir(), "tadazz-originals-"))
  try {
    const constants = read("packages/common/src/constants.ts")
    const lead = constants.match(
      /export const QUESTION_LEAD_IN_SECONDS = (\d+)\b/,
    )
    assert(lead)
    const modules = [
      "show-library/public-demo-authoring",
      "show-library/original-theme-demos",
      "show-library/public-demo-catalogue",
      "show-themes/original-theme-families",
    ]
    for (const name of modules) {
      const source = read("extensions/src/core/" + name + ".ts")
      const code = stripTypeScriptTypes(source)
        .replace(
          'import { QUESTION_LEAD_IN_SECONDS } from "@razzia/common/constants"',
          lead[0],
        )
        .replace(
          /from "(?:\.\/|\.\.\/show-themes\/)([\w-]+)"/g,
          'from "./$1.mjs"',
        )
      writeFileSync(join(root, name.split("/")[1] + ".mjs"), code)
    }
    const { publicDemoCatalogue, getPublicDemo } = await import(
      pathToFileURL(join(root, "public-demo-catalogue.mjs")).href
    )
    assert.deepEqual(
      publicDemoCatalogue.map((game) => game.id).sort(),
      [...legacyIds, ...ids].sort(),
    )
    const demos = publicDemoCatalogue.map(({ id }) => getPublicDemo(id))
    let total = 0
    for (const { metadata, show } of demos) {
      const count = show.cards.filter((c) =>
        ["quiz", "survey"].includes(c.kind),
      ).length
      assert.equal(count, metadata.questionCount)
      if (ids.includes(metadata.id)) {
        assert.equal(count, 6)
        assert.equal(show.defaults.showTheme.id, metadata.id)
        assert.equal(show.defaults.showTheme.version, "1.0.0")
      }
      total += count
    }
    assert.equal(total, 125)
    return { revision, demos }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
