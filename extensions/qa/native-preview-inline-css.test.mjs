import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"
import test from "node:test"
import { build } from "esbuild"
import { nativeThemeInlineCss } from "./native-preview-inline-css.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))

/** @param {string} relative @param {boolean} inline */
function compileStyle(relative, inline = true) {
  const specifier = `${path.join(root, relative)}${inline ? "?inline" : ""}`

  return build({
    absWorkingDir: root,
    stdin: {
      contents: `import style from ${JSON.stringify(specifier)}; globalThis.nativeStyle = style`,
      sourcefile: "native-preview-style-contract.ts",
      resolveDir: root,
      loader: "ts",
    },
    outfile: path.join(root, "extensions/dist/native-style-contract.mjs"),
    write: false,
    bundle: true,
    metafile: true,
    platform: "browser",
    format: "iife",
    logLevel: "silent",
    external: ["/fonts/*", "/tadazz-show/*", "/sounds/*"],
    plugins: [nativeThemeInlineCss(root)],
  })
}

// These independently named real imports exercise the loader, not a copy of
// its registration list. Every expected CSS byte must survive as a JS string.
for (const relative of [
  "extensions/src/presentation/original-themes/original-themes.css",
  "extensions/src/presentation/original-themes/approved-theme.css",
  "extensions/src/presentation/family-mixup/family-mixup.css",
  "extensions/src/presentation/tadazz-v4/celebration-stage.css",
  "extensions/src/presentation/tadazz-v4/native-portrait.css",
  "extensions/src/presentation/tadazz-v4/catalogue-stage-art.css",
  "extensions/src/presentation/celebrations/occasion-gameplay.css",
  "extensions/src/presentation/celebrations/big12-scene.css",
  "extensions/src/presentation/celebrations/big12-redesign.css",
  "extensions/src/presentation/celebrations/big12-star-list.css",
  "extensions/src/presentation/school-files/school-files.css",
]) {
  test(`real inline CSS is preserved: ${relative}`, async () => {
    const result = await compileStyle(relative)
    const javascript = result.outputFiles.find((file) =>
      file.path.endsWith(".mjs"),
    )
    assert(javascript)
    /** @type {{ nativeStyle?: unknown }} */
    const observed = {}
    runInNewContext(javascript.text, observed, { timeout: 1000 })
    assert.equal(typeof observed.nativeStyle, "string")
    assert.equal(
      observed.nativeStyle,
      await readFile(path.join(root, relative), "utf8"),
    )
    const inputs = Object.keys(result.metafile.inputs).map((name) =>
      name.replaceAll("\\", "/"),
    )
    assert(inputs.includes(relative))
    assert.equal(
      inputs.some((name) => name.includes(".css?inline")),
      false,
    )
    assert.equal(
      result.outputFiles.some((file) => file.path.endsWith(".css")),
      false,
    )
  })
}

test("an unregistered inline stylesheet fails before empty-object admission", async () => {
  await assert.rejects(
    compileStyle("extensions/src/presentation/tadazz-v4/source-layout.css"),
    /Unregistered native preview inline stylesheet/u,
  )
})

test("ordinary stylesheet imports keep the original CSS output behavior", async () => {
  const result = await compileStyle(
    "extensions/src/presentation/tadazz-v4/source-layout.css",
    false,
  )
  const css = result.outputFiles.find((file) => file.path.endsWith(".css"))
  assert(css)
  assert(css.text.includes(".tzv4-"))
})
