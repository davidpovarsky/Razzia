// Dedicated CI adapter. No application import occurs before host admission.
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  watch,
  writeFileSync,
} from "node:fs"
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const imageRoot = "/cleanup"
const evidence = "/evidence"
const workspace = join(evidence, "workspace")
const manifestName =
  "extensions/src/core/show-library/application-preview-build.json"
const outputName = "extensions/dist/application-preview"
const reportName =
  "docs/extensions/qa-evidence/unified-site-20261110/browser-results.json"
const caseName = "ready-made-games-return.spec.ts"
const [operation, candidate, nonce] = process.argv.slice(2)
const hash = (value) => createHash("sha256").update(value).digest("hex")
const require = (condition, message) => {
  if (!condition) {
    if (message === "Application or browser descendants remain") {
      process.exit(76)
    }

    if (
      message === "Copied source graph changed during qualification" ||
      message === "Non-manifest source changed"
    ) {
      process.exit(77)
    }

    throw new Error(message)
  }
}
require(process.argv.length === 5 &&
  ["refresh", "browser"].includes(
    operation,
  ), "Exact reviewed operation required")
require(/^[0-9a-f]{40}$/u.test(candidate) &&
  /^[0-9a-f]{32}$/u.test(nonce), "Invalid source or attempt identity")
require(process.getuid() !== 0 &&
  process.versions.node.split(".")[0] ===
    "26", "Original ordinary-user Node26 required")
process.umask(0o077)
const blobHash = (data) =>
  createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex")
const workerHash = hash(readFileSync(fileURLToPath(import.meta.url)))
const grantPath = join(evidence, "admission.json")

await new Promise((done, reject) => {
  let closed = false
  const finish = (error) => {
    if (closed) {
      return
    }

    closed = true
    watcher.close()
    clearTimeout(deadline)

    if (error) {
      reject(error)
    } else {
      done()
    }
  }
  const inspect = () => {
    if (!existsSync(grantPath)) {
      return
    }

    try {
      const info = lstatSync(grantPath)
      require(info.isFile() &&
        !info.isSymbolicLink() &&
        info.size <= 65536, "Admission file shape")
      const grant = JSON.parse(readFileSync(grantPath, "utf8"))
      require(grant.schema === "ready-made-return-admission-v1" &&
        grant.operation === operation &&
        grant.candidate === candidate &&
        grant.nonce === nonce &&
        grant.workerSha256 === workerHash &&
        /^[0-9a-f]{64}$/u.test(grant.containerId), "Admission binding mismatch")
      finish()
    } catch (error) {
      finish(error)
    }
  }
  const watcher = watch(evidence, inspect)
  const deadline = setTimeout(
    () => finish(new Error("Fresh host admission missing")),
    30000,
  )
  inspect()
})

const excludedSourceDirectory = new Set([
  "node_modules",
  "dist",
  ".site-test-config",
  ".config",
  "work",
  "test-results",
])
function inventory(root, sourceOnly) {
  const rows = []
  let bytes = 0
  let entries = 0
  function visit(directory) {
    for (const item of readdirSync(directory, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      entries += 1
      require(entries <= 250000, "Workspace entry limit")

      if (sourceOnly && excludedSourceDirectory.has(item.name)) {
        continue
      }

      const path = join(directory, item.name)
      const name = relative(root, path).split(sep).join("/")
      const info = lstatSync(path)

      if (info.isSymbolicLink()) {
        const target = readlinkSync(path)
        const physical = realpathSync(path)
        require(!target.startsWith("/") &&
          (physical === root ||
            physical.startsWith(`${root}${sep}`)), "External workspace symlink")
        rows.push({
          path: name,
          link: target,
          mode: "120000",
          gitBlob: blobHash(Buffer.from(target)),
        })
      } else if (info.isDirectory()) {
        visit(path)
      } else {
        require(info.isFile(), "Only regular workspace files and internal links are admitted")
        bytes += info.size
        require(bytes <= 4 * 1024 ** 3, "Owned workspace byte limit")
        const data = sourceOnly ? readFileSync(path) : null
        rows.push({
          path: name,
          bytes: info.size,
          mode: info.mode & 0o111 ? "100755" : "100644",
          sha256: data === null ? null : hash(data),
          gitBlob: data === null ? null : blobHash(data),
        })
      }
    }
  }
  visit(root)

  return { bytes, entries, rows }
}
const imageInventory = inventory(imageRoot, false)
require(imageInventory.bytes <= 2 * 1024 ** 3 &&
  !existsSync(workspace), "Fresh bounded workspace required")
const originalSources = inventory(imageRoot, true)
cpSync(imageRoot, workspace, {
  recursive: true,
  dereference: false,
  verbatimSymlinks: true,
  errorOnExist: true,
  force: false,
})
const copiedSources = inventory(workspace, true)
require(JSON.stringify(copiedSources.rows) ===
  JSON.stringify(originalSources.rows), "Copied source graph changed")
const oldManifest = readFileSync(join(workspace, manifestName))
writeFileSync(join(evidence, "committed-manifest.json"), oldManifest, {
  flag: "wx",
  mode: 0o600,
})
writeFileSync(
  join(evidence, "source-before.json"),
  `${JSON.stringify(copiedSources, null, 2)}\n`,
  { flag: "wx", mode: 0o600 },
)
const env = {
  PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  HOME: "/tmp",
  TMPDIR: "/tmp",
  CI: "true",
  LANG: "C.UTF-8",
  PLAYWRIGHT_BROWSERS_PATH: "/opt/playwright",
  CONFIG_PATH: join(workspace, "extensions/.site-test-config"),
  TADAZZ_TEST_NODE: process.execPath,
}
const commands = []
function run(name, args, { cwd, seconds, executable = process.execPath }) {
  const result = spawnSync(executable, args, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 8 * 1024 ** 2,
    timeout: seconds * 1000,
    killSignal: "SIGKILL",
    windowsHide: true,
  })
  for (const [suffix, value] of [
    ["stdout", result.stdout ?? ""],
    ["stderr", result.stderr ?? ""],
  ]) {
    writeFileSync(join(evidence, `${name}-${suffix}.log`), value, {
      flag: "wx",
      mode: 0o600,
    })
  }
  const row = {
    name,
    argv: [executable, ...args],
    cwd: relative(workspace, cwd),
    exit: result.status,
    signal: result.signal,
    errorCode: result.error?.code ?? null,
  }
  commands.push(row)
  writeFileSync(
    join(evidence, `${name}-command.json`),
    `${JSON.stringify(row, null, 2)}\n`,
    { flag: "wx", mode: 0o600 },
  )

  // Fixed stage codes only. Command output stays in the sealed evidence.
  if (result.error || result.signal !== null || result.status !== 0) {
    if (name === "discovery") {
      // Publish only a fixed category. Never forward worker output to CI.
      const reason = [result.error?.code, result.stderr, result.stdout].join(
        "\n",
      )
      const categories = [
        [/EACCES|permission denied/iu, 80],
        [/EROFS|read-only file system/iu, 81],
        [/userInfo|getpwuid|uv_os_get_passwd/iu, 82],
        [/MODULE_NOT_FOUND|Cannot find (?:package|module)/iu, 83],
        [/ENOENT|no such file/iu, 84],
        [/EAI_AGAIN|ENETUNREACH|ENOTFOUND/iu, 85],
        [/ERR_PNPM/iu, 86],
        [/No tests found/iu, 87],
        [/ETIMEDOUT/iu, 88],
        [/not permitted|EPERM/iu, 89],
      ]

      for (const [pattern, status] of categories) {
        if (pattern.test(reason)) {
          process.exit(status)
        }
      }
    }

    const code = {
      "renderer-generate": 70,
      "renderer-verify": 71,
      discovery: 72,
      "discovery-verify": 73,
      browser: 74,
    }[name]
    // All command output and the command record have been flushed synchronously.
    // An uncaught exception would replace the phase-specific status with 1.
    process.exit(code ?? 75)
  }

  require(!result.error &&
    result.signal === null &&
    result.status === 0, `Original command failed: ${name}`)
  inventory(workspace, false)

  return result.stdout
}
function captureBundle(name) {
  const directory = join(evidence, name)
  mkdirSync(directory, { mode: 0o700 })
  const rows = {}
  for (const filename of [
    "renderer.mjs",
    "renderer.css",
    "artifact.json",
    "registry.json",
    "verification.json",
    "application-preview-build.json",
  ]) {
    const source = join(
      workspace,
      filename === "application-preview-build.json"
        ? manifestName
        : `${outputName}/${filename}`,
    )
    const data = readFileSync(source)
    const limits = {
      "renderer.mjs": 16,
      "renderer.css": 16,
      "artifact.json": 8,
      "registry.json": 8,
      "verification.json": 2,
      "application-preview-build.json": 2,
    }
    require(data.length > 0 &&
      data.length <=
        limits[filename] * 1024 ** 2, "Preview bundle member bound")
    writeFileSync(join(directory, filename), data, { flag: "wx", mode: 0o600 })
    rows[filename] = { bytes: data.length, sha256: hash(data) }
  }

  return rows
}
const builder = ["extensions/qa/build-application-preview.mjs"]
let generation = null

if (operation === "refresh") {
  run("renderer-generate", builder, { cwd: workspace, seconds: 600 })
  generation = captureBundle("generated")
}

run("renderer-verify", [...builder, "--verify-manifest"], {
  cwd: workspace,
  seconds: 600,
})
const verified = captureBundle("verified")

if (generation) {
  for (const name of [
    "renderer.mjs",
    "renderer.css",
    "artifact.json",
    "registry.json",
    "application-preview-build.json",
  ]) {
    require(JSON.stringify(generation[name]) ===
      JSON.stringify(
        verified[name],
      ), "Generated renderer did not independently reproduce")
  }
}

const newManifest = readFileSync(join(workspace, manifestName))

if (operation === "browser") {
  require(newManifest.equals(oldManifest), "Committed manifest changed")
}

if (operation === "browser") {
  // Use the frozen local CLI. The offline worker cannot resolve packages.
  const args = [
    "node_modules/@playwright/test/cli.js",
    "test",
    "--config=site.playwright.config.ts",
    caseName,
    "--project=edge-chromium",
  ]
  run("discovery", [...args, "--list"], {
    cwd: join(workspace, "extensions"),
    seconds: 60,
  })
  run(
    "discovery-verify",
    ["-B", "scripts/qa/ci_ready_made_return.py", "verify-discovery"],
    { cwd: workspace, seconds: 30, executable: "/usr/bin/python3" },
  )
  run("browser", args, {
    cwd: join(workspace, "extensions"),
    seconds: 420,
  })
  const report = readFileSync(join(workspace, reportName))
  require(report.length > 0 &&
    report.length <= 8 * 1024 ** 2, "Original browser report bound")
  writeFileSync(join(evidence, "playwright-report.json"), report, {
    flag: "wx",
    mode: 0o600,
  })
}

const sourceAfter = inventory(workspace, true)
const permitted = (rows) =>
  rows.filter(
    (row) =>
      row.path !== manifestName &&
      !row.path.startsWith(
        "docs/extensions/qa-evidence/unified-site-20261110/",
      ),
  )
require(JSON.stringify(permitted(sourceAfter.rows)) ===
  JSON.stringify(permitted(copiedSources.rows)), "Non-manifest source changed")
const otherProcesses = readdirSync("/proc")
  .filter((name) => /^[0-9]+$/u.test(name))
  .map(Number)
  .filter((pid) => pid !== 1 && pid !== process.pid)
require(otherProcesses.length ===
  0, "Application or browser descendants remain")
writeFileSync(
  join(evidence, "worker-result.json"),
  `${JSON.stringify(
    {
      schema: "ready-made-return-worker-v1",
      operation,
      candidate,
      nonce,
      status:
        operation === "refresh"
          ? "REFRESH_PRODUCED_NOT_ADOPTED"
          : "BROWSER_COMPLETED_PENDING_HOST_VERIFICATION",
      oldManifestSha256: hash(oldManifest),
      newManifestSha256: hash(newManifest),
      sourceRows: copiedSources.rows.length,
      sourceAfterRows: sourceAfter.rows.length,
      commands,
      generation,
      verified,
      otherProcesses,
      workerPid: process.pid,
      productionAcceptance: false,
    },
    null,
    2,
  )}\n`,
  { flag: "wx", mode: 0o600 },
)
