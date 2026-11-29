// Native Tadazz production uses the same-origin /oauth issuer. Bake this
// trusted path into Vite; an absent value otherwise disables consent safely.
import { spawnSync } from "node:child_process"
import { isAbsolute, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))
const web = resolve(root, "packages/web")
const args = process.argv.slice(2)

if (
  args.length !== 0 &&
  (args.length !== 2 || args[0] !== "--out-dir" || !isAbsolute(args[1]))
) {
  throw new Error("Use --out-dir with an absolute directory, or no arguments")
}

if (
  process.env.VITE_TADAZZ_OAUTH_ISSUER_PATH &&
  process.env.VITE_TADAZZ_OAUTH_ISSUER_PATH !== "/oauth"
) {
  throw new Error("The native production issuer path must be /oauth")
}

const output = args[1] ?? resolve(web, "dist")
const publicBuildSettings = {
  NODE_ENV: "production",
  TADAZZ_SITE_ENABLED: "true",
  VITE_TADAZZ_OAUTH_ISSUER_PATH: "/oauth",
}

console.log(JSON.stringify({ publicBuildSettings, outputDirectory: output }))
const result = spawnSync(
  process.execPath,
  [
    resolve(web, "node_modules/vite/bin/vite.js"),
    "build",
    "--config",
    resolve(root, "extensions/site.vite.config.ts"),
    "--outDir",
    output,
  ],
  {
    cwd: web,
    env: { ...process.env, ...publicBuildSettings },
    stdio: "inherit",
  },
)

if (result.error) {
  throw result.error
}

process.exitCode = result.status ?? 1
