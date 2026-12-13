import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
const root = "/mnt/development/projects/tadazz-approved-themes-20261129"
const cache =
  "/mnt/development/projects/tadazz-explore-preview-90c839d-20261126"
const require = createRequire(`${root}/packages/web/package.json`)

function isPluginModule(value: unknown): value is { default: () => unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    "default" in value &&
    typeof value.default === "function"
  )
}

const reactModule: unknown = await import(
  require.resolve("@vitejs/plugin-react")
)

if (!isPluginModule(reactModule)) {
  throw new TypeError("The React Vite plugin must export a default factory")
}

const { default: react } = reactModule
const tailwindcssModule: unknown = await import(
  require.resolve("@tailwindcss/vite")
)

if (!isPluginModule(tailwindcssModule)) {
  throw new TypeError("The Tailwind Vite plugin must export a default factory")
}

const { default: tailwindcss } = tailwindcssModule
const pkg: unknown = JSON.parse(readFileSync(`${root}/package.json`, "utf8"))

if (
  typeof pkg !== "object" ||
  pkg === null ||
  !("version" in pkg) ||
  typeof pkg.version !== "string"
) {
  throw new TypeError("The application package must declare a string version")
}

export default {
  root: `${root}/packages/web`,
  publicDir: `${root}/packages/web/public`,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@razzia/web": `${root}/packages/web/src`,
      "@razzia/common": `${root}/packages/common/src`,
      "@razzia/socket": `${root}/packages/socket/src`,
      "@razzia/extensions": `${root}/extensions/src`,
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4332,
    strictPort: true,
    fs: {
      strict: true,
      allow: [root, `${cache}/node_modules`],
      deny: [
        "**/.git/**",
        "**/.env*",
        "**/.approved-qa/**",
        "**/.approved-assets/**",
        "**/.config/**",
        "**/*.{crt,pem}",
      ],
    },
    proxy: {
      "/api": { target: "http://127.0.0.1:4331" },
      "/ws": { target: "http://127.0.0.1:4331", ws: true },
    },
  },
}
