import fs from "node:fs"

/** Read the opened regular file, never a final-component link or a device. */
export function readRegularFile(filePath: string): Buffer | null {
  let descriptor: number | undefined = undefined

  try {
    if (!fs.lstatSync(filePath).isFile()) {
      return null
    }

    descriptor = fs.openSync(
      filePath,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )

    if (!fs.fstatSync(descriptor).isFile()) {
      return null
    }

    return fs.readFileSync(descriptor)
  } catch {
    return null
  } finally {
    if (descriptor !== undefined) {
      fs.closeSync(descriptor)
    }
  }
}
