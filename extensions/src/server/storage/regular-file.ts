import fs from "node:fs"

/** Read the opened regular file, never a final-component link or a device. */
export function readRegularFile(
  filePath: string,
  maxBytes?: number,
): Buffer | null {
  let descriptor: number | undefined = undefined

  try {
    if (!fs.lstatSync(filePath).isFile()) {
      return null
    }

    descriptor = fs.openSync(
      filePath,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )

    const stat = fs.fstatSync(descriptor)

    if (!stat.isFile()) {
      return null
    }

    if (maxBytes === undefined) {
      return fs.readFileSync(descriptor)
    }

    if (stat.size < 1 || stat.size > maxBytes) {
      return null
    }

    const buffer = Buffer.alloc(stat.size)
    let offset = 0

    while (offset < buffer.length) {
      const read = fs.readSync(
        descriptor,
        buffer,
        offset,
        buffer.length - offset,
        null,
      )

      if (read === 0) {
        return null
      }

      offset += read
    }

    return fs.fstatSync(descriptor).size === stat.size ? buffer : null
  } catch {
    return null
  } finally {
    if (descriptor !== undefined) {
      fs.closeSync(descriptor)
    }
  }
}
