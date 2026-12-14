import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const SPEC_PATH =
  "extensions/qa/fixture-type-context/legacy-factory-2fa.source.json"
const ORIGINAL_SHA =
  "a0a5fb2b99a8efffa40d08edb816bc457db3262e70e652260ede00bbb6b21367"
const PROJECTION_SHA =
  "3041ea7809ea594ed379aeb7897ae0e9372c71150308d29b1dbce7ea6608c5d2"
const IMPORTS = [
  ['"../show-authoring-schema"', '"../../src/core/show-authoring-schema"'],
  [
    '"./celebration-game-content.json"',
    '"../../src/core/show-library/celebration-game-content.json"',
  ],
  [
    '"./public-demo-authoring"',
    '"../../src/core/show-library/public-demo-authoring"',
  ],
  ['"./celebration-media"', '"../../src/core/show-library/celebration-media"'],
  [
    '"../show-themes/celebration-cover-art"',
    '"../../src/core/show-themes/celebration-cover-art"',
  ],
]

// These are new helper limits. The reviewed outer runner must independently
// enforce its memory, CPU, PID, network, read-only mount, and physical closures.
export const LIMITS = Object.freeze({
  wallMs: 165000,
  commandMs: 90000,
  stopMs: 1000,
  closeMs: 4000,
  commandStdout: 4 * 1024 * 1024,
  commandStderr: 1024 * 1024,
  inputFiles: 4096,
  inputBytes: 256 * 1024 * 1024,
  fileBytes: 16 * 1024 * 1024,
  outputFiles: 2048,
  outputBytes: 64 * 1024 * 1024,
  facadeBytes: 4 * 1024 * 1024,
  metadataBytes: 8 * 1024 * 1024,
})

const TYPE_CONTRACT = `type Original = typeof import("./legacy-factory-2fa.ts")
type Facade = typeof import("@qa/legacy-factory-generated")
type ExpectedKeys = "celebrationGames" | "celebrationGame" | "celebrationShow"
type Assert<T extends true> = T
type EqualKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A] ? true : false
  : false
export type ExactOriginalKeys = Assert<
  [keyof Original] extends [ExpectedKeys]
    ? [ExpectedKeys] extends [keyof Original] ? true : false
    : false
>
export type SameExportKeys = Assert<EqualKeys<Original, Facade>>
export type OriginalAssignableToFacade = Assert<Original extends Facade ? true : false>
export type FacadeAssignableToOriginal = Assert<Facade extends Original ? true : false>
`

export function requireCondition(value, code) {
  if (!value) {
    throw new Error(code)
  }
}

export function bytePin(bytes) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, "utf8")

  return {
    bytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
    gitBlob: createHash("sha1")
      .update(`blob ${buffer.length}\0`)
      .update(buffer)
      .digest("hex"),
  }
}

export function assertPin(actual, expected) {
  requireCondition(actual.bytes === expected.bytes, "INPUT_BYTE_DRIFT")
  requireCondition(actual.sha256 === expected.sha256, "INPUT_HASH_DRIFT")

  if (expected.gitBlob) {
    requireCondition(
      actual.gitBlob === expected.gitBlob,
      "INPUT_GIT_BLOB_DRIFT",
    )
  }
}

export function reconstructProjection(spec) {
  const original = spec.original.completeUtf8
  requireCondition(
    bytePin(original).sha256 === ORIGINAL_SHA,
    "ORIGINAL_SOURCE_DRIFT",
  )
  assertPin(bytePin(original), spec.original.pin)
  requireCondition(
    spec.projection.operations.length === IMPORTS.length,
    "IMPORT_COUNT_DRIFT",
  )
  let projected = original
  for (const [index, [before, after]] of IMPORTS.entries()) {
    const operation = spec.projection.operations[index]
    requireCondition(
      operation.original === before && operation.projected === after,
      "IMPORT_BINDING_DRIFT",
    )
    requireCondition(projected.split(before).length === 2, "IMPORT_NOT_UNIQUE")
    projected = projected.replace(before, after)
  }
  requireCondition(
    bytePin(projected).sha256 === PROJECTION_SHA,
    "PROJECTION_SOURCE_DRIFT",
  )
  assertPin(bytePin(projected), spec.projection.pin)
  let recovered = projected
  for (const [before, after] of [...IMPORTS].reverse()) {
    requireCondition(
      recovered.split(after).length === 2,
      "INVERSE_IMPORT_NOT_UNIQUE",
    )
    recovered = recovered.replace(after, before)
  }
  requireCondition(recovered === original, "ORIGINAL_ROUNDTRIP_FAILED")

  return projected
}

function contained(root, target) {
  const relative = path.relative(root, target)

  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  )
}

function stableIdentity(stat) {
  return Object.fromEntries(
    [
      "dev",
      "ino",
      "mode",
      "uid",
      "gid",
      "nlink",
      "size",
      "mtimeNs",
      "ctimeNs",
    ].map((name) => [name, stat[name].toString()]),
  )
}

function same(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function owns(stat) {
  return typeof process.getuid !== "function" || stat.uid === process.getuid()
}

function privateMode(stat, mode) {
  return process.platform === "win32" || (stat.mode & 0o777) === mode
}

function safeRelative(value) {
  requireCondition(
    typeof value === "string" && value.length < 1024,
    "INVALID_RELATIVE_PATH",
  )
  requireCondition(
    !path.isAbsolute(value) && !value.includes("\\") && !value.includes("\0"),
    "INVALID_RELATIVE_PATH",
  )
  requireCondition(
    value.split("/").every((part) => part && part !== "." && part !== ".."),
    "INVALID_RELATIVE_PATH",
  )

  return value
}

function readRegular(filename, options = {}) {
  const maximum = options.maximum ?? LIMITS.fileBytes
  const canonical = fs.realpathSync(filename)

  if (options.roots) {
    requireCondition(
      options.roots.some((root) => contained(root, canonical)),
      "INPUT_OUTSIDE_ADMITTED_ROOTS",
    )
  }

  const fd = fs.openSync(
    canonical,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  )

  try {
    const before = fs.fstatSync(fd, { bigint: true })
    requireCondition(
      before.isFile() && before.size <= BigInt(maximum),
      "INPUT_TYPE_OR_SIZE_LIMIT",
    )
    const hash = createHash("sha256")
    const git = createHash("sha1").update(`blob ${before.size}\0`)
    const chunks = []
    const block = Buffer.alloc(65536)
    let count = 0

    while (true) {
      const length = fs.readSync(fd, block, 0, block.length, null)

      if (!length) {
        break
      }

      count += length
      requireCondition(count <= maximum, "INPUT_SIZE_CHANGED")
      const chunk = block.subarray(0, length)
      hash.update(chunk)
      git.update(chunk)

      if (options.body) {
        chunks.push(Buffer.from(chunk))
      }
    }

    const after = fs.fstatSync(fd, { bigint: true })
    requireCondition(
      count === Number(before.size) &&
        same(stableIdentity(before), stableIdentity(after)),
      "INPUT_CHANGED_WHILE_READING",
    )
    requireCondition(
      fs.realpathSync(filename) === canonical,
      "INPUT_PATH_CHANGED_WHILE_READING",
    )
    requireCondition(
      same(
        stableIdentity(after),
        stableIdentity(fs.statSync(canonical, { bigint: true })),
      ),
      "INPUT_DESCRIPTOR_PATH_DRIFT",
    )

    return {
      canonical,
      pin: {
        bytes: count,
        sha256: hash.digest("hex"),
        gitBlob: git.digest("hex"),
      },
      identity: stableIdentity(after),
      ...(options.body ? { body: Buffer.concat(chunks, count) } : {}),
    }
  } finally {
    fs.closeSync(fd)
  }
}

function textFile(filename, options = {}) {
  const record = readRegular(filename, { ...options, body: true })

  return {
    ...record,
    text: new TextDecoder("utf-8", { fatal: true }).decode(record.body),
  }
}

function makeDirectory(filename) {
  fs.mkdirSync(filename, { mode: 0o700 })
  const stat = fs.lstatSync(filename)
  requireCondition(
    stat.isDirectory() && !stat.isSymbolicLink(),
    "OWNED_DIRECTORY_INVALID",
  )
  requireCondition(
    owns(stat) && privateMode(stat, 0o700),
    "OWNED_DIRECTORY_IDENTITY",
  )
}

function createFile(filename, content) {
  const fd = fs.openSync(
    filename,
    fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_EXCL |
      fs.constants.O_NOFOLLOW,
    0o600,
  )

  try {
    const bytes = Buffer.isBuffer(content)
      ? content
      : Buffer.from(content, "utf8")
    let offset = 0

    while (offset < bytes.length) {
      const written = fs.writeSync(fd, bytes, offset, bytes.length - offset)
      requireCondition(written > 0, "OWNED_FILE_WRITE_STALLED")
      offset += written
    }

    fs.fsyncSync(fd)
    const stat = fs.fstatSync(fd)
    requireCondition(
      stat.isFile() &&
        stat.nlink === 1 &&
        owns(stat) &&
        privateMode(stat, 0o600),
      "OWNED_FILE_IDENTITY",
    )
  } finally {
    fs.closeSync(fd)
  }
}

function saveJson(filename, value) {
  const bytes = `${JSON.stringify(value, null, 2)}\n`
  requireCondition(
    Buffer.byteLength(bytes) <= LIMITS.metadataBytes,
    "METADATA_LIMIT",
  )
  createFile(filename, bytes)
}

function existing(filename) {
  try {
    fs.lstatSync(filename)

    return true
  } catch (error) {
    if (error.code === "ENOENT") {
      return false
    }

    throw error
  }
}

function openWork(requested, root) {
  let work = undefined

  if (requested) {
    requireCondition(
      path.isAbsolute(requested),
      "WORK_DIRECTORY_MUST_BE_ABSOLUTE",
    )
    const parent = fs.realpathSync(path.dirname(requested))
    requireCondition(
      !contained(root, parent) && !contained(parent, root),
      "WORK_DIRECTORY_OVERLAPS_SOURCE",
    )
    const stat = fs.lstatSync(parent)
    requireCondition(stat.isDirectory() && owns(stat), "WORK_PARENT_NOT_OWNED")
    work = path.join(parent, path.basename(requested))
    requireCondition(!existing(work), "WORK_DIRECTORY_ALREADY_EXISTS")
    makeDirectory(work)
  } else {
    work = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-legacy-declaration-"))

    if (process.platform !== "win32") {
      fs.chmodSync(work, 0o700)
    }

    requireCondition(!contained(root, work), "WORK_DIRECTORY_OVERLAPS_SOURCE")
  }

  return fs.realpathSync(work)
}

function portablePath(filename, context) {
  const canonical = fs.realpathSync(filename)

  if (
    context.compiler &&
    contained(context.compiler.libraryDirectory, canonical)
  ) {
    const relative = path
      .relative(context.compiler.libraryDirectory, canonical)
      .split(path.sep)
      .join("/")
    const expected = context.compiler.libraryInputs.get(relative)
    requireCondition(expected, "UNBOUND_COMPILER_LIBRARY_INPUT")
    assertPin(readRegular(canonical).pin, expected)

    return `typescript-lib/${relative}`
  }

  if (contained(context.stage, canonical)) {
    return `stage/${path.relative(context.stage, canonical).split(path.sep).join("/")}`
  }

  if (contained(context.root, canonical)) {
    return `source/${path.relative(context.root, canonical).split(path.sep).join("/")}`
  }

  throw new Error("RESOLVED_INPUT_OUTSIDE_SCOPE")
}

function compareStrings(left, right) {
  if (left < right) {
    return -1
  }

  if (left > right) {
    return 1
  }

  return 0
}

function inputSnapshot(files, context) {
  const unique = [...new Set(files)].sort(compareStrings)
  requireCondition(
    unique.length > 0 && unique.length <= LIMITS.inputFiles,
    "RESOLVED_INPUT_COUNT_LIMIT",
  )
  let total = 0
  const rows = unique.map((filename) => {
    const record = readRegular(filename, {
      roots: [context.root, context.stage],
    })
    total += record.pin.bytes
    requireCondition(total <= LIMITS.inputBytes, "RESOLVED_INPUT_BYTES_LIMIT")

    return {
      path: portablePath(filename, context),
      ...record.pin,
      physical: { canonical: record.canonical, ...record.identity },
    }
  })
  rows.sort((left, right) => {
    if (left.path < right.path) {
      return -1
    }

    if (left.path > right.path) {
      return 1
    }

    return 0
  })
  requireCondition(
    new Set(rows.map((row) => row.path)).size === rows.length,
    "DUPLICATE_RESOLVED_IDENTITY",
  )

  return rows
}

function portableInputs(rows) {
  return rows.map(({ physical: _physical, ...row }) => row)
}

function snapshotMatches(before, after) {
  requireCondition(same(before, after), "INPUT_BOOKEND_DRIFT")
}

export function identifyProfile(pins, profiles) {
  const matches = Object.entries(profiles).filter(([, expected]) =>
    Object.entries(expected).every(
      ([name, pin]) =>
        pins[name]?.sha256 === pin.sha256 && pins[name]?.bytes === pin.bytes,
    ),
  )
  requireCondition(matches.length === 1, "SOURCE_PROFILE_NOT_EXACT")

  return matches[0][0]
}

function inspectInputs(context, spec) {
  const files = [...spec.fixedInputs, ...spec.toolchain.fixedFiles]
  const rows = []
  for (const expected of files) {
    const filename = path.join(context.root, safeRelative(expected.path))
    const record = readRegular(filename, {
      maximum: 256 * 1024 * 1024,
      roots: [context.root],
    })
    assertPin(record.pin, expected)
    rows.push({
      path: expected.path,
      ...record.pin,
      physical: { canonical: record.canonical, ...record.identity },
    })
  }
  for (const observation of spec.formatterConfigAncestry) {
    requireCondition(
      existing(path.join(context.root, safeRelative(observation.path))) ===
        observation.present,
      "FORMATTER_CONFIG_ANCESTRY_DRIFT",
    )
  }
  const profilePins = {}
  for (const filename of Object.keys(spec.profiles.original)) {
    const record = readRegular(path.join(context.root, filename), {
      roots: [context.root],
    })
    profilePins[filename] = record.pin
    rows.push({
      path: filename,
      ...record.pin,
      physical: { canonical: record.canonical, ...record.identity },
    })
  }
  const profile = identifyProfile(profilePins, spec.profiles)
  const node = readRegular(process.execPath, { maximum: 256 * 1024 * 1024 })
  const tsc = fs.realpathSync(path.join(context.root, spec.toolchain.cli))
  const expectedTsc = fs.realpathSync(
    path.join(context.root, spec.toolchain.compilerPackage, "bin/tsc"),
  )
  requireCondition(tsc === expectedTsc, "TYPESCRIPT_RESOLUTION_MISMATCH")
  const version = JSON.parse(
    textFile(
      path.join(context.root, spec.toolchain.compilerPackage, "package.json"),
    ).text,
  )
  requireCondition(
    version.version === spec.toolchain.typescriptVersion,
    "TYPESCRIPT_PACKAGE_VERSION_MISMATCH",
  )

  return {
    profile,
    rows,
    node: {
      version: process.version,
      ...node.pin,
      physical: { canonical: node.canonical, ...node.identity },
    },
  }
}

async function compilerBinding(context, spec) {
  const packageDirectory = path.join(
    context.root,
    spec.toolchain.compilerPackage,
  )
  const packageRecord = textFile(path.join(packageDirectory, "package.json"), {
    roots: [context.root],
  })
  const compilerPackage = JSON.parse(packageRecord.text)
  const selectedName = `@typescript/typescript-${process.platform}-${process.arch}`
  requireCondition(
    compilerPackage.name === "typescript" &&
      compilerPackage.version === spec.toolchain.typescriptVersion,
    "COMPILER_PACKAGE_IDENTITY",
  )
  requireCondition(
    compilerPackage.optionalDependencies?.[selectedName] ===
      spec.toolchain.typescriptVersion,
    "NATIVE_PLATFORM_PACKAGE_NOT_LOCKED",
  )
  // This exact upstream resolver is itself hash-checked by inspectInputs.
  // It only selects the installed native CLI; it is not a compiler API or an
  // application import. Running the native CLI directly avoids a second parent
  // process on Windows, where the original Node launcher uses execFileSync.
  const resolverPath = path.join(packageDirectory, "lib/getExePath.js")
  const resolver = await import(pathToFileURL(resolverPath).href)
  const executable = fs.realpathSync(resolver.default())
  requireCondition(
    contained(context.root, executable),
    "NATIVE_EXECUTABLE_OUTSIDE_SOURCE",
  )
  const libraryDirectory = path.dirname(executable)
  const nativePackagePath = path.join(
    path.dirname(libraryDirectory),
    "package.json",
  )
  const nativePackageRecord = textFile(nativePackagePath, {
    roots: [context.root],
  })
  const nativePackage = JSON.parse(nativePackageRecord.text)
  requireCondition(
    nativePackage.name === selectedName &&
      nativePackage.version === spec.toolchain.typescriptVersion,
    "NATIVE_COMPILER_PACKAGE_IDENTITY",
  )
  const executableRecord = readRegular(executable, {
    maximum: 256 * 1024 * 1024,
    roots: [context.root],
  })

  return {
    executable,
    libraryDirectory,
    libraryInputs: new Map(
      spec.toolchain.standardLibraryInputs.map((row) => [row.path, row]),
    ),
    observation: {
      platform: process.platform,
      arch: process.arch,
      packageName: selectedName,
      packagePin: nativePackageRecord.pin,
      executablePin: executableRecord.pin,
      executableIdentity: executableRecord.identity,
      upstreamResolverPin: readRegular(resolverPath).pin,
      originalNodeLauncherUnchanged: true,
      directInvocationUsesOriginalSelectedNativeCli: true,
    },
  }
}

function linkReadOnlyView(source, target) {
  requireCondition(existing(source), "STAGE_INPUT_ABSENT")
  const canonical = fs.realpathSync(source)
  requireCondition(
    fs.statSync(canonical).isDirectory(),
    "STAGE_DIRECTORY_REQUIRED",
  )
  fs.symlinkSync(
    canonical,
    target,
    process.platform === "win32" ? "junction" : "dir",
  )
  requireCondition(
    fs.realpathSync(target) === fs.realpathSync(source),
    "STAGE_LINK_RESOLUTION",
  )
}

function copyReadOnlyFile(context, source, target) {
  const record = readRegular(source, { body: true, roots: [context.root] })
  context.stagedCopyBytes += record.pin.bytes
  context.stagedCopyFiles += 1
  requireCondition(
    context.stagedCopyBytes <= 8 * 1024 * 1024 &&
      context.stagedCopyFiles <= 512,
    "STAGED_COPY_LIMIT",
  )
  createFile(target, record.body)
  const copy = readRegular(target, { roots: [context.stage] })
  assertPin(copy.pin, record.pin)
  context.stagedCopies.push({
    source,
    target,
    pin: record.pin,
    identity: record.identity,
    copiedIdentity: copy.identity,
  })
}

function overlayDirectory(options) {
  makeDirectory(options.target)
  for (const entry of fs.readdirSync(options.source).sort()) {
    requireCondition(
      entry !== "." && entry !== ".." && !entry.includes(path.sep),
      "INVALID_SOURCE_ENTRY",
    )

    if (!options.exclude.includes(entry)) {
      const source = path.join(options.source, entry)
      const target = path.join(options.target, entry)

      if (fs.statSync(source).isDirectory()) {
        linkReadOnlyView(source, target)
      } else {
        copyReadOnlyFile(options.context, source, target)
      }
    }
  }
}

function stageSource(context, spec, projected) {
  makeDirectory(context.stage)
  makeDirectory(path.join(context.stage, "extensions"))
  const copied = [
    "tsconfig.json",
    "package.json",
    "extensions/tsconfig.json",
    "extensions/package.json",
    ".prettierrc.json",
    ".prettierignore",
  ]
  for (const relative of copied) {
    copyReadOnlyFile(
      context,
      path.join(context.root, relative),
      path.join(context.stage, relative),
    )
  }
  for (const relative of [
    "packages",
    "node_modules",
    "extensions/src",
    "extensions/node_modules",
  ]) {
    linkReadOnlyView(
      path.join(context.root, relative),
      path.join(context.stage, relative),
    )
  }
  overlayDirectory({
    context,
    source: path.join(context.root, "extensions/qa"),
    target: path.join(context.stage, "extensions/qa"),
    exclude: ["tsconfig.json", "fixture-type-context"],
  })
  copyReadOnlyFile(
    context,
    path.join(context.root, "extensions/qa/tsconfig.json"),
    path.join(context.stage, "extensions/qa/tsconfig.json"),
  )
  const fixture = "extensions/qa/fixture-type-context"
  overlayDirectory({
    context,
    source: path.join(context.root, fixture),
    target: path.join(context.stage, fixture),
    exclude: [
      "legacy-factory-2fa.ts",
      "legacy-factory-2fa.d.ts",
      "legacy-factory-2fa.declaration.json",
      "legacy-factory-declaration-equivalence.ts",
    ],
  })
  createFile(path.join(context.stage, spec.projection.path), projected)
  const roots = []
  for (const row of spec.ambientRoots) {
    const original = readRegular(path.join(context.root, row.path), {
      roots: [context.root],
    })
    requireCondition(
      original.pin.bytes === row.bytes && original.pin.gitBlob === row.gitBlob,
      "AMBIENT_ROOT_DRIFT",
    )
    assertPin(readRegular(path.join(context.stage, row.path)).pin, original.pin)
    roots.push(row.path)
  }
  const config = {
    extends: "./tsconfig.json",
    compilerOptions: {
      noEmit: false,
      declaration: true,
      emitDeclarationOnly: true,
      noEmitOnError: true,
      incremental: false,
      declarationMap: false,
      rootDir: "../..",
      outDir: "../../../emitted",
    },
    files: [spec.projection.path, ...roots].map((relative) =>
      path.posix.relative("extensions/qa", relative),
    ),
    include: [],
    exclude: [],
  }
  saveJson(
    path.join(context.stage, "extensions/qa/legacy-emission.tsconfig.json"),
    config,
  )

  return {
    copied,
    config,
    ambientRoots: roots,
    copiedFiles: context.stagedCopies.map((row) => ({
      path: path.relative(context.root, row.source).split(path.sep).join("/"),
      ...row.pin,
    })),
    copiedFileCount: context.stagedCopyFiles,
    copiedTotalBytes: context.stagedCopyBytes,
    copiedFileLimit: 512,
    copiedByteLimit: 8 * 1024 * 1024,
  }
}

function groupExists(pid) {
  try {
    process.kill(-pid, 0)

    return true
  } catch (error) {
    if (error.code === "ESRCH") {
      return false
    }

    throw error
  }
}

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if (error.code !== "ESRCH") {
      throw error
    }
  }
}

function pause(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })
}

async function waitForClose(closed, milliseconds) {
  let timer = undefined

  try {
    await Promise.race([
      closed,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("CHILD_CLOSE_DEADLINE")),
          milliseconds,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function closeGroup(pid, forced) {
  const probes = []

  if (groupExists(pid)) {
    if (!forced) {
      throw new Error("CHILD_GROUP_SURVIVED_NATURAL_EXIT")
    }

    signalGroup(pid, "SIGTERM")
    await pause(LIMITS.stopMs)

    if (groupExists(pid)) {
      signalGroup(pid, "SIGKILL")
    }
  }

  const deadline = Date.now() + LIMITS.closeMs

  while (groupExists(pid) && Date.now() < deadline) {
    await pause(25)
  }

  for (let index = 0; index < 2; index += 1) {
    const present = groupExists(pid)
    probes.push({ observedAt: new Date().toISOString(), groupPresent: present })

    if (index === 0) {
      await pause(25)
    }
  }
  requireCondition(
    probes.every((probe) => !probe.groupPresent),
    "CHILD_GROUP_NOT_CLOSED",
  )

  return probes
}

async function closeCommand(child, forced) {
  if (process.platform !== "win32") {
    return {
      scope: "posix-owned-process-group",
      probes: await closeGroup(child.pid, forced),
    }
  }

  // The selected native executable is the direct child on Windows. No POSIX
  // process-group or hosted physical-resource claim is made for this path.
  if (forced && child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL")
  }

  const deadline = Date.now() + LIMITS.closeMs

  while (
    child.exitCode === null &&
    child.signalCode === null &&
    Date.now() < deadline
  ) {
    await pause(25)
  }

  const closed = child.exitCode !== null || child.signalCode !== null
  requireCondition(closed, "DIRECT_CHILD_NOT_CLOSED")

  return {
    scope: "windows-direct-child-close-event",
    probes: [
      {
        observedAt: new Date().toISOString(),
        childClosed: true,
        groupPresent: null,
      },
    ],
  }
}

async function command(context, options) {
  const remaining = context.deadline - Date.now()
  requireCondition(
    remaining > 0 && context.interrupted === null,
    "HELPER_INTERRUPTED_OR_WALL_LIMIT",
  )
  const commandWindow = Math.min(
    remaining,
    options.timeoutMs ?? LIMITS.commandMs,
  )
  const sequence = context.commands.length + 1
  const prefix = `COMMAND-${String(sequence).padStart(2, "0")}`
  const started = new Date().toISOString()
  let forced = null
  let child = undefined
  let timer = undefined
  let stopTimer = undefined
  let exitCode = null
  let exitSignal = null
  let executionError = null
  let closure = null
  const buffers = { stdout: [], stderr: [] }
  const sizes = { stdout: 0, stderr: 0 }
  const terminate = (reason) => {
    if (forced) {
      return
    }

    forced = reason

    if (child?.pid) {
      if (process.platform === "win32") {
        child.kill("SIGTERM")
      } else {
        signalGroup(child.pid, "SIGTERM")
      }

      stopTimer = setTimeout(() => {
        if (process.platform === "win32") {
          child.kill("SIGKILL")
        } else {
          signalGroup(child.pid, "SIGKILL")
        }
      }, LIMITS.stopMs)
    }
  }
  const collect = (name, chunk) => {
    sizes[name] += chunk.length
    const cap = name === "stdout" ? LIMITS.commandStdout : LIMITS.commandStderr

    if (sizes[name] > cap) {
      terminate(`COMMAND_${name.toUpperCase()}_LIMIT`)

      return
    }

    buffers[name].push(Buffer.from(chunk))
  }

  try {
    child = spawn(options.executable ?? process.execPath, options.argv, {
      cwd: context.stage,
      detached: process.platform !== "win32",
      windowsHide: true,
      shell: false,
      env: context.environment,
      stdio: [options.input ? "pipe" : "ignore", "pipe", "pipe"],
    })
    const closed = new Promise((resolve, reject) => {
      child.on("error", reject)
      child.on("close", (code, signal) => {
        exitCode = code
        exitSignal = signal
        resolve()
      })
    })
    context.active = {
      child,
      terminate,
      closed,
      cancelTimers: () => {
        clearTimeout(timer)
        clearTimeout(stopTimer)
      },
    }
    child.stdout.on("data", (chunk) => collect("stdout", chunk))
    child.stderr.on("data", (chunk) => collect("stderr", chunk))
    timer = setTimeout(() => terminate("COMMAND_WALL_LIMIT"), commandWindow)

    if (options.input) {
      child.stdin.on("error", () => terminate("COMMAND_STDIN_ERROR"))
      child.stdin.end(options.input)
    }

    await waitForClose(closed, commandWindow + LIMITS.stopMs + LIMITS.closeMs)
    requireCondition(
      Number.isInteger(child.pid) && child.pid > 1,
      "CHILD_PID_NOT_OBSERVED",
    )
  } catch (error) {
    executionError =
      error.code ??
      (error.message === "CHILD_CLOSE_DEADLINE"
        ? error.message
        : "COMMAND_EXECUTION_ERROR")

    if (child?.pid) {
      terminate("COMMAND_EXECUTION_ERROR")
    }
  } finally {
    clearTimeout(timer)
    clearTimeout(stopTimer)
  }

  if (child?.pid) {
    try {
      closure = await closeCommand(child, Boolean(forced))
    } catch {
      executionError = "COMMAND_CLOSURE_FAILED"
    }
  }

  if (closure || !child?.pid) {
    context.active = null
  }

  const stdout = Buffer.concat(buffers.stdout)
  const stderr = Buffer.concat(buffers.stderr)
  createFile(path.join(context.work, `${prefix}.stdout`), stdout)
  createFile(path.join(context.work, `${prefix}.stderr`), stderr)
  const receipt = {
    sequence,
    name: options.name,
    argv: [options.executable ?? process.execPath, ...options.argv],
    cwd: context.stage,
    pid: child?.pid ?? null,
    started,
    completed: new Date().toISOString(),
    exitCode,
    exitSignal,
    forced,
    executionError,
    naturalCompletion:
      executionError === null && forced === null && exitSignal === null,
    stdout: {
      ...bytePin(stdout),
      observedBytes: sizes.stdout,
      retainedComplete: sizes.stdout === stdout.length,
    },
    stderr: {
      ...bytePin(stderr),
      observedBytes: sizes.stderr,
      retainedComplete: sizes.stderr === stderr.length,
    },
    closure,
  }
  context.commands.push(receipt)
  saveJson(path.join(context.work, `${prefix}.json`), receipt)
  requireCondition(
    executionError === null &&
      !forced &&
      exitSignal === null &&
      exitCode === 0 &&
      closure !== null,
    "COMPILER_OR_FORMATTER_COMMAND_FAILED",
  )
  requireCondition(stderr.length === 0, "UNEXPECTED_COMMAND_STDERR")

  return new TextDecoder("utf-8", { fatal: true }).decode(stdout)
}

export function parseListing(text, options) {
  const inputs = []
  const outputs = []
  for (const line of text.split(/\r?\n/)) {
    if (!line) {
      continue
    }

    requireCondition(
      !line.includes("\0") && line.length < 8192,
      "COMPILER_LISTING_LINE_LIMIT",
    )
    const emitted = /^TSFILE: +(.+)$/.exec(line)

    if (emitted) {
      requireCondition(
        options.emitted && path.isAbsolute(emitted[1]),
        "UNEXPECTED_EMITTED_LISTING",
      )
      outputs.push(path.normalize(emitted[1]))
    } else {
      requireCondition(path.isAbsolute(line), "UNEXPECTED_COMPILER_LISTING")
      inputs.push(path.normalize(line))
    }
  }
  requireCondition(
    inputs.length <= LIMITS.inputFiles && outputs.length <= LIMITS.outputFiles,
    "COMPILER_LISTING_COUNT_LIMIT",
  )
  requireCondition(
    new Set(inputs).size === inputs.length &&
      new Set(outputs).size === outputs.length,
    "DUPLICATE_COMPILER_LISTING",
  )

  return { inputs: inputs.sort(), outputs: outputs.sort() }
}

function outputInventory(directory) {
  const rows = []
  let total = 0
  let directories = 0
  const visit = (current, depth) => {
    directories += 1
    requireCondition(
      directories <= 4096 && depth <= 64,
      "EMITTED_DIRECTORY_LIMIT",
    )
    for (const name of fs.readdirSync(current).sort()) {
      const filename = path.join(current, name)
      const stat = fs.lstatSync(filename)
      requireCondition(!stat.isSymbolicLink(), "EMITTED_SYMLINK_REJECTED")

      if (stat.isDirectory()) {
        requireCondition(
          owns(stat) && privateMode(stat, 0o700),
          "EMITTED_DIRECTORY_MODE",
        )
        visit(filename, depth + 1)
      } else {
        requireCondition(
          stat.isFile() &&
            stat.nlink === 1 &&
            owns(stat) &&
            privateMode(stat, 0o600),
          "EMITTED_FILE_IDENTITY",
        )
        requireCondition(
          /\.d\.(?:ts|mts|cts)$/.test(name),
          "NON_DECLARATION_OUTPUT",
        )
        const record = readRegular(filename, { roots: [directory] })
        total += record.pin.bytes
        rows.push({
          path: path.relative(directory, filename).split(path.sep).join("/"),
          absolute: filename,
          ...record.pin,
        })
        requireCondition(
          rows.length <= LIMITS.outputFiles && total <= LIMITS.outputBytes,
          "EMITTED_OUTPUT_LIMIT",
        )
      }
    }
  }
  visit(directory, 0)

  return rows
}

function compilerArgs(context, config) {
  return [
    "--pretty",
    "false",
    "--incremental",
    "false",
    "-p",
    path.join(context.stage, "extensions/qa", config),
  ]
}

async function emitDeclaration(context, spec) {
  const base = compilerArgs(context, "legacy-emission.tsconfig.json")
  const listing = parseListing(
    await command(context, {
      name: "resolved-input-list",
      executable: context.compiler.executable,
      argv: [...base, "--listFilesOnly"],
    }),
    { emitted: false },
  )
  requireCondition(
    listing.inputs.includes(path.join(context.stage, spec.projection.path)),
    "PROJECTION_ROOT_NOT_RESOLVED",
  )
  const before = inputSnapshot(listing.inputs, context)
  saveJson(path.join(context.work, "EMISSION_INPUTS_BEFORE.json"), before)
  const observed = parseListing(
    await command(context, {
      name: "native-declaration-emission",
      executable: context.compiler.executable,
      argv: [...base, "--listFiles", "--listEmittedFiles"],
    }),
    { emitted: true },
  )
  requireCondition(
    same(listing.inputs, observed.inputs),
    "EMISSION_INPUT_SET_DRIFT",
  )
  const after = inputSnapshot(listing.inputs, context)
  snapshotMatches(before, after)
  saveJson(path.join(context.work, "EMISSION_INPUTS_AFTER.json"), after)
  const outputs = outputInventory(path.join(context.work, "emitted"))
  requireCondition(
    same(
      outputs.map((row) => row.absolute).sort(compareStrings),
      observed.outputs,
    ),
    "EMITTED_INVENTORY_MISMATCH",
  )
  const chosen = outputs.filter(
    (row) => path.basename(row.path) === "legacy-factory-2fa.d.ts",
  )
  requireCondition(chosen.length === 1, "MAIN_DECLARATION_NOT_UNIQUE")
  const raw = readRegular(chosen[0].absolute, {
    body: true,
    maximum: LIMITS.facadeBytes,
  }).body
  requireCondition(
    !raw.includes(Buffer.from(context.root)) &&
      !raw.includes(Buffer.from(context.work)),
    "NONPORTABLE_DECLARATION_PATH",
  )
  createFile(path.join(context.work, "GENERATED.raw.d.ts"), raw)
  saveJson(path.join(context.work, "EMITTED_INVENTORY.json"), outputs)

  return { raw, before, after, outputs }
}

function styleDeclaration(raw, spec) {
  const text = raw.toString("utf8")
  const arrayStart = "\nexport declare const celebrationGames: ("
  const arrayEnd = ")[];\nexport declare function celebrationGame("
  const genericStart = "\nexport declare const celebrationGames: Array<"
  const genericEnd = ">;\nexport declare function celebrationGame("
  const valueExports = [
    ...text.matchAll(
      /^export declare (?:const|function) ([A-Za-z_$][\w$]*)/gmu,
    ),
  ].map((match) => match[1])
  requireCondition(
    Buffer.from(text, "utf8").equals(raw) &&
      same(valueExports, [
        "celebrationGames",
        "celebrationGame",
        "celebrationShow",
      ]) &&
      same([...valueExports].sort(compareStrings), spec.requiredValueExports) &&
      text.split("\nexport declare ").length === 4 &&
      !text.includes("\n\nexport declare ") &&
      !/\bArray\b/u.test(text),
    "DECLARATION_STYLE_EXPORT_SHAPE",
  )
  requireCondition(
    text.split(arrayStart).length === 2 && text.split(arrayEnd).length === 2,
    "DECLARATION_STYLE_ARRAY_SHAPE",
  )
  const arrayStyled = text
    .replace(arrayStart, genericStart)
    .replace(arrayEnd, genericEnd)
  const styledText = arrayStyled.replaceAll(
    "\nexport declare ",
    "\n\nexport declare ",
  )
  const restored = styledText
    .replaceAll("\n\nexport declare ", "\nexport declare ")
    .replace(genericStart, arrayStart)
    .replace(genericEnd, arrayEnd)
  requireCondition(restored === text, "DECLARATION_STYLE_ROUNDTRIP")
  const body = Buffer.from(styledText, "utf8")

  return {
    body,
    proof: {
      recipe: "native-declaration-array-simple-export-padding-v1",
      raw: bytePin(raw),
      styledInput: bytePin(body),
      valueExports,
      compoundArrayExport: "celebrationGames",
      compoundArrayRewrites: 1,
      exportBlankLines: 3,
      rawRoundTripMatched: true,
    },
  }
}

async function normalizeDeclaration(context, spec, raw) {
  const styled = styleDeclaration(raw, spec)
  const argv = [
    path.join(context.root, spec.toolchain.prettierCli),
    "--config",
    path.join(context.root, ".prettierrc.json"),
    "--ignore-path",
    path.join(context.root, ".prettierignore"),
    "--stdin-filepath",
    path.join(context.root, spec.declarationPath),
  ]
  const normalized = Buffer.from(
    await command(context, {
      name: "original-prettier-normalization",
      argv,
      input: styled.body,
      timeoutMs: 20000,
    }),
    "utf8",
  )
  requireCondition(
    normalized.length > 0 && normalized.length <= LIMITS.facadeBytes,
    "NORMALIZED_DECLARATION_LIMIT",
  )
  createFile(path.join(context.work, "GENERATED.d.ts"), normalized)
  createFile(path.join(context.stage, spec.declarationPath), normalized)

  return {
    body: normalized,
    normalization: { ...styled.proof, normalized: bytePin(normalized) },
  }
}

async function verifyTypeBinding(context, spec) {
  const qaPaths = JSON.parse(
    textFile(path.join(context.stage, "extensions/qa/tsconfig.json"), {
      roots: [context.stage],
    }).text,
  ).compilerOptions.paths
  requireCondition(
    qaPaths &&
      typeof qaPaths === "object" &&
      !Array.isArray(qaPaths) &&
      !Object.hasOwn(qaPaths, "@qa/legacy-factory-generated"),
    "BINDING_PATHS_OR_ALIAS_INVALID",
  )
  createFile(path.join(context.stage, spec.typeContractFile), TYPE_CONTRACT)
  const config = {
    extends: "./tsconfig.json",
    compilerOptions: {
      noEmit: true,
      incremental: false,
      // An explicit paths target binds the declaration before .ts substitution.
      paths: {
        ...qaPaths,
        "@qa/legacy-factory-generated": [
          `./${path.posix.relative("extensions/qa", spec.declarationPath)}`,
        ],
      },
    },
    files: [
      spec.typeContractFile,
      ...spec.ambientRoots.map((row) => row.path),
    ].map((relative) => path.posix.relative("extensions/qa", relative)),
    include: [],
    exclude: [],
  }
  saveJson(
    path.join(context.stage, "extensions/qa/legacy-binding.tsconfig.json"),
    config,
  )
  const base = compilerArgs(context, "legacy-binding.tsconfig.json")
  const beforeList = parseListing(
    await command(context, {
      name: "binding-input-list",
      executable: context.compiler.executable,
      argv: [...base, "--listFilesOnly"],
    }),
    { emitted: false },
  )
  requireCondition(
    beforeList.inputs.includes(path.join(context.stage, spec.projection.path)),
    "ORIGINAL_BINDING_NOT_RESOLVED",
  )
  requireCondition(
    beforeList.inputs.includes(path.join(context.stage, spec.declarationPath)),
    "FACADE_BINDING_NOT_RESOLVED",
  )
  const before = inputSnapshot(beforeList.inputs, context)
  saveJson(path.join(context.work, "BINDING_INPUTS_BEFORE.json"), before)
  const afterList = parseListing(
    await command(context, {
      name: "strict-export-binding",
      executable: context.compiler.executable,
      argv: [...base, "--listFiles"],
    }),
    { emitted: false },
  )
  requireCondition(
    same(beforeList.inputs, afterList.inputs),
    "BINDING_INPUT_SET_DRIFT",
  )
  const after = inputSnapshot(beforeList.inputs, context)
  snapshotMatches(before, after)
  saveJson(path.join(context.work, "BINDING_INPUTS_AFTER.json"), after)

  return { before, after, config }
}

export function compareRegeneration(actual, expected) {
  requireCondition(same(actual, expected), "DECLARATION_REGENERATION_DRIFT")
}

async function runHelper(options) {
  const root = fs.realpathSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
  )
  requireCondition(
    ["linux", "darwin", "win32"].includes(process.platform),
    "MAINTAINED_PLATFORM_NOT_SUPPORTED",
  )
  process.umask(0o077)
  const work = openWork(options.work, root)
  const context = {
    root,
    work,
    stage: path.join(work, "source"),
    deadline: Date.now() + LIMITS.wallMs,
    commands: [],
    active: null,
    interrupted: null,
    stagedCopyBytes: 0,
    stagedCopyFiles: 0,
    stagedCopies: [],
    environment: {
      PATH: path.dirname(process.execPath),
      HOME: path.join(work, "home"),
      TMPDIR: path.join(work, "tmp"),
      TMP: path.join(work, "tmp"),
      TEMP: path.join(work, "tmp"),
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
      TZ: "UTC",
      NO_COLOR: "1",
      CI: "true",
    },
  }

  if (process.platform === "win32") {
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT
    requireCondition(
      typeof systemRoot === "string" && path.isAbsolute(systemRoot),
      "WINDOWS_SYSTEM_ROOT_UNAVAILABLE",
    )
    context.environment.SystemRoot = fs.realpathSync(systemRoot)
    context.environment.USERPROFILE = context.environment.HOME
  }

  makeDirectory(context.environment.HOME)
  makeDirectory(context.environment.TMPDIR)
  const result = {
    schema: "legacy-factory-native-declaration-result-v1",
    mode: options.mode,
    passed: false,
    errorCode: null,
    declarationAdopted: false,
    nativeProducerExecuted: false,
    fullQaQualified: false,
    externalResourceEnvelopeVerifiedHere: false,
    inputBookendsMatched: false,
    commands: context.commands,
    started: new Date().toISOString(),
  }
  let inputBefore = undefined
  let spec = undefined
  const interrupt = (signal) => {
    context.interrupted = signal
    context.active?.terminate(`PARENT_${signal}`)
  }
  const onTerm = () => interrupt("SIGTERM")
  const onInt = () => interrupt("SIGINT")
  process.on("SIGTERM", onTerm)
  process.on("SIGINT", onInt)

  try {
    const specFile = textFile(path.join(root, SPEC_PATH), {
      maximum: 65536,
      roots: [root],
    })
    const helperFile = readRegular(fileURLToPath(import.meta.url), {
      roots: [root],
    })
    spec = JSON.parse(specFile.text)
    requireCondition(
      spec.schema === "legacy-factory-native-declaration-source-v1",
      "SOURCE_CONTRACT_SCHEMA",
    )
    const projected = reconstructProjection(spec)
    inputBefore = inspectInputs(context, spec)
    context.compiler = await compilerBinding(context, spec)
    saveJson(
      path.join(work, "NATIVE_COMPILER_BEFORE.json"),
      context.compiler.observation,
    )
    result.profile = inputBefore.profile
    const projectionPath = path.join(root, spec.projection.path)

    if (inputBefore.profile === "original") {
      requireCondition(
        options.mode === "emit",
        "CHECK_REQUIRES_ADOPTED_TRANSITION_PROFILE",
      )
      requireCondition(
        textFile(projectionPath).text === projected,
        "CURRENT_PROJECTION_DRIFT",
      )
    } else {
      requireCondition(
        !existing(projectionPath),
        "RETIRED_PROJECTION_STILL_PRESENT",
      )
    }

    saveJson(path.join(work, "INPUTS_BEFORE.json"), inputBefore)
    const staging = stageSource(context, spec, projected)
    saveJson(path.join(work, "STAGING.json"), staging)
    const version = await command(context, {
      name: "native-compiler-version",
      executable: context.compiler.executable,
      argv: ["--version"],
      timeoutMs: 10000,
    })
    requireCondition(
      version.replace(/\r\n/g, "\n") ===
        `Version ${spec.toolchain.typescriptVersion}\n`,
      "NATIVE_COMPILER_VERSION_OUTPUT",
    )
    const emission = await emitDeclaration(context, spec)
    const normalized = await normalizeDeclaration(context, spec, emission.raw)
    const binding = await verifyTypeBinding(context, spec)
    const inputAfter = inspectInputs(context, spec)
    snapshotMatches(inputBefore, inputAfter)
    const copiedBookends = context.stagedCopies.map((row) => {
      const after = readRegular(row.source, { roots: [root] })
      assertPin(after.pin, row.pin)
      requireCondition(
        same(row.identity, after.identity),
        "COPIED_SOURCE_BOOKEND_DRIFT",
      )
      const copy = readRegular(row.target, { roots: [context.stage] })
      assertPin(copy.pin, row.pin)
      requireCondition(
        same(row.copiedIdentity, copy.identity),
        "STAGED_COPY_BOOKEND_DRIFT",
      )

      return {
        path: path.relative(root, row.source).split(path.sep).join("/"),
        ...after.pin,
        identity: after.identity,
        copiedIdentity: copy.identity,
      }
    })
    saveJson(path.join(work, "COPIED_SOURCE_BOOKENDS.json"), copiedBookends)
    assertPin(readRegular(path.join(root, SPEC_PATH)).pin, specFile.pin)
    assertPin(readRegular(fileURLToPath(import.meta.url)).pin, helperFile.pin)
    const compilerAfter = await compilerBinding(context, spec)
    snapshotMatches(context.compiler.observation, compilerAfter.observation)
    saveJson(
      path.join(work, "NATIVE_COMPILER_AFTER.json"),
      compilerAfter.observation,
    )
    saveJson(path.join(work, "INPUTS_AFTER.json"), inputAfter)
    const receipt = {
      schema: "legacy-factory-generated-static-surface-v1",
      sourceContract: specFile.pin,
      helperSource: helperFile.pin,
      profile: inputBefore.profile,
      original: spec.original.pin,
      projection: spec.projection.pin,
      declaration: bytePin(normalized.body),
      declarationNormalization: normalized.normalization,
      compilerVersion: version.trim(),
      exactConfiguredInputs: portableInputs(inputBefore.rows),
      emissionInputs: portableInputs(emission.before),
      bindingInputs: portableInputs(binding.before),
      typeContract: bytePin(TYPE_CONTRACT),
      scopedEmissionConfig: bytePin(
        `${JSON.stringify(staging.config, null, 2)}\n`,
      ),
      scopedBindingConfig: bytePin(
        `${JSON.stringify(binding.config, null, 2)}\n`,
      ),
      declarationOnly: true,
      unchangedNativeProducer: true,
      originalFullQaResultNotImplied: true,
    }
    saveJson(path.join(work, "GENERATED.declaration.json"), receipt)

    if (options.mode === "check") {
      const committed = readRegular(path.join(root, spec.declarationPath), {
        body: true,
        maximum: LIMITS.facadeBytes,
      })
      requireCondition(
        committed.body.equals(normalized.body),
        "COMMITTED_DECLARATION_DRIFT",
      )
      const committedReceipt = JSON.parse(
        textFile(path.join(root, spec.receiptPath), {
          maximum: LIMITS.metadataBytes,
        }).text,
      )
      compareRegeneration(receipt, committedReceipt)
    }

    requireCondition(
      context.interrupted === null && Date.now() < context.deadline,
      "HELPER_INTERRUPTED_OR_WALL_LIMIT",
    )
    requireCondition(
      context.commands.every(
        (item) =>
          item.naturalCompletion &&
          item.exitCode === 0 &&
          item.closure !== null,
      ),
      "COMMAND_CLOSURE_NOT_COMPLETE",
    )
    result.inputBookendsMatched = true
    result.generated = {
      raw: bytePin(emission.raw),
      normalized: receipt.declaration,
      receipt: bytePin(`${JSON.stringify(receipt, null, 2)}\n`),
    }
    result.passed = true
  } catch (error) {
    result.errorCode =
      typeof error.message === "string" &&
      /^[A-Z0-9_]{1,96}$/.test(error.message)
        ? error.message
        : "HELPER_OPERATION_FAILED"
  } finally {
    if (context.active) {
      context.active.terminate("HELPER_FINALIZATION")

      try {
        result.finalOwnedCommandClosure = await closeCommand(
          context.active.child,
          true,
        )
        await waitForClose(
          context.active.closed.catch(() => undefined),
          LIMITS.closeMs,
        )
      } catch {
        result.passed = false
        result.errorCode = "FINAL_OWNED_GROUP_CLOSURE_FAILED"
      } finally {
        context.active.cancelTimers()
      }
    }

    if (spec && inputBefore && !result.inputBookendsMatched) {
      try {
        const afterFailure = inspectInputs(context, spec)
        saveJson(path.join(work, "INPUTS_AFTER_FAILURE.json"), afterFailure)
        result.failureBookendsMatched = same(inputBefore, afterFailure)
      } catch {
        result.failureBookendsMatched = false
      }
    }

    process.removeListener("SIGTERM", onTerm)
    process.removeListener("SIGINT", onInt)
    result.completed = new Date().toISOString()
    result.ownedEvidenceRetained = true
    result.workDirectory = work
    saveJson(path.join(work, "RESULT.json"), result)
  }

  process.stdout.write(
    `${JSON.stringify({ schema: result.schema, mode: result.mode, passed: result.passed, errorCode: result.errorCode, declarationAdopted: false, fullQaQualified: false, evidenceDirectory: work })}\n`,
  )

  return result.passed ? 0 : 1
}

function argumentsForRun(argv) {
  requireCondition(argv.length === 1 || argv.length === 3, "ARGUMENT_COUNT")
  requireCondition(
    argv[0] === "emit" || argv[0] === "check",
    "MODE_NOT_SUPPORTED",
  )

  if (argv.length === 3) {
    requireCondition(argv[1] === "--work-dir", "UNKNOWN_ARGUMENT")
  }

  return { mode: argv[0], work: argv[2] }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    process.exitCode = await runHelper(argumentsForRun(process.argv.slice(2)))
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ schema: "legacy-factory-native-declaration-bootstrap-v1", passed: false, code: typeof error.message === "string" && /^[A-Z0-9_]{1,96}$/.test(error.message) ? error.message : "BOOTSTRAP_FAILED" })}\n`,
    )
    process.exitCode = 1
  }
}
