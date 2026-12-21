import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const require = createRequire(
  process.env.TADAZZ_QA_PACKAGE ??
    new URL("../../package.json", import.meta.url),
)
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

try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  })
  const stage = (dir, family, body) =>
    `<style>${css}</style><div dir="${dir}" class="tzv4-stage" ${family ? 'data-original-family="family-mixup"' : ""} style="position:relative;inset:auto;width:1920px;height:1080px;transform:none">${body}</div>`
  for (const family of [true, false]) {
    for (const dir of ["ltr", "rtl"]) {
      const cards = Array.from(
        { length: 4 },
        (_, i) =>
          `<button class="choice-slot tz-card ${family ? "fm-choice" : "is-text-answer"}" data-v4-choice="${i}" data-index="${i}" data-result="true"><span class="answer-index ${family ? "fm-choice-number" : ""}">${i + 1}</span><span class="answer-card ${family ? "fm-choice-body" : ""}"><span class="answer-title ${family ? "fm-answer-title" : ""}">${dir === "rtl" ? "תשובה" : "Answer"} ${i + 1}</span></span><span class="fm-choice-results"><span class="fm-result-line"><span class="result-percentage">${(i + 1) * 10}%</span></span></span></button>`,
      ).join("")
      await page.setContent(
        stage(
          dir,
          family,
          `<div class="${family ? "fm-world fm-question-world" : ""}"><div class="answers ${family ? "fm-answers" : "text-answers"}" data-count="4" data-images="false" data-results="true">${cards}</div></div>`,
        ),
      )
      const boxes = await page
        .locator("[data-v4-choice]")
        .evaluateAll((nodes) =>
          nodes.map((n) => {
            const r = n.getBoundingClientRect()
            const c = (el) => {
              const b = el.getBoundingClientRect()

              return b.x + b.width / 2
            }

            return {
              x: r.x,
              y: r.y,
              center: r.x + r.width / 2,
              index: n.dataset.index,
              badge: c(n.querySelector(".answer-index")),
              percent: c(n.querySelector(".result-percentage")),
              align: getComputedStyle(n.querySelector(".answer-title"))
                .textAlign,
            }
          }),
        )
      assert.deepEqual(
        boxes.map((b) => b.index),
        ["0", "1", "2", "3"],
      )
      for (const [a, b] of [
        [0, 1],
        [2, 3],
      ]) {
        assert.ok(
          dir === "rtl" ? boxes[a].x > boxes[b].x : boxes[a].x < boxes[b].x,
          JSON.stringify({ family, dir, boxes }),
        )
      }
      assert.ok(boxes[0].y < boxes[2].y)
      for (const b of boxes) {
        assert.ok(
          dir === "rtl" ? b.badge > b.center : b.badge < b.center,
          JSON.stringify({ family, dir, b }),
        )

        if (dir === "rtl") {
          assert.ok(b.percent < b.center, JSON.stringify({ family, dir, b }))
          assert.equal(b.align, "right")
        }
      }
      console.log(
        "PASS choice geometry",
        family ? "Family" : "Classic",
        dir,
        JSON.stringify(boxes),
      )
    }
  }
  for (const variant of [
    "fm-event",
    "fm-event fm-calm fm-feature-event fm-refined-interim",
    "fm-feature-winner fm-calm",
  ]) {
    for (const dir of ["ltr", "rtl"]) {
      let art = "fm-emblem fm-emblem-hero"

      if (variant.includes("winner")) {
        art = "fm-feature-art fm-trophy-art"
      } else if (variant.includes("refined")) {
        art = "fm-feature-art"
      }

      await page.setContent(
        stage(
          dir,
          true,
          `<div class="fm-world ${variant}"><section class="fm-event-copy"><h1 class="fm-event-title">Title</h1><p class="fm-event-sub">Subtitle</p></section><div class="${art}"></div></div>`,
        ),
      )
      const r = await page.evaluate(() => {
        const center = (s) => {
          const b = document.querySelector(s).getBoundingClientRect()

          return b.x + b.width / 2
        }

        return {
          copy: center(".fm-event-copy"),
          art: center(".fm-feature-art,.fm-emblem-hero"),
          align: getComputedStyle(document.querySelector(".fm-event-title"))
            .textAlign,
        }
      })
      assert.ok(
        dir === "rtl" ? r.copy > r.art : r.copy < r.art,
        JSON.stringify(r),
      )
      assert.equal(r.align, dir === "rtl" ? "right" : "left")
      console.log("PASS event geometry", variant, dir, JSON.stringify(r))
    }
  }
  for (const dir of ["ltr", "rtl"]) {
    await page.setContent(
      stage(
        dir,
        true,
        '<div class="fm-world fm-feature-board fm-calm"><header class="fm-board-heading">Leaderboard</header><div class="fm-board">Scores</div><div class="fm-feature-art fm-trophy-art"></div></div>',
      ),
    )
    const r = await page.evaluate(() => {
      const center = (s) => {
        const b = document.querySelector(s).getBoundingClientRect()

        return b.x + b.width / 2
      }

      return {
        title: center(".fm-board-heading"),
        board: center(".fm-board"),
        art: center(".fm-feature-art"),
      }
    })
    assert.ok(
      dir === "rtl"
        ? r.title > r.art && r.board > r.art
        : r.title < r.art && r.board < r.art,
      JSON.stringify(r),
    )
    console.log("PASS leaderboard", dir, JSON.stringify(r))
  }
} finally {
  await browser.close()
}
