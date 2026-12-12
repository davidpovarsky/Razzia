import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { dirname, resolve, join } from "node:path"
import { readFile, writeFile, mkdir, access } from "node:fs/promises"
import { createServer } from "node:http"
import { createHash } from "node:crypto"

const qa = dirname(fileURLToPath(import.meta.url))
const source = resolve(qa, "../../..")
const dependencies = "/mnt/development/projects/tadazz-calm-interims-20261203"
const dependenciesRequire = createRequire(
  join(dependencies, "packages/web/package.json"),
)
const { build } = createRequire(join(dependencies, "extensions/package.json"))(
  "esbuild",
)
const { chromium } = createRequire(
  join(dependencies, "extensions/package.json"),
)("@playwright/test")
const evidence = resolve(source, ".wave-evidence/inheritance-i18n/browser")
await mkdir(evidence, { recursive: true })
const locales = ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]
const component =
  "packages/web/src/features/quizz/components/studio/theme-scope-controls.tsx"
const files = [
  component,
  ...locales.map(
    (locale) => `extensions/src/locales/${locale}/extensions.json`,
  ),
]
const hashes = await Promise.all(
  files.map(async (path) => ({
    path,
    sha256: createHash("sha256")
      .update(await readFile(join(source, path)))
      .digest("hex"),
  })),
)
const dictionaries = Object.fromEntries(
  await Promise.all(
    locales.map(async (locale) => [
      locale,
      JSON.parse(
        await readFile(
          join(source, "extensions/src/locales", locale, "extensions.json"),
          "utf8",
        ),
      ),
    ]),
  ),
)
const js = JSON.stringify
const aliases = {
  "@razzia/extensions/presentation": `export {themeSlotForSceneKind} from ${js(join(source, "extensions/src/presentation/show-themes/scene.ts"))};`,
  "@razzia/extensions/core": `export {createDefaultShowTheme,savedThemeScope,updateScopedTheme,resetThemeSection} from ${js(join(source, "extensions/src/core/show-themes/selection.ts"))};export {resolveShowTheme} from ${js(join(source, "extensions/src/core/show-themes/resolve.ts"))};export {showThemeText} from ${js(join(source, "extensions/src/core/show-themes/definition.ts"))};`,

  "@razzia/web/features/quizz/contexts/quizz-editor-context": `import {useState} from 'react';export function useQuizzEditor(){const [extras,setExtras]=useState({perQuestion:{synthetic:{}}});window.__extras=extras;return {extras,setExtras,currentQuestionId:'synthetic'}}`,
  "./studio-editor-context": `import {createDefaultShowTheme} from ${js(join(source, "extensions/src/core/show-themes/selection.ts"))};export function useStudioEditor(){return {defaults:{showTheme:createDefaultShowTheme()},selectedTimelineItem:null,scenes:{},updateSceneConfig(){throw new Error('Unexpected scene write')}}}`,
  "./installed-theme-catalog": `import {createShowThemeRegistry} from ${js(join(source, "extensions/src/core/show-themes/registry.ts"))};const registry=createShowThemeRegistry();export function useInstalledThemeCatalog(){return registry}`,
  "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary":
    "export default function MediaLibrary(){return null}",
  "./theme-audio-options": "export function ThemeAudioOptions(){return null}",
  "./sound-pack-editor-model": "export function sceneSoundEvents(){return []}",
  "./background-fill-controls":
    "export function BackgroundFillControls(){return null}",
  "./background-treatment-controls":
    "export function BackgroundTreatmentControls(){return null}",
}
async function moduleFile(base) {
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    try {
      await access(candidate)

      return candidate
    } catch {
      // Continue with the next candidate after a failed access.
    }
  }
  throw new Error(`Missing module ${base}`)
}
const plugin = {
  name: "synthetic-editor-context-only",
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, async (args) => {
      if (Object.hasOwn(aliases, args.path)) {
        return { path: args.path, namespace: "fixture-context" }
      }

      if (args.path.startsWith("@razzia/extensions/")) {
        return {
          path: await moduleFile(
            join(
              source,
              "extensions/src",
              args.path.slice("@razzia/extensions/".length),
            ),
          ),
        }
      }

      if (args.path.startsWith("@razzia/web/")) {
        return {
          path: await moduleFile(
            join(
              source,
              "packages/web/src",
              args.path.slice("@razzia/web/".length),
            ),
          ),
        }
      }

      if (!args.path.startsWith(".") && !args.path.startsWith("/")) {
        if (/^react(?:-dom)?(?:\/.*)?$/.test(args.path)) {
          return { path: dependenciesRequire.resolve(args.path) }
        }

        if (args.importer.startsWith("/")) {
          try {
            return { path: createRequire(args.importer).resolve(args.path) }
          } catch {
            // Continue to the original dependency fallback after resolution fails.
          }
        }

        return { path: dependenciesRequire.resolve(args.path) }
      }
    })
    builder.onLoad({ filter: /.*/, namespace: "fixture-context" }, (args) => ({
      contents: aliases[args.path],
      loader: "tsx",
      resolveDir: source,
    }))
  },
}
const entry = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {createInstance} from 'i18next';
import {I18nextProvider,initReactI18next} from 'react-i18next';
import {ThemeScopeControls} from ${js(join(source, component))};
const dictionaries=${js(dictionaries)};
const locale=new URLSearchParams(location.search).get('locale')??'en';
const i18n=createInstance();
i18n.use(initReactI18next).init({lng:locale,fallbackLng:'en',defaultNS:'extensions',resources:Object.fromEntries(Object.entries(dictionaries).map(([language,value])=>[language,{extensions:value}])),interpolation:{escapeValue:false}}).then(()=>{
 document.documentElement.lang=locale;document.documentElement.dir=i18n.dir();
 createRoot(document.getElementById('root')).render(<I18nextProvider i18n={i18n}><ThemeScopeControls section="background" /></I18nextProvider>);
});
`
await build({
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  plugins: [plugin],
  logLevel: "silent",
  stdin: { contents: entry, loader: "tsx", resolveDir: source },
  outfile: join(evidence, "fixture.js"),
})
const bundle = await readFile(join(evidence, "fixture.js"))
const html = `<!doctype html><meta charset="utf-8"><style>html{font:16px system-ui;color:#132033;background:#fff}body{margin:20px}#root{max-width:540px}button{font:inherit;color:inherit;background:#fff;border:1px solid #a2aabb;padding:8px;margin:4px 0;min-width:100px}button:focus-visible,[role=option]:focus-visible{outline:3px solid #3859ba}[role=listbox]{color:#132033;background:#fff;border:2px solid #3859ba;padding:8px}[role=option]{padding:8px;cursor:pointer}[role=option][data-highlighted]{background:#e5eaff}svg{width:16px;height:16px}label{display:block;margin-top:16px}p{line-height:1.5}</style><main id="root"></main><script src="/fixture.js"></script>`
let server = undefined,
  browser = undefined
const errors = [],
  blocked = [],
  checks = []
let success = false
const assert = (pass, message) => {
  if (!pass) {
    throw new Error(message)
  }
}

try {
  server = createServer((request, response) => {
    response.setHeader(
      "content-type",
      request.url === "/fixture.js" ? "text/javascript" : "text/html",
    )
    response.end(request.url === "/fixture.js" ? bundle : html)
  })
  await new Promise((resolveListening) => {
    server.listen(0, "127.0.0.1", resolveListening)
  })
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({ viewport: { width: 720, height: 900 } })
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.route("**/*", (route) => {
    if (route.request().url().startsWith(`${origin}/`)) {
      return route.continue()
    }

    blocked.push(route.request().url())

    return route.abort()
  })
  for (const locale of locales) {
    await page.goto(`${origin}/?locale=${locale}`, {
      waitUntil: "networkidle",
    })
    const expected = dictionaries[locale].themes.designInheritance
    const trigger = page.getByTestId("studio-card-inheritance")
    await trigger.waitFor({ state: "visible" })
    assert(
      (await trigger.getAttribute("aria-label")) === expected.label,
      `${locale} accessible name`,
    )
    assert(
      (await trigger.innerText()).trim() === expected.themeDefault,
      `${locale} initial label`,
    )
    assert(
      (await page
        .locator("label")
        .filter({ hasText: expected.label })
        .count()) === 1,
      `${locale} visible label`,
    )

    if (locale !== "en") {
      assert(
        expected.label !== dictionaries.en.themes.designInheritance.label,
        `${locale} English fallback`,
      )
    }

    await trigger.focus()
    await trigger.press("Space")
    const list = page.getByRole("listbox")
    await list.waitFor()
    const optionLabels = await page.getByRole("option").allTextContents()
    assert(
      JSON.stringify(optionLabels.map((v) => v.trim())) ===
        JSON.stringify([
          expected.themeDefault,
          expected.inherited,
          expected.extended,
          expected.independent,
        ]),
      `${locale} options`,
    )
    const direction = await list.evaluate(
      (element) => getComputedStyle(element).direction,
    )
    assert(
      direction === (locale === "he" ? "rtl" : "ltr"),
      `${locale} direction`,
    )
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")
    await list.waitFor({ state: "hidden" })
    await page.waitForFunction(
      (expectedLabel) =>
        document
          .querySelector('[data-testid="studio-card-inheritance"]')
          .textContent.trim() === expectedLabel,
      expected.independent,
    )
    await page
      .getByText(expected.independentHelp, { exact: true })
      .waitFor({ state: "visible" })
    const state = await page.evaluate(() => window.__extras)
    assert(
      JSON.stringify(state).includes('"inheritance":"independent"'),
      `${locale} keyboard mutation`,
    )
    assert(
      await trigger.evaluate((element) => document.activeElement === element),
      `${locale} focus restoration`,
    )
    await page.screenshot({
      path: join(evidence, `${locale}-independent.png`),
    })
    await trigger.press("Enter")
    await list.waitFor()
    await page.keyboard.press("Home")
    await page.keyboard.press("Enter")
    await list.waitFor({ state: "hidden" })
    await page.waitForFunction(
      (expectedLabel) =>
        document
          .querySelector('[data-testid="studio-card-inheritance"]')
          .textContent.trim() === expectedLabel,
      expected.themeDefault,
    )
    assert(
      (await page
        .getByText(expected.independentHelp, { exact: true })
        .count()) === 0,
      `${locale} reset description`,
    )
    assert(
      !(await page.evaluate(() => JSON.stringify(window.__extras))).includes(
        '"inheritance":"independent"',
      ),
      `${locale} reset mutation`,
    )
    checks.push({
      locale,
      passed: true,
      direction,
      accessibleName: expected.label,
      options: optionLabels,
      keyboard: "Space → End → Enter; Enter → Home → Enter",
      focusRestored: true,
      realScopeMutationAndReset: true,
    })
  }
  assert(
    errors.length === 0 && blocked.length === 0,
    "Unexpected browser or external request failure",
  )
  success = true
} catch (error) {
  errors.push(String(error?.stack ?? error))
} finally {
  await browser?.close()

  if (server) {
    await new Promise((resolveClosed) => {
      server.close(resolveClosed)
    })
  }

  const checkedFiles = await Promise.all(
    hashes.map(async (fileRecord) => ({
      ...fileRecord,
      unchanged:
        fileRecord.sha256 ===
        createHash("sha256")
          .update(await readFile(join(source, fileRecord.path)))
          .digest("hex"),
    })),
  )

  if (checkedFiles.some((item) => !item.unchanged)) {
    success = false
    errors.push("Source changed during run")
  }

  await writeFile(
    join(evidence, "result.json"),
    JSON.stringify(
      {
        success,
        checks,
        errors,
        blocked,
        source: checkedFiles,
        scope:
          "Actual ThemeScopeControls, StudioSelect/Radix, core theme inheritance and i18next dictionaries with synthetic editor state. Unrelated media/audio/fill controls are omitted. DOM/keyboard/locale proof; fixture CSS is not product styling or complete editor/customer acceptance.",
      },
      null,
      2,
    ),
  )
}

console.log(
  JSON.stringify({ success, locales: checks.length, errors, evidence }),
)

if (!success) {
  process.exitCode = 1
}
