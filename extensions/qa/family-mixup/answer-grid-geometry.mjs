/** Focused Family Mix-Up card geometry regression, using the actual shared CSS. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
const require = createRequire(new URL("../../package.json", import.meta.url))
const { chromium } = require("@playwright/test")
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const familyCss = read("../../src/presentation/family-mixup/family-mixup.css")
const baseCss = [
  "../../src/presentation/tadazz-v4/full-show.css",
  "../../src/presentation/tadazz-v4/source-layout.css",
  "../../src/presentation/tadazz-v4/tadazz-v4.css",
]
  .map(read)
  .join("\n")
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
})

try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  })
  const modes = [
    ["text", "", false],
    ["results", "", false],
    ["recap", "fm-recap-world", false],
    ["question picture", "fm-with-picture", false],
    ["answer pictures", "fm-with-answer-images", true],
    [
      "question and answer pictures",
      "fm-with-picture fm-with-answer-images",
      true,
    ],
  ]
  for (const [mode, world, images] of modes) {
    async function render(count) {
      const cards = Array.from(
        { length: count },
        (_, i) =>
          '<button class="fm-choice choice-slot tz-card" data-index="' +
          i +
          '">' +
          '<span class="fm-choice-number answer-index">' +
          (i + 1) +
          "</span>" +
          '<span class="fm-choice-body answer-card"><span class="fm-answer-title">Choice ' +
          (i + 1) +
          "</span></span></button>",
      ).join("")
      await page.setContent(
        "<style>" +
          baseCss +
          "\n" +
          familyCss +
          '</style><div class="tzv4-stage" data-original-family="family-mixup" style="position:relative;inset:auto;width:1920px;height:1080px;transform:none">' +
          '<div class="fm-world ' +
          world +
          '"><div class="fm-answers answers" data-count="' +
          count +
          '" data-images="' +
          images +
          '" data-results="' +
          (mode === "results") +
          '">' +
          cards +
          "</div></div></div>",
      )

      return page.locator(".fm-choice").evaluateAll((cards) =>
        cards.map((card) => {
          const r = card.getBoundingClientRect()

          return {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            shadow: getComputedStyle(card.querySelector(".fm-choice-number"))
              .textShadow,
          }
        }),
      )
    }
    const four = await render(4)
    const three = await render(3)
    assert.equal(three.length, 3)
    assert.equal(four.length, 4)
    for (let i = 0; i < 3; i++) {
      for (const k of ["x", "y", "width", "height"]) {
        assert.ok(
          Math.abs(three[i][k] - four[i][k]) < 0.5,
          mode +
            " card " +
            (i + 1) +
            " " +
            k +
            ": " +
            JSON.stringify({ three: three[i], four: four[i] }),
        )
      }
    }
    assert.ok(
      four.every((card) => card.shadow === "none"),
      mode + " badge glow",
    )
    console.log("PASS", mode, JSON.stringify(three))
  }
} finally {
  await browser.close()
}
