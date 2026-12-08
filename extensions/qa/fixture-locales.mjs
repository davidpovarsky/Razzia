import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const FIXTURE_LOCALE_DIRECTORIES = [
  "extensions/qa/catalog-inventory-20261204/picker-fixture",
  "extensions/qa/rich-media-picker-20261203",
  "extensions/qa/catalog-admission-20261204",
]

/** The original picker producers' ordered nine-locale/four-namespace recipe. */
export async function createFixtureLocaleResources(root) {
  const resources = {}
  for (const locale of ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
    resources[locale] = {
      extensions: JSON.parse(
        await readFile(
          path.join(root, "extensions/src/locales", locale, "extensions.json"),
          "utf8",
        ),
      ),
    }
    for (const ns of ["common", "quizz", "errors"]) {
      resources[locale][ns] = JSON.parse(
        await readFile(
          path.join(root, "packages/web/src/locales", locale, `${ns}.json`),
          "utf8",
        ),
      )
    }
  }

  return resources
}

export async function writeFixtureLocales(root, directory) {
  const resources = await createFixtureLocaleResources(root)

  await writeFile(
    path.join(directory, "fixture-locales.json"),
    JSON.stringify(resources),
  )

  return resources
}

export async function prepareAllFixtureLocales(root) {
  const resources = await createFixtureLocaleResources(root)
  const bytes = JSON.stringify(resources)

  for (const directory of FIXTURE_LOCALE_DIRECTORIES) {
    await writeFile(path.join(root, directory, "fixture-locales.json"), bytes)
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  )

  await prepareAllFixtureLocales(root)
}
