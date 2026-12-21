import { getPath } from "@razzia/socket/services/config"
import {
  deleteMedia,
  listMedia,
  saveMedia,
} from "@razzia/socket/services/media"
import fs from "fs"
import { join } from "path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000",
  "hex",
)

const mediaDir = () => getPath("media")

beforeEach(() => {
  fs.rmSync(mediaDir(), { recursive: true, force: true })
})

describe("saveMedia", () => {
  it("detects the type from the content, not the file name", async () => {
    const media = await saveMedia(new File([PNG_BYTES], "Mon Image.gif"))

    expect(media.type).toBe("image")
    expect(media.name).toMatch(/^mon-image-[\w-]{8}\.png$/u)
    expect(media.url).toBe(`/media/${media.name}`)
    expect(fs.existsSync(join(mediaDir(), media.name))).toBe(true)
  })

  it("rejects files that are not an accepted media", async () => {
    await expect(
      saveMedia(new File(["<script></script>"], "evil.png")),
    ).rejects.toThrow("errors:media.invalidType")
  })
  it("retries exclusive-create collisions serially without replacing existing files", async () => {
    const originalOpen = fs.promises.open.bind(fs.promises)
    const collisions: string[] = []
    let attempts = 0
    let activeOpens = 0
    let maximumActiveOpens = 0
    const open = vi
      .spyOn(fs.promises, "open")
      .mockImplementation(async (path, flags, mode) => {
        attempts += 1
        activeOpens += 1
        maximumActiveOpens = Math.max(maximumActiveOpens, activeOpens)

        try {
          if (attempts <= 2) {
            if (typeof path !== "string") {
              throw new Error("Expected a generated media path")
            }

            fs.writeFileSync(path, "retained-existing-content")
            collisions.push(path)
          }

          return await originalOpen(path, flags, mode)
        } finally {
          activeOpens -= 1
        }
      })

    try {
      const media = await saveMedia(new File([PNG_BYTES], "collision.png"))

      expect(attempts).toBe(3)
      expect(maximumActiveOpens).toBe(1)
      expect(open.mock.calls.map(([, flags, mode]) => [flags, mode])).toEqual([
        ["wx", 0o644],
        ["wx", 0o644],
        ["wx", 0o644],
      ])
      expect(collisions).toHaveLength(2)
      for (const path of collisions) {
        expect(fs.readFileSync(path, "utf8")).toBe("retained-existing-content")
      }

      expect(fs.readFileSync(join(mediaDir(), media.name))).toEqual(PNG_BYTES)
    } finally {
      open.mockRestore()
    }
  })

  it("closes and removes only a partially written new file after a write failure", async () => {
    fs.mkdirSync(mediaDir(), { recursive: true })
    const retained = join(mediaDir(), "retained.png")
    fs.writeFileSync(retained, "retained-existing-content")
    const failure = new Error("fixture-write-failed")
    const originalOpen = fs.promises.open.bind(fs.promises)
    const originalUnlink = fs.promises.unlink.bind(fs.promises)
    const events: string[] = []
    const restoreHandles: Array<() => void> = []
    let failedPath = ""
    const unlink = vi
      .spyOn(fs.promises, "unlink")
      .mockImplementation((path) => {
        events.push("unlink")

        return originalUnlink(path)
      })
    const open = vi
      .spyOn(fs.promises, "open")
      .mockImplementation(async (path, flags, mode) => {
        if (typeof path !== "string") {
          throw new Error("Expected a generated media path")
        }

        failedPath = path
        const handle = await originalOpen(path, flags, mode)
        const originalWrite = handle.writeFile.bind(handle)
        const originalClose = handle.close.bind(handle)
        const write = vi
          .spyOn(handle, "writeFile")
          .mockImplementation(async (data, options) => {
            events.push("write")
            await originalWrite(data, options)
            throw failure
          })
        const close = vi.spyOn(handle, "close").mockImplementation(() => {
          events.push("close")

          return originalClose()
        })
        restoreHandles.push(
          () => write.mockRestore(),
          () => close.mockRestore(),
        )

        return handle
      })

    try {
      await expect(
        saveMedia(new File([PNG_BYTES], "partial.png")),
      ).rejects.toBe(failure)
      expect(open).toHaveBeenCalledTimes(1)
      expect(events).toEqual(["write", "close", "unlink"])
      expect(unlink).toHaveBeenCalledExactlyOnceWith(failedPath)
      expect(fs.existsSync(failedPath)).toBe(false)
      expect(fs.readFileSync(retained, "utf8")).toBe(
        "retained-existing-content",
      )
    } finally {
      open.mockRestore()
      unlink.mockRestore()
      for (const restore of restoreHandles) {
        restore()
      }
    }
  })
})

describe("listMedia", () => {
  it("only lists accepted media files", async () => {
    const media = await saveMedia(new File([PNG_BYTES], "image.png"))

    fs.writeFileSync(join(mediaDir(), "notes.txt"), "")
    fs.writeFileSync(join(mediaDir(), "with space.png"), "")

    expect(listMedia().map((m) => m.name)).toEqual([media.name])
  })
})

describe("deleteMedia", () => {
  it("deletes an uploaded media", async () => {
    const media = await saveMedia(new File([PNG_BYTES], "image.png"))

    deleteMedia(media.name)

    expect(listMedia()).toEqual([])
  })

  it.each(["../secret.png", "image.exe", "image"])(
    "rejects the name %s",
    (name) => {
      expect(() => deleteMedia(name)).toThrow("errors:media.invalidName")
    },
  )

  it("fails on a missing media", () => {
    expect(() => deleteMedia("missing.png")).toThrow("errors:media.notFound")
  })
})
