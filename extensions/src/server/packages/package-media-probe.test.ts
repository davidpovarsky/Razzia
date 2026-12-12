import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import { execFileSync } from "node:child_process"
import { probePackageMedia } from "../../../qa/package-media-probe"
import { createPackageFixture } from "../../testkit/package-fixtures"
import { unpackPackage } from "./archive"

vi.mock("node:child_process", () => ({
  execFileSync: vi.fn<typeof execFileSync>(),
}))

const run = vi.mocked(execFileSync)

function packageFixture() {
  return unpackPackage(createPackageFixture("theme").bytes)
}

beforeEach(() => {
  vi.stubEnv("TADAZZ_BUILD_SANDBOX", "1")
  run.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("package media decoder version admission", () => {
  it.each(["5.1.9", "5.1.9-0+deb12u1"])(
    "admits both pinned %s banners before the existing media probe",
    (version) => {
      const createDirectory = vi.spyOn(fs, "mkdtempSync")
      const removeDirectory = vi.spyOn(fs, "rmdirSync")
      run.mockImplementation((tool, args) => {
        if (args?.[0] === "-version") {
          return `${tool} version ${version} Copyright FFmpeg developers\nconfiguration: synthetic unit fixture\n`
        }

        if (tool === "ffprobe") {
          return JSON.stringify({
            streams: [{ codec_type: "video", width: 64, height: 64 }],
            format: { duration: "0" },
          })
        }

        return Buffer.alloc(0)
      })
      probePackageMedia(packageFixture())
      const versionOptions = {
        timeout: 5000,
        maxBuffer: 100_000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }
      expect(run).toHaveBeenNthCalledWith(
        1,
        "ffmpeg",
        ["-version"],
        versionOptions,
      )
      expect(run).toHaveBeenNthCalledWith(
        2,
        "ffprobe",
        ["-version"],
        versionOptions,
      )
      expect(createDirectory).toHaveBeenCalledTimes(1)
      expect(removeDirectory).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    ["ffmpeg", "ffmpeg version 6.1.1-3ubuntu5 Copyright FFmpeg developers"],
    ["ffprobe", "ffprobe version 6.1.1-3ubuntu5 Copyright FFmpeg developers"],
    ["ffmpeg", "ffmpeg version 5.1.90 Copyright FFmpeg developers"],
    ["ffprobe", "ffprobe version 5.1.9.1 Copyright FFmpeg developers"],
    ["ffmpeg", ""],
    ["ffprobe", ""],
    ["ffmpeg", "ffprobe version 5.1.9 Copyright FFmpeg developers"],
    ["ffprobe", "ffmpeg version 5.1.9 Copyright FFmpeg developers"],
  ] as const)(
    "rejects an unpinned or missing %s banner: %s",
    (tool, banner) => {
      const createDirectory = vi.spyOn(fs, "mkdtempSync")
      run.mockImplementation((command) =>
        command === tool
          ? banner
          : `${command} version 5.1.9 Copyright FFmpeg developers\n`,
      )

      expect(() => probePackageMedia(packageFixture())).toThrow(
        `Pinned ${tool} 5.1.9 required`,
      )
      expect(createDirectory).not.toHaveBeenCalled()
      expect(run).toHaveBeenCalledTimes(tool === "ffmpeg" ? 1 : 2)
    },
  )

  it.each([
    ["ffmpeg", "ENOENT"],
    ["ffprobe", "EXIT_1"],
    ["ffmpeg", "ETIMEDOUT"],
    ["ffprobe", "ENOBUFS"],
  ] as const)(
    "propagates %s version-command failure %s before media work",
    (tool, code) => {
      const failure = Object.assign(
        new Error("Synthetic decoder command failed"),
        {
          code,
        },
      )
      const createDirectory = vi.spyOn(fs, "mkdtempSync")
      run.mockImplementation((command) => {
        if (command === tool) {
          throw failure
        }

        return `${command} version 5.1.9 Copyright FFmpeg developers\n`
      })

      expect(() => probePackageMedia(packageFixture())).toThrow(failure)
      expect(createDirectory).not.toHaveBeenCalled()
      expect(run).toHaveBeenCalledTimes(tool === "ffmpeg" ? 1 : 2)
    },
  )

  it("preserves sandbox rejection before either version command", () => {
    vi.stubEnv("TADAZZ_BUILD_SANDBOX", "0")

    expect(() => probePackageMedia(packageFixture())).toThrow(
      "Decoder sandbox required",
    )
    expect(run).not.toHaveBeenCalled()
  })
})
