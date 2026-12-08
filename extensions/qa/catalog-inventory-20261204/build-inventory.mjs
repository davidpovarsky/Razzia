import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { writeFile } from "node:fs/promises"
import { spawnSync } from "node:child_process"
const here = path.dirname(fileURLToPath(import.meta.url))
const source =
  "/mnt/development/projects/tadazz-waves-592-reconciled-20261204-44c78323"
const bundle = path.join(here, "inventory-bundle.mjs")
await build({
  entryPoints: [path.join(here, "inventory-entry.ts")],
  outfile: bundle,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "es2022",
  packages: "external",
  alias: {
    "@razzia/extensions": path.join(source, "extensions/src"),
    "@razzia/common": path.join(source, "packages/common/src"),
    "@razzia/web": path.join(source, "packages/web/src"),
    "@razzia/socket": path.join(source, "packages/socket/src"),
  },
})
const result = spawnSync("node", [bundle], { encoding: "utf8" })

if (result.status !== 0) {
  throw new Error(result.stderr)
}

await writeFile(path.join(here, "inventory-declarations.json"), result.stdout)
console.log(
  JSON.stringify({ source, rows: JSON.parse(result.stdout).items.length }),
)
