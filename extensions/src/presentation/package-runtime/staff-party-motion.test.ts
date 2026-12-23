import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { showsFilmStart } from "../celebrations/StageMotionLayer"
import { preloadStaffFilmStarts } from "./staff-party-motion"

const source = (name: string) =>
  readFileSync(new URL(name, import.meta.url), "utf8")

describe("Staff Party film start", () => {
  // The finished podium flashed before its film: the poster is the last picture.
  it("shows the first picture until the film plays", () => {
    const fresh = { playable: true, held: false, ready: false }
    expect(showsFilmStart(fresh)).toBe(true)
    expect(showsFilmStart({ ...fresh, coldElapsedMs: 200 })).toBe(true)
  })
  it("keeps the finished picture when no film will play from the start", () => {
    const fresh = { playable: true, held: false, ready: false }
    expect(showsFilmStart({ ...fresh, playable: false })).toBe(false)
    expect(showsFilmStart({ ...fresh, held: true })).toBe(false)
    expect(showsFilmStart({ ...fresh, coldElapsedMs: 2000 })).toBe(false)
  })
  it("holds the loaded pictures, so that none is fetched again", () => {
    const made: string[] = []
    vi.stubGlobal(
      "Image",
      class {
        set src(url: string) {
          made.push(url)
        }
      },
    )
    preloadStaffFilmStarts()
    preloadStaffFilmStarts()
    vi.unstubAllGlobals()
    expect(made).toHaveLength(6)
    expect(source("./staff-party-motion.tsx")).toContain(
      "heldFilmStarts.push(image)",
    )
  })
  it("has a first picture for every film", () => {
    const films = source("./staff-party-motion.tsx").match(/"0\d-[\w-]+"/gu)
    expect(films).toHaveLength(5)
    for (const film of films ?? []) {
      expect(
        existsSync(
          new URL(
            `../../../../packages/web/public/tadazz-show/celebrations/staff-party-original/1.3.0/film-start/${film.slice(1, -1)}.webp`,
            import.meta.url,
          ),
        ),
      ).toBe(true)
    }
  })
})
