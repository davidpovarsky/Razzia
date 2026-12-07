import assert from "node:assert/strict"
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { test } from "node:test"
import type { APIResponse } from "@playwright/test"
import { fileURLToPath, pathToFileURL } from "node:url"

// These are filesystem/origin guard controls, not authentication or browser proof.
// A byte-identical copy of the original helper runs in its own temporary E2E tree.
const sourceRoot = dirname(fileURLToPath(import.meta.url))
const flags = [
  "TADAZZ_ORDINARY_AUTH_FIXTURE",
  "TADAZZ_P0_AUTH_FIXTURE",
  "TADAZZ_REMOTE_QA",
  "TADAZZ_CLEANUP_TEST_CONFIG",
]
const shapeOnlyToken = `synthetic-shape-only-not-an-authenticated-token-${"x".repeat(48)}`

type Helper = typeof import("./seed-legacy-manager")
interface HelperFixture {
  root: string
  configRoot: string
  helper: Helper
}

async function isolatedHelper(run: (fixture: HelperFixture) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), "tadazz-manager-helper-controls-"))
  const utilityRoot = join(root, "packages/e2e/utils")
  const configRoot = join(root, "packages/e2e/.config")
  const previous = new Map(
    flags.map((key): [string, string | undefined] => [key, process.env[key]]),
  )
  for (const key of flags) {
    Reflect.deleteProperty(process.env, key)
  }
  process.env.TADAZZ_P0_AUTH_FIXTURE = "1"
  mkdirSync(utilityRoot, { recursive: true })
  mkdirSync(configRoot, { mode: 0o700 })
  writeFileSync(join(root, "package.json"), '{"type":"module"}')
  symlinkSync(
    resolve(sourceRoot, "../node_modules"),
    join(root, "node_modules"),
  )
  for (const name of ["seed-legacy-manager.ts", "constants.ts"]) {
    copyFileSync(join(sourceRoot, name), join(utilityRoot, name))
    assert.deepEqual(
      readFileSync(join(utilityRoot, name)),
      readFileSync(join(sourceRoot, name)),
    )
  }

  try {
    const helper = (await import(
      pathToFileURL(join(utilityRoot, "seed-legacy-manager.ts")).href
    )) as Helper
    await run({ root, configRoot, helper })
  } finally {
    for (const key of flags) {
      const value = previous.get(key)

      if (value === undefined) {
        Reflect.deleteProperty(process.env, key)
      } else {
        process.env[key] = value
      }
    }
    rmSync(root, { recursive: true, force: true })
  }
}

interface SyntheticResponseOptions {
  status?: number
  url?: string
  role?: string
  expiresAt?: number
}

function syntheticResponse({
  status = 200,
  url = "http://127.0.0.1:3010/api/auth/manager",
  role = "manager",
  expiresAt = Math.floor(Date.now() / 1000) + 3600,
}: SyntheticResponseOptions = {}): Pick<
  APIResponse,
  "status" | "url" | "json"
> {
  return {
    status: () => status,
    url: () => url,
    json: () => Promise.resolve({ role, token: shapeOnlyToken, expiresAt }),
  }
}

test("seeded legacy manager boundaries reject unrelated or unsafe fixture receipts", async (t) => {
  await t.test(
    "P0 response shape is privately stored and reusable without another login",
    () =>
      isolatedHelper(async ({ configRoot, helper }) => {
        await helper.recordSeededLegacyManagerLogin(syntheticResponse())
        const file = join(configRoot, "legacy-manager-fixture.json")
        const receipt = join(configRoot, "legacy-manager-fixture.receipt.json")
        assert.equal(lstatSync(file).mode & 0o777, 0o600)
        assert.equal(lstatSync(receipt).mode & 0o777, 0o600)
        assert.equal(helper.readSeededLegacyManagerToken(), shapeOnlyToken)
        assert.equal(
          await helper.getLegacyManagerToken({
            post: () => assert.fail("No second login is allowed"),
          }),
          shapeOnlyToken,
        )
        assert.equal(
          readFileSync(receipt, "utf8").includes(shapeOnlyToken),
          false,
        )
      }),
  )
  const rejectedResponses: Array<[string, SyntheticResponseOptions]> = [
    ["HTTP429 is not authentication", { status: 429 }],
    [
      "production origin is refused",
      { url: "https://tadazz.com/api/auth/manager" },
    ],
    [
      "another isolated runtime cannot donate its token",
      { url: "http://localhost:3000/api/auth/manager" },
    ],
    [
      "unrelated session endpoint is refused",
      { url: "http://127.0.0.1:3010/api/auth/session" },
    ],
    [
      "query-bearing endpoint is refused",
      { url: "http://127.0.0.1:3010/api/auth/manager?token=irrelevant" },
    ],
    ["guest role is refused", { role: "guest" }],
    ["expired response is refused", { expiresAt: 0 }],
  ]
  for (const [name, input] of rejectedResponses) {
    await t.test(name, () =>
      isolatedHelper(async ({ configRoot, helper }) => {
        await assert.rejects(
          helper.recordSeededLegacyManagerLogin(syntheticResponse(input)),
        )
        assert.equal(
          existsSync(join(configRoot, "legacy-manager-fixture.json")),
          false,
        )
      }),
    )
  }
  await t.test("both fixture modes cannot be combined", () =>
    isolatedHelper(async ({ helper }) => {
      process.env.TADAZZ_ORDINARY_AUTH_FIXTURE = "1"
      await assert.rejects(
        helper.recordSeededLegacyManagerLogin(syntheticResponse()),
      )
    }),
  )
  await t.test(
    "repeated setup cannot overwrite an existing credential file",
    () =>
      isolatedHelper(async ({ configRoot, helper }) => {
        await helper.recordSeededLegacyManagerLogin(syntheticResponse())
        const original = readFileSync(
          join(configRoot, "legacy-manager-fixture.json"),
        )
        await assert.rejects(
          helper.recordSeededLegacyManagerLogin(syntheticResponse()),
        )
        assert.deepEqual(
          readFileSync(join(configRoot, "legacy-manager-fixture.json")),
          original,
        )
      }),
  )
  const changedReceipts: Array<
    [string, (value: Record<string, unknown>) => Record<string, unknown>]
  > = [
    [
      "read rejects a foreign-origin receipt",
      (value) => ({ ...value, origin: "http://localhost:3000" }),
    ],
    [
      "read rejects an expired receipt",
      (value) => ({ ...value, expiresAt: 0 }),
    ],
    [
      "read rejects a non-manager receipt",
      (value) => ({ ...value, role: "player" }),
    ],
  ]
  for (const [name, change] of changedReceipts) {
    await t.test(name, () =>
      isolatedHelper(async ({ configRoot, helper }) => {
        await helper.recordSeededLegacyManagerLogin(syntheticResponse())
        const file = join(configRoot, "legacy-manager-fixture.json")
        writeFileSync(
          file,
          JSON.stringify(
            change(
              JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>,
            ),
          ),
        )
        assert.throws(() => helper.readSeededLegacyManagerToken())
      }),
    )
  }
  await t.test("read rejects a world-readable file", () =>
    isolatedHelper(async ({ configRoot, helper }) => {
      await helper.recordSeededLegacyManagerLogin(syntheticResponse())
      const file = join(configRoot, "legacy-manager-fixture.json")
      const value = readFileSync(file)
      rmSync(file)
      writeFileSync(file, value, { mode: 0o644 })
      assert.throws(() => helper.readSeededLegacyManagerToken())
    }),
  )
  await t.test("read rejects a symbolic credential path", () =>
    isolatedHelper(async ({ configRoot, helper }) => {
      await helper.recordSeededLegacyManagerLogin(syntheticResponse())
      const file = join(configRoot, "legacy-manager-fixture.json")
      const other = join(configRoot, "other.json")
      copyFileSync(file, other)
      rmSync(file)
      symlinkSync(other, file)
      assert.throws(() => helper.readSeededLegacyManagerToken())
    }),
  )
  await t.test(
    "ordinary setup mode remains independently bound to localhost3000",
    () =>
      isolatedHelper(async ({ helper }) => {
        delete process.env.TADAZZ_P0_AUTH_FIXTURE
        process.env.TADAZZ_ORDINARY_AUTH_FIXTURE = "1"
        await helper.recordSeededLegacyManagerLogin(
          syntheticResponse({ url: "http://localhost:3000/api/auth/manager" }),
        )
        assert.equal(helper.readSeededLegacyManagerToken(), shapeOnlyToken)
      }),
  )
})
