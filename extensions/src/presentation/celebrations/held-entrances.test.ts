import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ThroughTheYearsScene } from "./ThroughTheYearsMotion"

const css = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/\s+/gu, " ")
const heldDelay = (sheet: string, selector: string) =>
  [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .filter(
      ([, rule, body]) =>
        rule.includes(selector) &&
        /paused/u.test(rule) &&
        body.includes("animation-delay"),
    )
    .map(([, , body]) => Number(/animation-delay: (-?\d+)ms/u.exec(body)?.[1]))

// A paused entrance stays on the step it was given. Held at its first step it
// is invisible for as long as the show is paused.
describe("Entrances on a stage that opens while paused", () => {
  it.each([
    [
      "Perfect Pair title",
      "../perfect-pair-instructions/perfect-pair-motion.css",
      ".pp-motion__copy",
      /pp-motion-rise (\d+)ms()/u,
    ],
    [
      "The Big 12 rosette",
      "./big12-redesign.css",
      ".big12-rosette",
      /big12-rosette-reveal (\d+)ms (\d+)ms/u,
    ],
    [
      "Through the Years guide",
      "./through-the-years.css",
      ".game-guide li",
      /through-years-instruction-in (\d+)ms()/u,
    ],
  ])("holds the finished %s", (_name, path, selector, entrance) => {
    const sheet = css(path)
    const [, length, delay] = entrance.exec(sheet)!
    const [held] = heldDelay(sheet, selector)
    expect(held).toBeLessThanOrEqual(-(Number(length) + Number(delay)))
  })

  it("never reveals the Perfect Pair podium names early", () => {
    expect(
      heldDelay(
        css("../perfect-pair-instructions/perfect-pair-motion.css"),
        ".pp-podium__entry",
      ),
    ).toEqual([])
  })

  it("keeps the tribute photo at the moment the show was paused", () => {
    const photo = (paused: boolean, elapsedMs: number) =>
      /--years-photo-delay:(-?\d+)ms/u.exec(
        renderToStaticMarkup(
          createElement(ThroughTheYearsScene, {
            clip: "tribute",
            paused,
            elapsedMs,
            scene: {
              kind: "transition",
              title: "Mazel Tov!",
              throughTheYearsPhoto: "/photo.png",
            },
          }),
        ),
      )?.[1]

    expect(photo(true, 1000)).toBe("3000")
    expect(photo(true, 10000)).toBe("-6000")
    expect(photo(false, 10000)).toBe("0")
    expect(css("./through-the-years.css")).toContain(
      '.tzv4-stage[data-reduced-motion="true"] .through-years-photo { animation: none; }',
    )
  })
})
