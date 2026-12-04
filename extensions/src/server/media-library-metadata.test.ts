import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createDefaultQuizExtrasV2 } from "../core/index"
import { associateMediaWithShow } from "./media-library"
import { readSidecar, writeSidecar } from "./storage/sidecar"

describe("shared media metadata uses the existing strict sidecar association", () => {
  let root = ""
  const getPath = (name = "") => path.join(root, name)
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-media-metadata-"))
    writeSidecar(getPath, "metadata-show", {
      ...createDefaultQuizExtrasV2(
        "metadata-show",
        ["00000000-0000-4000-8000-000000000001"],
        "a".repeat(64),
      ),
      revision: 7,
      mediaCatalog: [
        {
          name: "custom.wav",
          url: "/media/custom.wav",
          type: "audio",
          addedAt: 100,
        },
      ],
    })
    expect(readSidecar(getPath, "metadata-show")).not.toBeNull()
  })
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }))
  it("updates only explicit library details, preserving the original catalogue identity and show", () => {
    const before = readSidecar(getPath, "metadata-show")!
    associateMediaWithShow(getPath, "metadata-show", {
      name: "custom.wav",
      url: "/media/custom.wav",
      type: "audio",
      addedAt: 999,
      library: {
        category: "music",
        mood: "Calm",
        tags: ["Finale"],
        durationSeconds: 3.25,
        loop: true,
      },
    })
    const after = readSidecar(getPath, "metadata-show")!
    expect(after.mediaCatalog).toHaveLength(1)
    expect(after.mediaCatalog![0]).toMatchObject({
      addedAt: 100,
      library: {
        category: "music",
        mood: "Calm",
        tags: ["Finale"],
        durationSeconds: 3.25,
        loop: true,
      },
    })
    expect(after.mediaCatalog![0].library?.seamlessLoop).toBeUndefined()
    expect({ ...after, mediaCatalog: [] }).toEqual({
      ...before,
      mediaCatalog: [],
    })
  })
  it("does not apply metadata from a different URL sharing a filename", () => {
    associateMediaWithShow(getPath, "metadata-show", {
      name: "custom.wav",
      url: "/media/other.wav",
      type: "audio",
      library: { mood: "Wrong file" },
    })
    expect(
      readSidecar(getPath, "metadata-show")!.mediaCatalog![0].library,
    ).toBeUndefined()
  })
  it("retains upload transport projection while persisting valid metadata", () => {
    const uploaded = {
      name: "new.wav",
      url: "/media/new.wav",
      type: "audio" as const,
      library: { category: "sfx" as const, loop: false },
      format: "wav",
      size: 1234,
    }
    associateMediaWithShow(getPath, "metadata-show", uploaded)
    const row = readSidecar(getPath, "metadata-show")!.mediaCatalog!.find(
      (item) => item.name === "new.wav",
    )!
    expect(row.library).toEqual({ category: "sfx", loop: false })
    expect(row).not.toHaveProperty("format")
    expect(row).not.toHaveProperty("size")
  })
  it("rejects invalid metadata before changing persistent catalogue state", () => {
    const before = readSidecar(getPath, "metadata-show")
    expect(() =>
      associateMediaWithShow(getPath, "metadata-show", {
        name: "custom.wav",
        url: "/media/custom.wav",
        type: "audio",
        library: { tags: ["x".repeat(49)] },
      }),
    ).toThrow()
    expect(readSidecar(getPath, "metadata-show")).toEqual(before)
  })
})
