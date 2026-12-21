import assert from "node:assert/strict"
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import {
  createFixtureLocaleResources,
  prepareAllFixtureLocales,
  writeFixtureLocales,
} from "./fixture-locales.mjs"

const locales = ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]
const namespaces = ["extensions", "common", "quizz", "errors"]
const destinations = [
  "extensions/qa/catalog-inventory-20261204/picker-fixture",
  "extensions/qa/rich-media-picker-20261203",
  "extensions/qa/catalog-admission-20261204",
]

async function fixture(context) {
  const root = await mkdtemp(path.join(tmpdir(), "tadazz-locale-source-"))

  context.after(() => rm(root, { recursive: true, force: true }))

  const expected = {}

  for (const [localeIndex, locale] of locales.entries()) {
    expected[locale] = {}

    for (const [namespaceIndex, namespace] of namespaces.entries()) {
      const source =
        namespace === "extensions"
          ? path.join(root, "extensions/src/locales", locale, "extensions.json")
          : path.join(
              root,
              "packages/web/src/locales",
              locale,
              `${namespace}.json`,
            )
      const value = {
        identity: `${locale}:${namespace}`,
        nested: [localeIndex, { namespaceIndex }],
        text: "עברית",
      }

      expected[locale][namespace] = value
      await mkdir(path.dirname(source), { recursive: true })
      await writeFile(source, JSON.stringify(value))
    }
  }

  for (const directory of destinations) {
    await mkdir(path.join(root, directory), { recursive: true })
  }

  return { root, expected }
}

test("preserves all nine locales, four namespaces and nested array values", async (context) => {
  const { root, expected } = await fixture(context)
  const actual = await createFixtureLocaleResources(root)

  assert.deepEqual(Object.keys(actual), locales)

  for (const locale of locales) {
    assert.deepEqual(Object.keys(actual[locale]), namespaces)
  }

  assert.deepEqual(actual, expected)
})

test("writes all three existing relative output paths with identical ordered bytes", async (context) => {
  const { root, expected } = await fixture(context)

  await prepareAllFixtureLocales(root)

  for (const directory of destinations) {
    assert.equal(
      await readFile(
        path.join(root, directory, "fixture-locales.json"),
        "utf8",
      ),
      JSON.stringify(expected),
    )
  }
})

test("single-browser generation returns the same resources it writes", async (context) => {
  const { root, expected } = await fixture(context)
  const directory = path.join(root, destinations[0])
  const actual = await writeFixtureLocales(root, directory)

  assert.deepEqual(actual, expected)
  assert.equal(
    await readFile(path.join(directory, "fixture-locales.json"), "utf8"),
    JSON.stringify(expected),
  )
})

test("repeat preparation is byte deterministic", async (context) => {
  const { root } = await fixture(context)

  await prepareAllFixtureLocales(root)

  const before = await Promise.all(
    destinations.map((directory) =>
      readFile(path.join(root, directory, "fixture-locales.json")),
    ),
  )

  await prepareAllFixtureLocales(root)

  const after = await Promise.all(
    destinations.map((directory) =>
      readFile(path.join(root, directory, "fixture-locales.json")),
    ),
  )

  assert.deepEqual(after, before)
})

test("missing required namespace fails before any output is written", async (context) => {
  const { root } = await fixture(context)

  await unlink(path.join(root, "packages/web/src/locales/vi/errors.json"))
  await assert.rejects(prepareAllFixtureLocales(root), { code: "ENOENT" })

  for (const directory of destinations) {
    await assert.rejects(
      readFile(path.join(root, directory, "fixture-locales.json")),
      { code: "ENOENT" },
    )
  }
})

test("invalid source JSON fails before any output is written", async (context) => {
  const { root } = await fixture(context)

  await writeFile(
    path.join(root, "extensions/src/locales/en/extensions.json"),
    "{",
  )
  await assert.rejects(prepareAllFixtureLocales(root), SyntaxError)

  for (const directory of destinations) {
    await assert.rejects(
      readFile(path.join(root, directory, "fixture-locales.json")),
      { code: "ENOENT" },
    )
  }
})
