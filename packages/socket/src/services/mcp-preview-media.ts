import fs from "node:fs"
import { z } from "zod"
import { ownedMediaPath } from "@razzia/extensions/core"
import {
  readAccountPreviewAssets,
  PackageError,
  type McpPreviewMediaClaim,
} from "@razzia/extensions/server"
import { accountsEnabled, withAccountSync } from "./account-scope"
import { getPath } from "./config"
import { readInstalledThemeMedia } from "./theme-installation"

const rejected = () => new PackageError("PACKAGE_CAPABILITY", 403)
const types: Readonly<
  Partial<Record<string, McpPreviewMediaClaim["contentType"]>>
> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  json: "application/json",
}

/** Account is read from a signed capability or verified issuer principal, never from a path. */
export function readMcpPreviewMediaSource(ownerId: string, sourceUrl: string) {
  if (
    !accountsEnabled() ||
    !z.uuid().safeParse(ownerId).success ||
    ownedMediaPath(sourceUrl) !== sourceUrl
  ) {
    throw rejected()
  }

  return withAccountSync(ownerId, () => {
    const name = sourceUrl.slice(7)
    const contentType = types[name.split(".").at(-1)?.toLowerCase() ?? ""]

    if (!contentType) {
      throw rejected()
    }

    const [asset] = readAccountPreviewAssets(
      {
        getPath,
        readInstalledMedia: (file) => readInstalledThemeMedia(ownerId, file),
      },
      [sourceUrl],
    )
    const installed =
      /^(?:pkg_[a-f0-9]{24}|theme_[a-f0-9]{32})_[a-f0-9]{64}\./u.test(name)
    const bytes = (() => {
      if (installed) {
        const source = readInstalledThemeMedia(ownerId, name)

        if (!source) {
          throw rejected()
        }

        return source.bytes
      }

      const file = getPath(`media/${name}`)
      const noFollow =
        typeof fs.constants.O_NOFOLLOW === "number"
          ? fs.constants.O_NOFOLLOW
          : 0
      const fd = fs.openSync(file, fs.constants.O_RDONLY | noFollow)

      try {
        const before = fs.fstatSync(fd)

        if (!before.isFile() || before.size !== asset.bytes) {
          throw rejected()
        }

        const buffer = Buffer.alloc(asset.bytes + 1)
        let count = 0

        while (count < buffer.byteLength) {
          const size = fs.readSync(
            fd,
            buffer,
            count,
            buffer.byteLength - count,
            null,
          )

          if (!size) {
            break
          }

          count += size
        }

        const after = fs.fstatSync(fd)

        if (
          count !== asset.bytes ||
          after.size !== before.size ||
          after.mtimeMs !== before.mtimeMs ||
          after.ino !== before.ino
        ) {
          throw rejected()
        }

        return buffer.subarray(0, count)
      } finally {
        fs.closeSync(fd)
      }
    })()

    return { ...asset, bytes, contentType }
  })
}
