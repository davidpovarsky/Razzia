// Generate read-only inputs for a separate networkless QA build, never the
// deployed site. The production checkout and its signed outputs stay intact.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { ids } from "./contract.mjs"
import { legacyCatalogue } from "./legacy-catalogue.mjs"

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
const candidate = git("rev-parse", "HEAD")
const { revision, demos } = await legacyCatalogue()
const root = mkdtempSync(join(tmpdir(), "tadazz-legacy-qa-only-"))
const files = {}
const overlay = (name, transform) => {
  const original = git("show", `${candidate}:${name}`)
  const generated = `${transform(original)}\n`
  assert.notEqual(generated.trim(), original)
  const path = join(root, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, generated, { flag: "wx", mode: 0o444 })
  files[name] = createHash("sha256").update(generated).digest("hex")
}
const marketing = "extensions/src/site/web/marketing/"
overlay(
  "extensions/src/core/show-library/public-demo-catalogue.ts",
  (source) => {
    const start = source.indexOf("export const publishedGameIds =")
    const end = source.indexOf("// Keep customisable templates", start)
    const lookup = source.indexOf("export function getPublicDemo(")
    assert(start > 0 && end > start && lookup > end)
    const code =
      `${source.slice(
        0,
        start,
      )}const fixtures: PublicDemo[] = JSON.parse(${JSON.stringify(
        JSON.stringify(demos),
      )})\n` +
      `export const publishedGameIds = fixtures.map(game => game.metadata.id)\n` +
      `export const publicDemoCatalogue = fixtures.map(game => game.metadata)\n${source.slice(
        end,
        lookup,
      )}export function getPublicDemo(id: string): PublicDemo | undefined {\n` +
      `  return structuredClone(fixtures.find(game => game.metadata.id === id))\n}`

    return code.replace(
      "...publicDemoCatalogue,\n  staffGame,",
      "...publicDemoCatalogue,",
    )
  },
)
overlay(`${marketing}Catalogue.tsx`, (source) => {
  const start = source.indexOf("export const galleryCatalogue:")
  const end = source.indexOf("export type Game =", start)
  assert(start > 0 && end > start)

  return `${source.slice(
    0,
    start,
  )}export const galleryCatalogue = publicDemoCatalogue\n${source.slice(
    end,
  )}`.replace('import { gameOccasions } from "./game-occasions"', "")
})
overlay(`${marketing}ReadyMadeGames.tsx`, (source) => {
  const target = "includeStaffTemplate ? [...games, staffGame] : games"
  assert(source.includes(target))
  const start = source.indexOf("  const staffCopy =")
  const end = source.indexOf("  const entries =", start)
  assert(start > 0 && end > start)

  return (source.slice(0, start) + source.slice(end))
    .replace(target, "games")
    .replace(
      'import { staffGame } from "../../../core/show-library/public-demo-catalogue"',
      "",
    )
    .replace(
      'import { staffTemplateCopy } from "./staff-party-template-copy"',
      "",
    )
    .replace("  matchesStaffTemplateFilters,", "")
})
// Only the isolated editor may offer these archived versions for new selections.
overlay(
  "packages/web/src/features/quizz/components/studio/installed-theme-catalog.tsx",
  (source) => {
    const start = source.indexOf("export const standardDesigns =")
    const end = source.indexOf("const latestBundledPins", start)
    assert(start > 0 && end > start)

    return `${source.slice(0, start)}export const standardDesigns = ${JSON.stringify(ids)}
const bundled: Catalog = {
  registry: showThemeRegistry,
  available: standardDesigns.map(id => {
    const theme = showThemeRegistry.get(id, "1.0.0")
    if (!theme) throw Error("Legacy theme unavailable: " + id)
    return theme
  }),
}
${source.slice(end)}`
  },
)
writeFileSync(
  join(root, "QA-ONLY.json"),
  JSON.stringify(
    {
      candidate,
      revision,
      files,
      deployable: false,
      count: demos.length,
      questions: demos.reduce((n, game) => n + game.metadata.questionCount, 0),
    },
    null,
    2,
  ),
)
console.log(root)
