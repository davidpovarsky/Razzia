import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readRegularFile } from "./regular-file"

let directory = ""
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "regular-media-"))
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(directory, { recursive: true, force: true })
})

describe("regular media file boundary", () => {
  it("reads ordinary media and rejects missing files, directories and links", () => {
    const file = path.join(directory, "asset.json")
    const link = path.join(directory, "link.json")
    fs.writeFileSync(file, "owned media")
    fs.symlinkSync(file, link)
    expect(readRegularFile(file)?.toString()).toBe("owned media")
    expect(readRegularFile(link)).toBeNull()
    expect(readRegularFile(directory)).toBeNull()
    expect(readRegularFile(path.join(directory, "missing"))).toBeNull()
  })

  it.skipIf(process.platform === "win32")(
    "cannot follow a link swapped in after the regular-file check",
    () => {
      const media = path.join(directory, "asset.json")
      const privateFile = path.join(directory, "private.json")
      fs.writeFileSync(media, "owned media")
      fs.writeFileSync(privateFile, "outside resource")
      const originalOpen = fs.openSync.bind(fs)
      vi.spyOn(fs, "openSync").mockImplementation((name, flags, mode) => {
        if (name === media) {
          fs.unlinkSync(media)
          fs.symlinkSync(privateFile, media)
        }

        return originalOpen(name, flags, mode)
      })
      expect(readRegularFile(media)).toBeNull()
      expect(fs.readFileSync(privateFile, "utf8")).toBe("outside resource")
    },
  )
})
