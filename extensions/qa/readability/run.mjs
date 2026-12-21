import fs from "node:fs/promises"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import crypto from "node:crypto"
const source =
  process.env.TADAZZ_READABILITY_SOURCE ||
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const require = createRequire(path.join(source, "packages/web/package.json"))
const { createServer } = await import(pathToFileURL(require.resolve("vite")))
const tailwindcss = (
  await import(pathToFileURL(require.resolve("@tailwindcss/vite")))
).default
const react = (
  await import(pathToFileURL(require.resolve("@vitejs/plugin-react")))
).default
const { chromium } = createRequire(
  path.join(source, "packages/e2e/package.json"),
)("@playwright/test")
const out = path.join(
  source,
  ".readability-qa",
  process.env.READABILITY_RUN || "browser-v1",
)
await fs.mkdir(out, { recursive: true })
const errors = []
const server = await createServer({
  configFile: false,
  root: source,
  publicDir: path.join(source, "packages/web/public"),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      react: path.dirname(require.resolve("react/package.json")),
      "react-dom": path.dirname(require.resolve("react-dom/package.json")),
      "@razzia/web": path.join(source, "packages/web/src"),
      "@razzia/extensions": path.join(source, "extensions/src"),
      "@razzia/common": path.join(source, "packages/common/src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4382,
    strictPort: true,
    fs: {
      allow: [
        source,
        "/mnt/development/projects/tadazz-explore-preview-90c839d-20261126",
      ],
    },
  },
  cacheDir: path.join(source, ".readability-qa/vite-cache"),
})
await server.listen()
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox"],
})
const page = await browser.newPage({
  viewport: { width: 1920, height: 1080 },
  reducedMotion: "reduce",
})
page.on("pageerror", (e) => errors.push(e.message))
const results = []
const report = {
  source,
  started: new Date().toISOString(),
  results,
  errors,
  sourceFiles: {},
}
for (const file of [
  "extensions/src/presentation/stage-fit-text.tsx",
  "extensions/src/presentation/tadazz-v4/components.tsx",
  "extensions/src/presentation/tadazz-v4/tadazz-v4.css",
  "extensions/src/presentation/original-themes/OriginalThemeScene.tsx",
  "extensions/src/presentation/original-themes/original-themes.css",
  "extensions/src/presentation/original-themes/approved-theme.css",
  "extensions/src/presentation/family-mixup/FamilyMixupScene.tsx",
  "extensions/src/presentation/family-mixup/family-mixup.css",
  "extensions/src/presentation/tadazz-show/guess-off-stage.css",
  "extensions/src/media/answer-button-presentation.tsx",
  "packages/web/src/features/game/components/AnswerButton.tsx",
]) {
  report.sourceFiles[file] = crypto
    .createHash("sha256")
    .update(await fs.readFile(path.join(source, file)))
    .digest("hex")
}
report.workspaceExtension = await fs.realpath(
  path.join(source, "packages/web/node_modules/@razzia/extensions"),
)

if (report.workspaceExtension !== path.join(source, "extensions")) {
  throw new Error("QA must resolve the candidate extension checkout")
}

const short = [
  "Getting everyone ready",
  "Finding missing things",
  "Last-minute changes",
  "Actually getting out the door",
]
const long = [
  "Everyone returning upstairs because somebody has forgotten the very important thing they needed to bring",
  "The cousin who promises to be ready in just one minute but is still searching for their missing shoes",
  "A completelyunexpectedverylongunbrokenanswerthatmustremainvisibleratherthangettingcutoffattheedge",
  "The whole family stopping for a photo before finally getting out of the door",
]
const hebrew = [
  "מחכים שכולם יהיו מוכנים לצאת לדרך",
  "חוזרים הביתה לקחת את מה ששכחנו להביא איתנו",
  "שינויים בתכנית ברגע האחרון",
  "סוף סוף יוצאים מהדלת ביחד בשמחה",
]
async function settle() {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((r) => {
      requestAnimationFrame(() => requestAnimationFrame(r))
    })
  })
}
function measure() {
  return new Promise((resolve) => {
    resolve(
      page.evaluate(() => {
        const stage = document.querySelector(".tzv4-stage")
        const rect = (n) => {
          const r = n.getBoundingClientRect()

          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          }
        }
        const tolerance = Math.max(
          0.1,
          ((stage?.getBoundingClientRect().width || 1920) / 1920) * 0.5,
        )
        const inside = (a, b) =>
          a.left >= b.left - tolerance &&
          a.right <= b.right + tolerance &&
          a.top >= b.top - tolerance &&
          a.bottom <= b.bottom + tolerance
        const overlap = (a, b) =>
          a &&
          b &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1.5
        const cards = [
          ...document.querySelectorAll('[data-testid^="tadazz-card-"]'),
        ]
        const rows = cards.map((card) => {
          const label = card.querySelector(".answer-title,.photo-option-label")
          const child = label?.querySelector(".stage-fit-text") || label
          const badge = card.querySelector(".answer-index,.photo-choice-label")
          const fit = label?.matches("[data-fit-overflow]")
            ? label
            : label?.querySelector("[data-fit-overflow]")
          const range = document.createRange()

          if (child) {
            range.selectNodeContents(child)
          }

          const text = child ? rect(range) : null
          const b = rect(card),
            n = badge ? rect(badge) : null,
            l = label ? rect(label) : null
          const resultBadge = card.querySelector(
            '.answer-result-badge[aria-hidden="false"]',
          )
          const badgeRect = resultBadge ? rect(resultBadge) : null
          const protectedContent = card.querySelectorAll(
            ".answer-image, .result-track, .result-percentage, .photo-choice-result",
          )
          const resultInk = [
            ...card.querySelectorAll(
              ".result-percentage,.answer-result-badge,.photo-choice-result",
            ),
          ]
            .filter((node) => {
              const css = getComputedStyle(node)

              return (
                node.textContent.trim() &&
                css.visibility !== "hidden" &&
                Number(css.opacity) > 0
              )
            })
            .map((node) => {
              const inkRange = document.createRange()
              inkRange.selectNodeContents(node)

              return rect(inkRange)
            })

          return {
            text: child?.textContent,
            font: child ? parseFloat(getComputedStyle(child).fontSize) : 0,
            ceilingFont: fit ? parseFloat(getComputedStyle(fit).fontSize) : 0,
            numberFont: badge
              ? parseFloat(getComputedStyle(badge).fontSize)
              : 0,
            card: b,
            label: l,
            ink: text,
            number: n,
            fitOverflow: fit?.dataset.fitOverflow,
            inside: text && inside(text, b),
            textInsideLabel: text && l && inside(text, l),
            labelInside: l && inside(l, b),
            numberOverlap: overlap(text, n),
            resultOverlap: resultInk.some((r) => overlap(text, r)),
            badgeOverlap: [text, n, ...Array.from(protectedContent, rect)].some(
              (content) => overlap(content, badgeRect),
            ),
            numberText: badge?.textContent,
          }
        })

        return {
          stage: stage ? rect(stage) : null,
          rows,
          overlap: rows.some((a, i) =>
            rows.slice(i + 1).some((b) => overlap(a.card, b.card)),
          ),
        }
      }),
    )
  })
}

try {
  await page.goto(
    "http://127.0.0.1:4382/extensions/qa/readability/fixture.html",
    { waitUntil: "networkidle" },
  )
  await page.waitForFunction(() => window.runReadability)
  const themes = await page.evaluate(() => window.readabilityThemes)
  report.themes = themes
  const limited = process.env.READABILITY_QUICK === "1"
  const remaining = process.env.READABILITY_REMAINING === "1"
  for (const theme of themes) {
    if (
      remaining &&
      (theme.version !== "1.0.0" || theme.renderer !== "tadazz-original-stage")
    ) {
      continue
    }

    console.log(`THEME ${theme.id}@${theme.version}`)

    if (
      limited &&
      !["tadazz-classic", "royal-quiz", "family-mixup", "retro-tv"].includes(
        theme.id,
      )
    ) {
      continue
    }

    const cases = [
      { name: "short-vote", titles: short, scene: "voting-open" },
      { name: "long-results", titles: long, scene: "survey-results" },
      {
        name: "five-text",
        titles: [
          ...long,
          "One more longer answer with plenty of detail and clear wording",
        ],
        scene: "voting-open",
      },
      {
        name: "image-captions",
        titles: short,
        images: true,
        scene: "survey-results",
      },
      { name: "two-answers", titles: short.slice(0, 2), scene: "voting-open" },
      {
        name: "three-quiz-results",
        titles: short.slice(0, 3),
        scene: "survey-results",
        mode: "quiz",
      },
      {
        name: "five-image-captions",
        titles: [...long, "One more answer"],
        images: true,
        scene: "survey-results",
      },
      { name: "recap", titles: short, scene: "round-recap" },
      {
        name: "question-image",
        titles: short,
        picture: true,
        scene: "question-image",
        results: true,
      },
      { name: "hebrew", titles: hebrew, rtl: true, scene: "voting-open" },
      {
        name: "image-fallback",
        titles: short,
        images: true,
        broken: true,
        scene: "voting-open",
      },
    ]
    for (const c of cases) {
      const name = `${theme.id}-${theme.version}-${c.name}`
      await page.evaluate((config) => window.runReadability(config), {
        ...theme,
        ...c,
      })
      await settle()

      if (c.broken) {
        await page.waitForTimeout(70)
      }

      const g = await measure()
      const ok =
        g.rows.length === c.titles.length &&
        g.rows.every(
          (r) =>
            (c.name !== "short-vote" ||
              (r.ceilingFont >= 58 && r.numberFont >= 44)) &&
            r.font > 0 &&
            r.inside &&
            r.textInsideLabel &&
            !r.numberOverlap &&
            !r.resultOverlap &&
            !r.badgeOverlap &&
            r.fitOverflow !== "true",
        ) &&
        !g.overlap
      results.push({ name, ok, geometry: g })

      if (
        !ok ||
        (c.name === "short-vote" &&
          ["tadazz-classic", "royal-quiz", "family-mixup", "retro-tv"].includes(
            theme.id,
          ))
      ) {
        await page.screenshot({ path: path.join(out, `${name}.png`) })
      }

      if (!ok) {
        console.log(`FAIL ${name}`)
      }
    }
  }
  // A fixed logical stage scales inside narrow previews, tablets and projectors.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
    { width: 2560, height: 1440 },
  ]) {
    await page.setViewportSize(viewport)
    for (const id of ["tadazz-classic", "royal-quiz", "family-mixup"]) {
      const theme = themes.filter((t) => t.id === id).at(-1)
      await page.evaluate((config) => window.runReadability(config), {
        ...theme,
        titles: short,
        scene: "voting-open",
      })
      await settle()
      const g = await measure()
      const ok =
        g.rows.length === 4 &&
        g.rows.every(
          (r) =>
            r.inside &&
            r.textInsideLabel &&
            !r.numberOverlap &&
            !r.resultOverlap &&
            r.fitOverflow !== "true",
        ) &&
        !g.overlap
      results.push({
        name: `${id}-viewport-${viewport.width}`,
        ok,
        geometry: g,
      })

      if (viewport.width !== 2560) {
        await page.screenshot({
          path: path.join(out, `${id}-${viewport.width}.png`),
        })
      }
    }
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate((config) => window.runReadability(config), {
    id: "tadazz-classic",
    version: "1.0.0",
    titles: short,
    guessOff: true,
    scene: "voting-open",
  })
  await settle()
  const guess = await measure()
  results.push({
    name: "guess-off",
    ok: guess.rows.every(
      (r) =>
        r.inside &&
        r.textInsideLabel &&
        !r.numberOverlap &&
        !r.resultOverlap &&
        r.fitOverflow !== "true",
    ),
    geometry: guess,
  })
  await page.screenshot({ path: path.join(out, "guess-off.png") })
  await page.evaluate((config) => window.runReadability(config), {
    id: "family-mixup",
    version: "1.0.0",
    titles: [...short, "Fifth winner", "Sixth winner", "Seventh winner"],
    scene: "round-recap",
    page: 1,
  })
  await settle()
  const recapPage = await measure()
  results.push({
    name: "family-recap-real-winners-page2",
    ok:
      recapPage.rows.length === 2 &&
      recapPage.rows[0].text === "Sixth winner" &&
      recapPage.rows[0].numberText === "6" &&
      recapPage.rows[1].text === "Seventh winner" &&
      recapPage.rows[1].numberText === "7" &&
      recapPage.rows.every(
        (r) => r.inside && r.textInsideLabel && !r.numberOverlap,
      ),
    geometry: recapPage,
  })
  await page.screenshot({ path: path.join(out, "family-recap-page2.png") })
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport)
    for (const c of [
      { name: "text", titles: short },
      { name: "long", titles: long },
      { name: "images", titles: short, images: true, results: true },
      { name: "hebrew", titles: hebrew, rtl: true },
    ]) {
      await page.evaluate((config) => window.runNativeReadability(config), c)
      await settle()
      const g = await page.evaluate(() =>
        [...document.querySelectorAll(".native-fixture button")].map((card) => {
          const p = card.querySelector("p"),
            b = card.getBoundingClientRect(),
            range = document.createRange()
          range.selectNodeContents(p)
          const t = range.getBoundingClientRect()

          return {
            font: getComputedStyle(p).fontSize,
            numberFont: getComputedStyle(
              card.querySelector('[data-testid^="answer-badge-"]'),
            ).fontSize,
            inside:
              t.left >= b.left - 1 &&
              t.right <= b.right + 1 &&
              t.top >= b.top - 1 &&
              t.bottom <= b.bottom + 1,
            width: b.width,
          }
        }),
      )
      results.push({
        name: `native-${viewport.width}-${c.name}`,
        ok: g.length === 4 && g.every((x) => x.inside),
        geometry: g,
      })

      if (
        c.name === "text" ||
        (viewport.width === 390 && c.name === "long") ||
        !g.every((x) => x.inside)
      ) {
        await page.screenshot({
          path: path.join(out, `native-${viewport.width}-${c.name}.png`),
        })
      }
    }
  }
  report.passed = results.every((x) => x.ok) && errors.length === 0
  console.log(
    JSON.stringify({
      passed: report.passed,
      checks: results.length,
      failed: results.filter((r) => !r.ok).map((r) => r.name),
      errors,
      out,
    }),
  )
  process.exitCode = report.passed ? 0 : 1
} catch (e) {
  report.error = { message: e.message, stack: e.stack, detail: e.detail }
  process.exitCode = 1
  console.log(e.stack)
} finally {
  report.finished = new Date().toISOString()
  await fs.writeFile(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
  )
  await browser.close()
  await server.close()
}
