import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createExtensionRoutes } from "./routes"

let directory = ""
const lottie = {
  v: "5.7.4",
  fr: 30,
  ip: 0,
  op: 60,
  w: 100,
  h: 100,
  assets: [],
  layers: [
    {
      ind: 1,
      ty: 4,
      sr: 1,
      ip: 0,
      op: 60,
      st: 0,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [],
    },
  ],
}
const app = () =>
  createExtensionRoutes({
    getPath: (subPath = "") => path.join(directory, subPath),
    getQuizzById: () => {
      throw new Error("unused")
    },
    saveQuizz: () => ({ id: "unused" }),
    updateQuizz: () => ({ id: "unused" }),
    deleteQuizz: () => undefined,
  })
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "lottie-file-security-"))
  fs.mkdirSync(path.join(directory, "media"))
})
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

describe("Lottie API file safety", () => {
  it("preserves upload, playback and deletion of supported animations", async () => {
    const routes = app()
    const upload = await routes.request("/lottie", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "fixture.json", content: lottie }),
    })
    expect(upload.status).toBe(201)
    const body = (await upload.json()) as { name: string }
    expect((await routes.request(`/lottie/${body.name}`)).status).toBe(200)
    expect(
      (await routes.request(`/lottie/${body.name}`, { method: "DELETE" }))
        .status,
    ).toBe(204)
  })

  it("does not read or delete symbolic-link targets", async () => {
    const outside = path.join(directory, "outside.json")
    fs.writeFileSync(outside, JSON.stringify(lottie))
    fs.symlinkSync(outside, path.join(directory, "media", "linked.json"))
    const routes = app()
    expect((await routes.request("/lottie/linked.json")).status).toBe(404)
    expect(
      (await routes.request("/lottie/linked.json", { method: "DELETE" }))
        .status,
    ).toBe(404)
    expect(fs.existsSync(outside)).toBe(true)
    expect(
      fs
        .lstatSync(path.join(directory, "media", "linked.json"))
        .isSymbolicLink(),
    ).toBe(true)
  })
})
