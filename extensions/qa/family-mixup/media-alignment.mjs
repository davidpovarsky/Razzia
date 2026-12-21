import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const require = createRequire(new URL("../../package.json", import.meta.url))
const { chromium } = require("@playwright/test")
const css = [
  "../../src/presentation/tadazz-v4/full-show.css",
  "../../src/presentation/tadazz-v4/source-layout.css",
  "../../src/presentation/tadazz-v4/tadazz-v4.css",
  "../../src/presentation/family-mixup/family-mixup.css",
]
  .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
  .join("\n")
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
})
const image =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='150'%3E%3Crect width='300' height='150' fill='gold'/%3E%3C/svg%3E"

try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  })
  for (const dir of ["ltr", "rtl"]) {
    for (const images of [false, true]) {
      for (const count of [2, 3, 4, 5]) {
        const cards = Array.from(
          { length: count },
          (_, i) =>
            `<button class="fm-choice choice-slot tz-card photo-option" data-v4-choice="${i}" data-index="${i}"><span class="fm-choice-number answer-index">${i + 1}</span><span class="fm-choice-body answer-card">${images ? `<img class="fm-answer-image answer-image" src="${image}">` : ""}<span class="fm-answer-title answer-title">Answer ${i + 1}</span></span><span class="fm-choice-results"><span class="fm-result-line"><span class="result-percentage">25%</span></span></span></button>`,
        ).join("")
        await page.setContent(
          `<style>body{margin:0}${css}</style><div class="tzv4-stage" dir="${dir}" data-v4-scene="vote-locked" data-original-family="family-mixup" style="position:relative;inset:auto;width:1920px;height:1080px;transform:none"><div class="fm-world fm-question-world fm-with-picture ${images ? "fm-with-answer-images" : ""}"><section class="fm-question q-frame photo-question-panel" data-answer-count="${count}">Question</section><img class="fm-question-image photo-question-img" src="${image}"><div class="fm-answers answers photo-options" data-count="${count}" data-images="${images}" data-results="false">${cards}</div><div class="fm-round-pill">Round 3 · Question 14</div><div class="fm-clock">00:20</div><div class="fm-status">Voting closed</div></div></div>`,
        )
        const result = await page.evaluate(() => {
          const box = (el) => {
            const r = el.getBoundingClientRect()

            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
            }
          }
          const photo = document.querySelector(".fm-question-image")
          const cardBounds = Array.from(
            document.querySelectorAll(".fm-choice"),
          ).map(box)

          return {
            photo: box(photo),
            fit: getComputedStyle(photo).objectFit,
            top: Math.min(...cardBounds.map((r) => r.top)),
            bottom: Math.max(...cardBounds.map((r) => r.bottom)),
            clock: box(document.querySelector(".fm-clock")),
            round: box(document.querySelector(".fm-round-pill")),
            status: box(document.querySelector(".fm-status")),
          }
        })
        assert.equal(result.fit, "contain")
        assert.ok(
          Math.abs(result.top - result.photo.top) < 1,
          JSON.stringify({ dir, images, count, result }),
        )
        assert.ok(
          Math.abs(result.bottom - result.photo.bottom) < 1,
          JSON.stringify({ dir, images, count, result }),
        )
        assert.ok(
          result.round.right < result.clock.left,
          JSON.stringify(result),
        )
        assert.ok(result.status.top > result.bottom, JSON.stringify(result))
        console.log(
          "PASS media alignment",
          dir,
          images,
          count,
          JSON.stringify(result),
        )
      }
    }
  }
} finally {
  await browser.close()
}
