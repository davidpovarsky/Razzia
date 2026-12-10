import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { createContext, runInContext } from "node:vm"
import { test } from "node:test"
import { build } from "esbuild"

// Unit boundary: execute the real TSX control with synthetic clients and a
// minimal hook/element harness. This is not React DOM or browser acceptance.
const source = fileURLToPath(new URL("./builder-versions.tsx", import.meta.url))
const bundle = await build({
  entryPoints: [source],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  target: "node22",
  jsx: "automatic",
  logLevel: "silent",
  plugins: [
    {
      name: "builder-control-unit-boundary",
      setup(plugin) {
        plugin.onResolve(
          { filter: /^(react|react\/jsx-runtime|\.\.\/\.\.\/platform-ui)$/ },
          ({ path }) => ({
            path,
            namespace: "unit-boundary",
          }),
        )
        plugin.onLoad(
          { filter: /.*/, namespace: "unit-boundary" },
          ({ path }) => ({
            contents:
              path === "react"
                ? [
                    "export const useState = (...args) => globalThis.__builderHooks.useState(...args);",
                    "export const useRef = (...args) => globalThis.__builderHooks.useRef(...args);",
                    "export const useEffect = (...args) => globalThis.__builderHooks.useEffect(...args);",
                  ].join("\n")
                : path === "react/jsx-runtime"
                  ? "export const jsx=(type,props)=>({type,props}); export const jsxs=jsx;"
                  : 'export const Button="button", Input="input", Select="select";',
            loader: "js",
          }),
        )
      },
    },
  ],
})
const compiled = bundle.outputFiles[0].text
console.log(
  "# TSX SHA256 " +
    createHash("sha256").update(readFileSync(source)).digest("hex"),
)

function hookHarness() {
  const cells = []
  let cursor = 0
  const pending = []
  return {
    begin() {
      cursor = 0
    },
    useState(initial) {
      const index = cursor++
      cells[index] ??= {
        value: typeof initial === "function" ? initial() : initial,
      }
      return [
        cells[index].value,
        (value) => {
          cells[index].value =
            typeof value === "function" ? value(cells[index].value) : value
        },
      ]
    },
    useRef(initial) {
      const index = cursor++
      cells[index] ??= { current: initial }
      return cells[index]
    },
    useEffect(callback, dependencies) {
      const index = cursor++
      const prior = cells[index]
      const changed =
        !prior ||
        dependencies.some(
          (value, at) => !Object.is(value, prior.dependencies[at]),
        )
      if (changed) {
        cells[index] = { dependencies, cleanup: prior?.cleanup }
        pending.push(() => {
          cells[index].cleanup?.()
          cells[index].cleanup = callback()
        })
      }
    },
    effects() {
      for (const callback of pending.splice(0)) callback()
    },
    dispose() {
      for (const cell of cells) cell.cleanup?.()
    },
  }
}

function elements(value) {
  if (Array.isArray(value)) return value.flatMap(elements)
  if (!value || typeof value !== "object" || !value.props) return []
  return [value, ...elements(value.props.children)]
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

async function mount(versions) {
  const hooks = hookHarness()
  const module = { exports: {} }
  const context = createContext({
    module,
    exports: module.exports,
    __builderHooks: hooks,
    AbortController,
    AbortSignal,
  })
  runInContext(compiled, context, { timeout: 1000 })
  const requests = []
  const restored = []
  const props = {
    id: "saved-theme",
    revision: 7,
    disabled: false,
    text: (key) => key,
    onBusy() {},
    onRestored: (receipt) => restored.push(receipt),
    client: {
      versions: async () => structuredClone(versions),
      createVersion: async () => {},
      restoreVersion: async (...args) => {
        requests.push(args)
        return {
          document: { id: "saved-theme" },
          revision: 8,
          digest: "synthetic-unit-receipt",
        }
      },
    },
  }
  let tree
  const render = () => {
    hooks.begin()
    tree = module.exports.BuilderVersions(props)
    hooks.effects()
    return tree
  }
  const control = (type) =>
    elements(tree).find(
      (element) =>
        element.type === type &&
        (type === "select" || element.props.children === "restoreVersion"),
    )
  render()
  await settle()
  render()
  return {
    requests,
    restored,
    select: () => control("select"),
    restore: () => control("button"),
    choose(value) {
      control("select").props.onChange({ target: { value } })
      render()
    },
    async invokeRestore() {
      // Invoke the action directly to verify its own eligibility check as
      // well as the disabled affordance (for a stale/ineligible selection).
      control("button").props.onClick()
      await settle()
      render()
    },
    dispose: () => hooks.dispose(),
  }
}

const version = (value, restorable) => ({
  version: value,
  revision: 1,
  restorable,
  runtimeAcceptance: "not-evaluated",
})

test("skips a newer legacy publication and restores the first eligible snapshot", async (t) => {
  const ui = await mount([version("2.0.0", false), version("1.0.0", true)])
  t.after(ui.dispose)
  assert.equal(ui.select().props.value, "1.0.0")
  assert.equal(ui.restore().props.disabled, false)
  await ui.invokeRestore()
  assert.equal(ui.requests.length, 1)
  assert.deepEqual(ui.requests[0].slice(0, 3), ["saved-theme", 7, "1.0.0"])
  assert.equal(ui.restored.length, 1)
})

test("legacy-only history has no eligible selection or restore request", async (t) => {
  const ui = await mount([version("2.0.0", false), version("1.0.0", false)])
  t.after(ui.dispose)
  assert.equal(ui.select().props.value, "")
  assert.equal(ui.restore().props.disabled, true)
  await ui.invokeRestore()
  assert.equal(ui.requests.length, 0)
})

test("empty history keeps both the affordance and restore action unavailable", async (t) => {
  const ui = await mount([])
  t.after(ui.dispose)
  assert.equal(ui.select().props.value, "")
  assert.equal(ui.restore().props.disabled, true)
  await ui.invokeRestore()
  assert.equal(ui.requests.length, 0)
})

test("an explicitly stale non-restorable selection is rejected by the action", async (t) => {
  const ui = await mount([version("2.0.0", true), version("1.0.0", false)])
  t.after(ui.dispose)
  ui.choose("1.0.0")
  await ui.invokeRestore()
  assert.equal(ui.requests.length, 0)
  assert.equal(ui.restore().props.disabled, true)
})

test("an unknown selected version cannot issue a restore request", async (t) => {
  const ui = await mount([version("2.0.0", true)])
  t.after(ui.dispose)
  ui.choose("9.0.0")
  await ui.invokeRestore()
  assert.equal(ui.requests.length, 0)
  assert.equal(ui.restore().props.disabled, true)
})

test("normal restorable history retains its original order and restore behavior", async (t) => {
  const ui = await mount([version("2.0.0", true), version("1.0.0", true)])
  t.after(ui.dispose)
  assert.equal(ui.select().props.value, "2.0.0")
  assert.equal(ui.restore().props.disabled, false)
  await ui.invokeRestore()
  assert.equal(ui.requests.length, 1)
  assert.deepEqual(ui.requests[0].slice(0, 3), ["saved-theme", 7, "2.0.0"])
})
