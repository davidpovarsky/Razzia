import { afterEach, expect, it, vi } from "vitest"
import { atelierPhotos } from "./atelier-photos"
vi.mock("@razzia/web/lib/request-auth", () => ({
  requestAuthHeaders: async () => new Headers(),
}))
afterEach(() => vi.unstubAllGlobals())
it("shares pending photos between reading and voting and decodes all 60 only once", async () => {
  const fetchPhoto = vi.fn(
    async () => new Response(new Blob(["test"], { type: "image/webp" })),
  )
  const decode = vi.fn(async () => {})
  vi.stubGlobal("fetch", fetchPhoto)
  vi.stubGlobal(
    "Image",
    class {
      decode = decode
    },
  )
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/webp;base64,YQ=="
      onload = () => {}
      readAsDataURL() {
        this.onload()
      }
    },
  )
  const cache = atelierPhotos()
  const urls = Array.from({ length: 60 }, (_, i) => "/media/p" + i + ".webp")
  const warming = cache.warm(urls)
  const reading = cache.get(urls[0])
  expect(cache.get(urls[0])).toBe(reading)
  await warming
  for (const url of urls)
    expect(await cache.get(url)).toContain("data:image/webp")
  expect(fetchPhoto).toHaveBeenCalledTimes(60)
  expect(decode).toHaveBeenCalledTimes(60)
  cache.close()
})
it("retries transient failures, evicts failures and never fetches external URLs", async () => {
  const fetchPhoto = vi.fn(async () => new Response(null, { status: 503 }))
  vi.stubGlobal("fetch", fetchPhoto)
  const cache = atelierPhotos()
  expect(await cache.get("https://example.org/media/a.webp")).toBe("")
  expect(fetchPhoto).not.toHaveBeenCalled()
  expect(await cache.get("/media/a.webp")).toBe("")
  expect(fetchPhoto).toHaveBeenCalledTimes(2)
  await cache.get("/media/a.webp")
  expect(fetchPhoto).toHaveBeenCalledTimes(4)
  cache.close()
})
