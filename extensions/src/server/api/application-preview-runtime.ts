import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { z } from "zod"
import build from "../../core/show-library/application-preview-build.json" with { type: "json" }

const retainedRegistryLimit = 32 * 1024
const retainedRegistrySchema = z
  .object({
    version: z.literal(1),
    files: z
      .array(
        z
          .object({
            name: z.enum(["renderer.mjs", "renderer.css"]),
            sha256: z.string().regex(/^[a-f0-9]{64}$/u),
            bytes: z.number().int().min(1).max(10_000_000),
          })
          .strict(),
      )
      .max(64)
      .refine(
        (files) =>
          new Set(files.map((file) => `${file.name}:${file.sha256}`)).size ===
          files.length,
      ),
  })
  .strict()

/** Release-owned immutable copies only; never a caller-provided file path. */
function readRetainedRuntime(directory: string, digest: string, name: string) {
  if (!/^[a-f0-9]{64}$/u.test(digest)) {
    return null
  }

  const retained = path.join(directory, "retained")

  if (!fs.lstatSync(retained).isDirectory()) {
    return null
  }

  const registryPath = path.join(retained, "manifest.json")
  const registryStat = fs.lstatSync(registryPath)

  if (!registryStat.isFile() || registryStat.size > retainedRegistryLimit) {
    return null
  }

  const registry = fs.readFileSync(registryPath)

  if (registry.length > retainedRegistryLimit) {
    return null
  }

  const parsed = retainedRegistrySchema.safeParse(
    JSON.parse(registry.toString("utf8")),
  )

  if (!parsed.success) {
    return null
  }

  const file = parsed.data.files.find(
    (entry) => entry.name === name && entry.sha256 === digest,
  )

  if (!file) {
    return null
  }

  const versionDirectory = path.join(retained, file.sha256)

  if (!fs.lstatSync(versionDirectory).isDirectory()) {
    return null
  }

  const filename = path.join(versionDirectory, file.name)
  const stat = fs.lstatSync(filename)

  if (!stat.isFile() || stat.size !== file.bytes) {
    return null
  }

  const bytes = fs.readFileSync(filename)

  if (
    bytes.length !== file.bytes ||
    createHash("sha256").update(bytes).digest("hex") !== file.sha256
  ) {
    return null
  }

  return {
    bytes,
    type: name.endsWith(".css")
      ? "text/css; charset=utf-8"
      : "text/javascript; charset=utf-8",
  }
}

/** Current first-party runtime or verified release-retained immutable artifacts. */
export function readApplicationPreviewRuntime(digest: string, name: string) {
  if (!build.available || !["renderer.mjs", "renderer.css"].includes(name)) {
    return null
  }

  const file = (
    build.files as Array<{ name: string; bytes: number; sha256: string }>
  ).find((entry) => entry.name === name && entry.sha256 === digest)

  const directories = process.env.TADAZZ_APPLICATION_PREVIEW_DIR
    ? [process.env.TADAZZ_APPLICATION_PREVIEW_DIR]
    : [
        ...(typeof import.meta.dirname === "string"
          ? [
              path.resolve(
                import.meta.dirname,
                "../../../../extensions/dist/application-preview",
              ),
            ]
          : []),
        "/app/web/tadazz-application-runtime",
      ]
  for (const directory of directories) {
    try {
      if (!file) {
        const retained = readRetainedRuntime(directory, digest, name)

        if (retained) {
          return retained
        }

        continue
      }

      const filename = path.join(directory, file.name)

      if (!fs.lstatSync(filename).isFile()) {
        continue
      }

      const bytes = fs.readFileSync(filename)

      if (
        bytes.length !== file.bytes ||
        createHash("sha256").update(bytes).digest("hex") !== file.sha256
      ) {
        continue
      }

      return {
        bytes,
        type: name.endsWith(".css")
          ? "text/css; charset=utf-8"
          : "text/javascript; charset=utf-8",
      }
    } catch {
      /* Try the fixed packaged application directory. */
    }
  }

  return null
}
