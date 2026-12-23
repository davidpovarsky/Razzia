/**
 * Opens every catalogue game in a real browser and reads every answer in every
 * phase. Fails when a word is drawn on two lines, or when the answers of one
 * question change size between voting and results.
 *
 *   node --import tsx qa/answer-word-scan.mjs <site origin> [game ...]
 *
 * jsdom has no layout, so a unit test cannot see a cut word.
 */
import { chromium } from "@playwright/test"
import { publicDemoCatalogue } from "../src/core/show-library/public-demo-catalogue"

const [origin = "http://127.0.0.1:4758", ...only] = process.argv.slice(2)
const games = only.length
  ? only
  : [...new Set([...publicDemoCatalogue.map(({ id }) => id), "staff-party"])]

/** Runs in the page: answers may sit in a ShadowRoot or in a package frame. */
function readAnswers() {
  const all = []
  const visit = (root) => {
    for (const element of root.querySelectorAll("*")) {
      all.push(element)

      if (element.shadowRoot) {
        visit(element.shadowRoot)
      }
    }
  }
  visit(document)
  const labels = all.filter(
    (element) =>
      element.matches(
        "[data-stage-answer-copy], [data-tadazz-answer-content] > span",
      ) &&
      element.textContent.trim() &&
      element.checkVisibility({ visibilityProperty: true }) &&
      element.getBoundingClientRect().width > 4,
  )
  const results = all.some(
    (element) =>
      element.matches(
        ".result-percentage, .photo-choice-result, [data-tadazz-result]",
      ) &&
      element.textContent.includes("%") &&
      element.checkVisibility({ visibilityProperty: true }),
  )

  return {
    results,
    answers: labels.map((label) => {
      const cut = []
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)

      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of node.textContent.matchAll(
          /[^\s\-\u2010-\u2014/]+/gu,
        )) {
          const range = document.createRange()
          range.setStart(node, match.index)
          range.setEnd(node, match.index + match[0].length)
          const lines = [...range.getClientRects()].filter(
            ({ width }) => width > 0.5,
          )

          if (
            lines.some(
              ({ top }) => Math.abs(top - lines[0].top) > lines[0].height / 2,
            )
          ) {
            cut.push(match[0])
          }
        }
      }

      return {
        text: label.textContent.trim(),
        size: Number.parseFloat(getComputedStyle(label).fontSize),
        cut,
      }
    }),
  }
}

// Package games need the staged runtime: its https names map to a local port.
const edge = process.env.EDGE_PORT
const browser = await chromium.launch({
  args: [
    "--disable-dev-shm-usage",
    ...(edge
      ? [
          `--host-resolver-rules=MAP tadazz.com:443 127.0.0.1:${edge}, MAP www.tadazz.com:443 127.0.0.1:${edge}`,
        ]
      : []),
  ],
})
const faults = []
const watchMs = Number(process.env.WATCH_MS ?? 420000)
let checked = 0

function report(fault) {
  const line = JSON.stringify(fault)

  if (!faults.some((known) => JSON.stringify(known) === line)) {
    faults.push(fault)
  }
}

/** Package stages do not name their slide: wait until readings stand still. */
async function settled(page) {
  let last = ""

  for (let still = 0, tries = 0; still < 3 && tries < 30; tries += 1) {
    await page.waitForTimeout(400)
    const state = await Promise.all(
      page
        .frames()
        .map((frame) => frame.evaluate(readAnswers).catch(() => null)),
    )
    const next = JSON.stringify(state)
    still = next === last ? still + 1 : 0
    last = next
  }
}

async function scan(game) {
  const page = await browser.newPage({
    ignoreHTTPSErrors: Boolean(edge),
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
  })
  let seen = 0

  try {
    await page.goto(`${origin}/?view=preview&game=${game}`, {
      waitUntil: "domcontentloaded",
    })
    const picker = page.getByTestId("game-preview-slide-picker")
    const stepped = await picker
      .waitFor({ timeout: 45000 })
      .then(() => true)
      .catch(() => false)
    let voting = null
    const read = async (slide) => {
      for (const frame of page.frames()) {
        const state = await frame.evaluate(readAnswers).catch(() => null)

        if (!state?.answers.length) {
          continue
        }

        seen += state.answers.length
        const phase = state.results ? "results" : "answers"

        for (const { text, size, cut } of state.answers) {
          if (cut.length) {
            report({ game, slide, phase, fault: "cut word", cut, text, size })
          }
        }

        const key = JSON.stringify(state.answers.map(({ text }) => text))
        const [{ size }] = state.answers

        if (!state.results) {
          voting = { key, size }
        } else if (voting?.key === key && Math.abs(voting.size - size) > 0.6) {
          report({
            game,
            slide,
            phase,
            fault: "size changed",
            from: voting.size,
            to: size,
            text: state.answers.map(({ text }) => text).join(" | "),
          })
        }
      }
    }

    if (stepped) {
      await page
        .locator('[data-preview-ready="true"]')
        .first()
        .waitFor({ timeout: 45000 })
      const slides = await picker
        .locator("option")
        .evaluateAll((options) => options.map(({ value }) => value))

      const native = await page.locator("[data-preview-chapter-index]").count()

      for (const slide of slides) {
        await picker.selectOption(slide)

        if (native) {
          await page
            .locator(
              `[data-preview-ready="true"][data-preview-chapter-index="${slide}"]`,
            )
            .first()
            .waitFor({ timeout: 30000 })
            .catch(() => {
              // The closing curtain never reports itself as settled.
              if (slide !== slides.at(-1)) {
                report({ game, slide, fault: "slide not ready" })
              }
            })
          await page.waitForTimeout(350)
        } else {
          await settled(page)
        }

        await read(slide)
      }
    } else {
      // Office Plot Twist has no slide list; it plays through by itself.
      const end = Date.now() + watchMs

      while (Date.now() < end) {
        await read("playing")
        await page.waitForTimeout(500)
      }
    }

    if (!seen) {
      faults.push({ game, fault: "no answers found" })
    }
  } catch (error) {
    faults.push({
      game,
      fault: "not scanned",
      error: String(error).slice(0, 200),
    })
  } finally {
    await page.close()
  }

  checked += seen
  console.log(
    `${game}: ${seen} answers, ${faults.filter((item) => item.game === game).length} faults`,
  )
}

// Most of the time goes to waiting for real result animations, so a few games
// play side by side. Nothing is skipped.
const queue = [...games]
await Promise.all(
  Array.from({ length: Number(process.env.JOBS ?? 5) }, async () => {
    for (let game = queue.shift(); game; game = queue.shift()) {
      await scan(game)
    }
  }),
)
await browser.close()

for (const fault of faults) {
  console.log(JSON.stringify(fault))
}
console.log(
  `${checked} answers in ${games.length} games, ${faults.length} faults`,
)
process.exitCode = faults.length ? 1 : 0
