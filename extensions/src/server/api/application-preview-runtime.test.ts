import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readApplicationPreviewRuntime } from "./application-preview-runtime"

interface ManifestFile {
  name: string
  sha256: string
  bytes: number
}
interface Artifact {
  name: string
  body: Buffer
}

const build = vi.hoisted(() => ({
  available: true,
  files: [] as ManifestFile[],
}))
vi.mock("../../core/show-library/application-preview-build.json", () => ({
  default: build,
}))

const currentScript: Artifact = {
  name: "renderer.mjs",
  body: Buffer.from("current immutable renderer"),
}
const currentStyle: Artifact = {
  name: "renderer.css",
  body: Buffer.from("current immutable styles"),
}
const old: Artifact = {
  name: "renderer.mjs",
  body: Buffer.from("previous immutable renderer"),
}
const previousStyle: Artifact = {
  name: "renderer.css",
  body: Buffer.from("previous immutable styles"),
}
const current = [currentScript, currentStyle]
const previous = [old, previousStyle]
let directory = ""

function metadata(file: Artifact): ManifestFile {
  return {
    name: file.name,
    bytes: file.body.length,
    sha256: createHash("sha256").update(file.body).digest("hex"),
  }
}
function registryPath() {
  return path.join(directory, "retained", "manifest.json")
}
function writeRegistry(value: unknown) {
  fs.mkdirSync(path.dirname(registryPath()), { recursive: true })
  fs.writeFileSync(registryPath(), JSON.stringify(value))
}
function retain(...files: Artifact[]) {
  const entries = files.map(metadata)
  for (const file of files) {
    const folder = path.join(directory, "retained", metadata(file).sha256)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, file.name), file.body)
  }
  writeRegistry({ version: 1, files: entries })

  return entries
}
function retainedPath(file: Artifact) {
  return path.join(directory, "retained", metadata(file).sha256, file.name)
}
function read(file: Artifact) {
  return readApplicationPreviewRuntime(metadata(file).sha256, file.name)
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-retained-runtime-"))
  vi.stubEnv("TADAZZ_APPLICATION_PREVIEW_DIR", directory)
  build.available = true
  build.files = current.map(metadata)
  for (const file of current) {
    fs.writeFileSync(path.join(directory, file.name), file.body)
  }
})
afterEach(() => {
  vi.unstubAllEnvs()

  if (directory) {
    fs.rmSync(directory, { recursive: true, force: true })
  }

  directory = ""
})

describe("immutable application runtime compatibility", () => {
  it.each(current)(
    "serves current $name without a retained registry",
    (file) => {
      expect(read(file)?.bytes).toEqual(file.body)
    },
  )

  it.each(previous)(
    "serves registered previous $name with exact bytes and type",
    (file) => {
      retain(...previous)
      const result = read(file)
      expect(result?.bytes).toEqual(file.body)
      expect(result?.type).toBe(
        file.name.endsWith(".css")
          ? "text/css; charset=utf-8"
          : "text/javascript; charset=utf-8",
      )
    },
  )

  it("keeps current lookup independent of a malformed retained registry", () => {
    writeRegistry({ version: 999, files: "malformed" })
    expect(read(currentScript)?.bytes).toEqual(currentScript.body)
  })

  it.each(["missing", "corrupt"])(
    "does not use retained copies to hide a %s current artifact",
    (state) => {
      retain(currentScript)
      const filename = path.join(directory, currentScript.name)

      if (state === "missing") {
        fs.unlinkSync(filename)
      } else {
        fs.writeFileSync(filename, "corrupt current file")
      }

      expect(read(currentScript)).toBeNull()
    },
  )

  it("rejects an unregistered previous file even when it exists", () => {
    retain(old)
    writeRegistry({ version: 1, files: [] })
    expect(read(old)).toBeNull()
  })

  it("rejects unknown digests and missing retained storage", () => {
    expect(read(old)).toBeNull()
    expect(
      readApplicationPreviewRuntime("f".repeat(64), "renderer.mjs"),
    ).toBeNull()
  })

  it.each(["missing", "same-size corruption", "truncated"])(
    "rejects a %s retained file",
    (state) => {
      retain(old)

      if (state === "missing") {
        fs.unlinkSync(retainedPath(old))
      } else if (state === "truncated") {
        fs.writeFileSync(retainedPath(old), old.body.subarray(1))
      } else {
        fs.writeFileSync(retainedPath(old), Buffer.alloc(old.body.length, 120))
      }

      expect(read(old)).toBeNull()
    },
  )

  it.each([
    {
      label: "unsupported version",
      registry: { version: 2, files: [metadata(old)] },
    },
    {
      label: "unknown registry field",
      registry: { version: 1, files: [metadata(old)], path: "elsewhere" },
    },
    {
      label: "duplicate entry",
      registry: { version: 1, files: [metadata(old), metadata(old)] },
    },
    {
      label: "zero bytes",
      registry: { version: 1, files: [{ ...metadata(old), bytes: 0 }] },
    },
    {
      label: "fractional bytes",
      registry: { version: 1, files: [{ ...metadata(old), bytes: 1.5 }] },
    },
    {
      label: "oversized asset metadata",
      registry: {
        version: 1,
        files: [{ ...metadata(old), bytes: 10_000_001 }],
      },
    },
    {
      label: "unsupported filename",
      registry: {
        version: 1,
        files: [{ ...metadata(old), name: "other.mjs" }],
      },
    },
    {
      label: "invalid digest",
      registry: {
        version: 1,
        files: [{ ...metadata(old), sha256: "invalid" }],
      },
    },
    {
      label: "extra file path",
      registry: {
        version: 1,
        files: [{ ...metadata(old), path: "elsewhere" }],
      },
    },
  ])("rejects $label in the retained registry", ({ registry }) => {
    retain(old)
    writeRegistry(registry)
    expect(read(old)).toBeNull()
  })

  it("rejects malformed JSON and an oversized registry", () => {
    retain(old)
    fs.writeFileSync(registryPath(), "{")
    expect(read(old)).toBeNull()
    fs.writeFileSync(
      registryPath(),
      " ".repeat(32 * 1024) +
        JSON.stringify({ version: 1, files: [metadata(old)] }),
    )
    expect(read(old)).toBeNull()
  })

  it("accepts 64 unique registry entries and rejects 65", () => {
    retain(old)
    const entries = [
      metadata(old),
      ...Array.from({ length: 63 }, (_, index) => ({
        name: "renderer.mjs",
        sha256: createHash("sha256").update(`other-${index}`).digest("hex"),
        bytes: 1,
      })),
    ]
    writeRegistry({ version: 1, files: entries })
    expect(read(old)?.bytes).toEqual(old.body)
    writeRegistry({ version: 1, files: [...entries, metadata(previousStyle)] })
    expect(read(old)).toBeNull()
  })

  it.each(["retained directory", "hash directory", "registry", "artifact"])(
    "rejects a symlink for the %s",
    (kind) => {
      retain(old)
      let target = retainedPath(old)

      if (kind === "retained directory") {
        target = path.join(directory, "retained")
      } else if (kind === "hash directory") {
        target = path.dirname(retainedPath(old))
      } else if (kind === "registry") {
        target = registryPath()
      }

      const moved = path.join(directory, "original-target")
      fs.renameSync(target, moved)
      fs.symlinkSync(moved, target, kind.includes("directory") ? "dir" : "file")
      expect(read(old)).toBeNull()
    },
  )

  it("does not accept caller-controlled names or non-SHA addresses", () => {
    retain(old)
    expect(
      readApplicationPreviewRuntime(metadata(old).sha256, "../renderer.mjs"),
    ).toBeNull()
    expect(
      readApplicationPreviewRuntime("../retained", "renderer.mjs"),
    ).toBeNull()
    expect(
      readApplicationPreviewRuntime(
        metadata(old).sha256.toUpperCase(),
        "renderer.mjs",
      ),
    ).toBeNull()
  })

  it("uses only the explicitly configured trusted runtime root", () => {
    retain(old)
    const configured = path.join(directory, "configured")
    fs.mkdirSync(configured)
    vi.stubEnv("TADAZZ_APPLICATION_PREVIEW_DIR", configured)
    expect(read(old)).toBeNull()
  })

  it("keeps an unavailable current runtime disabled even with retained files", () => {
    retain(old)
    build.available = false
    expect(read(old)).toBeNull()
  })
})
