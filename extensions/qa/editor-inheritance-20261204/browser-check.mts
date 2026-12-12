import { chromium, webkit, expect } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
import {
  createDefaultQuizExtrasV2,
  computeCanonicalBaseDigest,
  quizExtrasV2Schema,
  type QuizExtrasV2,
} from "../../src/core/index.ts"
const root = resolve(import.meta.dirname, "../../.."),
  engine = process.env.QA_BROWSER ?? "chromium"
const out = resolve(
  root,
  ".presentation-themes-evidence/editor-qa",
  process.env.QA_LABEL ??
    (engine === "webkit" ? "webkit-compact-fixed" : "chromium-scope-fixed"),
)
await mkdir(out, { recursive: true })
const bootstrap = await readFile(
  resolve(root, "scripts/qa/start-package-server.ts"),
  "utf8",
)
const password = /const password = "([^"]+)"/.exec(bootstrap)?.[1]
assert(password)
const browser = await (engine === "webkit" ? webkit : chromium).launch(
  engine === "webkit"
    ? { headless: true }
    : {
        executablePath: "/opt/credit-monitor/browser/chrome",
        headless: true,
        args: ["--no-sandbox"],
      },
)
const context = await browser.newContext({
  baseURL: "http://127.0.0.1:3390",
  viewport:
    engine === "webkit"
      ? { width: 1024, height: 768 }
      : { width: 1440, height: 1000 },
  locale: "en-US",
})
const page = await context.newPage(),
  errors: string[] = [],
  network: Array<{ status: number; path: string }> = [],
  checks: string[] = [],
  observations: unknown[] = []
page.on("pageerror", (e) => errors.push(String(e.stack ?? e)))
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) {
    errors.push(
      m.text().replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]"),
    )
  }
})
page.on("response", (response) => {
  if (response.status() >= 400) {
    network.push({
      status: response.status(),
      path: new URL(response.url()).pathname,
    })
  }
})
let quizId: string | undefined = undefined,
  ids: string[] = [],
  failure: string | undefined = undefined
const checkpoint = (step: string) =>
  console.log(JSON.stringify({ step, at: new Date().toISOString() }))

try {
  const login = await page.request.post("/api/accounts/login", {
    data: { email: "package-author@example.invalid", password },
  })
  assert.equal(login.status(), 200)
  const session: unknown = await login.json()
  assert(
    typeof session === "object" &&
      session !== null &&
      "token" in session &&
      typeof session.token === "string",
  )
  assert.equal(typeof session.token, "string")
  const headers = { Authorization: `Bearer ${session.token}` }
  await page.addInitScript((token) => {
    localStorage.setItem("token", token)
    localStorage.setItem("i18nextLng", "en")
  }, session.token)
  const quizz = {
    subject: `Presentation inheritance ${engine} QA`,
    gameMode: "quiz",
    questions: [
      {
        type: "single",
        question: "Which theme should this question inherit?",
        answers: [
          "First answer",
          "Second answer",
          "Third answer",
          "Fourth answer",
        ],
        solutions: [2],
        time: 60,
        cooldown: 3,
      },
      {
        type: "single",
        question: "Does the next question keep the game theme?",
        answers: ["Inherited", "Independent"],
        solutions: [0],
        time: 60,
        cooldown: 3,
      },
    ],
  }
  ids = [crypto.randomUUID(), crypto.randomUUID()]
  const extras = createDefaultQuizExtrasV2(
    "draft",
    ids,
    computeCanonicalBaseDigest(quizz),
  )
  extras.timeline = ids.map((questionId) => ({
    id: crypto.randomUUID(),
    kind: "question" as const,
    questionId,
  }))
  extras.scenes = {}
  const created = await page.request.post("/api/extensions/quizzes", {
    headers,
    data: { quizz, extras },
  })
  assert(created.ok(), `Create isolated quiz ${created.status()}`)
  const createdData: unknown = await created.json()
  assert(
    typeof createdData === "object" &&
      createdData !== null &&
      "quizId" in createdData &&
      typeof createdData.quizId === "string",
  )
  ;({ quizId } = createdData)
  assert.equal(typeof quizId, "string")
  checkpoint("authenticated fixture created")
  const readExtras = async () => {
    const r = await page.request.get(`/api/extensions/quizzes/${quizId}`, {
      headers,
    })
    assert(r.ok())

    const body: unknown = await r.json()
    assert(typeof body === "object" && body !== null && "extras" in body)
    const parsedExtras = quizExtrasV2Schema.parse(body.extras)
    assert.deepEqual(parsedExtras, body.extras)

    return parsedExtras
  }
  const closePanels = async () => {
    for (const id of ["timeline", "edit"]) {
      const close = page.getByTestId(`editor-panel-close-${id}`)

      if (await close.isVisible()) {
        await close.click()
      }
    }
  }
  const ensurePanel = async (id: string) => {
    const panel = page.getByTestId(`editor-panel-${id}`)

    if (!(await panel.isVisible())) {
      await closePanels()
      await page.getByTestId(`editor-panel-toggle-${id}`).click()
      await expect(panel).toBeVisible()
    }
  }
  const open = async () => {
    await page.goto(`/manager/quizz/${quizId}`, {
      waitUntil: "domcontentloaded",
    })
    await page
      .getByTestId("editor-save-btn")
      .waitFor({ state: "visible", timeout: 120000 })
    await ensurePanel("timeline")
    await expect(
      page
        .getByTestId("editor-question-card-0")
        .locator("[data-preview-ready=true]"),
    ).toHaveCount(1, { timeout: 40000 })
  }
  const preview = (i: number) =>
    page
      .getByTestId(`editor-question-card-${i}`)
      .locator("[data-preview-theme]")
  const info = async () =>
    page.locator("[data-studio-theme-thumbnail]").evaluateAll((nodes) =>
      nodes.map((n) => {
        const p = n.querySelector("[data-preview-theme]"),
          stage = n.querySelector(".tzv4-stage")

        return {
          key: n.getAttribute("data-studio-thumbnail-key"),
          theme: p?.getAttribute("data-preview-theme"),
          inheritance: p?.getAttribute("data-theme-inheritance"),
          original: stage?.getAttribute("data-original-family"),
          ready: n
            .querySelector("[data-preview-ready]")
            ?.getAttribute("data-preview-ready"),
          fallback: Boolean(n.querySelector("[data-editor-preview-fallback]")),
          fills: [...n.querySelectorAll<HTMLElement>("[style]")]
            .map((x) => x.style.backgroundImage)
            .filter(Boolean),
        }
      }),
    )
  const expectPreview = async (
    index: number,
    theme: string,
    inheritance: string,
  ) => {
    await ensurePanel("timeline")
    await expect(preview(index)).toHaveAttribute("data-preview-theme", theme, {
      timeout: 30000,
    })
    await expect(preview(index)).toHaveAttribute(
      "data-theme-inheritance",
      inheritance,
      { timeout: 30000 },
    )
  }
  const chooseTheme = async (theme: string) => {
    await closePanels()
    await page.getByTestId("studio-navigation-menu").click()
    await page.getByTestId("studio-tab-design").click()
    const item = page.getByTestId(`show-theme-${theme}`)
    await item
      .getByRole("button", { name: "Use this theme", exact: true })
      .click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Use this theme", exact: true })
      .click()
    await expectPreview(
      0,
      theme,
      theme === "family-mixup" && checks.includes("independent saved")
        ? "independent"
        : "inherited",
    )
  }
  const controls = async () => {
    await ensurePanel("edit")
    const target = page.getByTestId("studio-card-inheritance")
    for (const parent of await target
      .locator("xpath=ancestor::details")
      .all()) {
      if (!(await parent.evaluate((n) => (n as HTMLDetailsElement).open))) {
        await parent.locator("summary").first().click()
      }
    }
    await expect(target).toBeVisible()

    return target
  }
  const selectInheritance = async (label: string) => {
    const target = await controls()
    await target.click()
    await page.getByRole("option", { name: label, exact: true }).click()
  }
  const save = async (
    label: string,
    predicate: (value: QuizExtrasV2) => boolean,
  ) => {
    checkpoint(`saving ${label}`)
    await closePanels()
    await page.getByTestId("editor-save-btn").click()
    await expect
      .poll(async () => predicate(await readExtras()), { timeout: 25000 })
      .toBe(true)
    const saved = await readExtras()
    observations.push({
      stage: label,
      defaults: saved.defaults.showTheme,
      first: saved.perQuestion[ids[0]]?.themeOverrides,
      second: saved.perQuestion[ids[1]]?.themeOverrides,
    })
    await open()
    checkpoint(`reloaded ${label}`)
  }
  await open()
  await expectPreview(0, "tadazz-classic", "inherited")
  checks.push(
    "actual account-auth login and native API creation; Classic thumbnails ready",
  )
  checkpoint("choosing Family")
  await chooseTheme("family-mixup")
  await expectPreview(1, "family-mixup", "inherited")
  await save("game theme", (x) => x.defaults.showTheme?.id === "family-mixup")
  await expectPreview(0, "family-mixup", "inherited")
  checks.push(
    "game theme selected in original editor and retained after native save/reload",
  )
  await controls()
  await page.getByTestId("background-fill-kind").selectOption("solid")
  await expectPreview(0, "family-mixup", "extended")
  await expectPreview(1, "family-mixup", "inherited")
  await controls()
  const firstFill = await page.getByTestId("background-fill-first").inputValue()
  await page.getByTestId("background-auto-contrast").check()
  await save("extended", (x) =>
    (["question", "answerCards", "voting", "resultsReveal"] as const).every(
      (slot) => {
        const slotOverride =
          x.perQuestion[ids[0]]?.themeOverrides?.overrides.slots?.[slot]

        return (
          slotOverride?.inheritance === "extended" &&
          slotOverride.fill?.kind === "solid" &&
          slotOverride.fill.color === firstFill &&
          slotOverride.treatment?.autoContrast === true
        )
      },
    ),
  )
  await expectPreview(0, "family-mixup", "extended")
  await expectPreview(1, "family-mixup", "inherited")
  assert.equal((await info())[0].original, "family-mixup")
  await expect(
    page
      .getByTestId("editor-question-card-0")
      .locator("[data-backdrop-auto=true]"),
  ).toHaveAttribute("data-backdrop-contrast-met", "true")
  observations.push({ stage: "extended rendered", previews: await info() })
  await page.screenshot({ path: resolve(out, "extended.png") })
  checks.push(
    "extended fill persists across all question phases and thumbnail retains Family identity; next question stays inherited",
  )
  await selectInheritance("Independent")
  await expectPreview(0, "family-mixup", "independent")
  await save("independent", (x) =>
    (["question", "answerCards", "voting", "resultsReveal"] as const).every(
      (slot) =>
        x.perQuestion[ids[0]]?.themeOverrides?.overrides.slots?.[slot]
          ?.inheritance === "independent",
    ),
  )
  await expectPreview(0, "family-mixup", "independent")
  await expectPreview(1, "family-mixup", "inherited")
  assert.equal((await info())[0].original, "family-mixup")
  const independentStage = page
    .getByTestId("editor-question-card-0")
    .locator(".tzv4-stage")
  await expect(independentStage.locator(".veil")).toHaveCount(0)
  for (const part of await independentStage
    .locator(".fm-brand,.fm-emblem,.og-atmosphere,.ap-atmosphere")
    .all()) {
    await expect(part).toBeHidden()
  }
  assert(
    (await info())[0].fills.every(
      (value: string) => !value.includes("stage-bright.webp"),
    ),
  )
  observations.push({ stage: "independent rendered", previews: await info() })
  await page.screenshot({ path: resolve(out, "independent.png") })
  checks.push("independent saved")
  checks.push(
    "explicit independent selection removes inherited backdrop and decoration while keeping native Family controls; next question stays inherited",
  )
  checkpoint("switching to Royal")
  await chooseTheme("royal-quiz")
  await save("Royal", (x) => x.defaults.showTheme?.id === "royal-quiz")
  await expectPreview(0, "royal-quiz", "inherited")
  checkpoint("returning to Family")
  await chooseTheme("family-mixup")
  await save(
    "Family restored",
    (x) => x.defaults.showTheme?.id === "family-mixup",
  )
  await expectPreview(0, "family-mixup", "independent")
  checks.push(
    "switching themes isolates incompatible card overrides and returning restores saved Family override",
  )
  await selectInheritance("Inherited")
  await expectPreview(0, "family-mixup", "inherited")
  await save("inherited restored", (x) =>
    (["question", "answerCards", "voting", "resultsReveal"] as const).every(
      (slot) =>
        x.perQuestion[ids[0]]?.themeOverrides?.overrides.slots?.[slot]
          ?.inheritance === "inherited",
    ),
  )
  await expectPreview(0, "family-mixup", "inherited")
  await expectPreview(1, "family-mixup", "inherited")
  assert.equal((await info())[0].original, "family-mixup")
  observations.push({ stage: "inherited rendered", previews: await info() })
  checks.push(
    "explicit inherited selection restores actual Family renderer and persists after reload",
  )
  await page.screenshot({ path: resolve(out, "inherited.png") })
  checkpoint("adding real transition scene")
  await ensurePanel("timeline")
  await page.getByTestId("studio-add-kind-select").click()
  await page.getByTestId("studio-add-kind-transition").click()
  await page.getByTestId("studio-add-card-btn").click()
  await ensurePanel("edit")
  const title = page.getByTestId("scene-title-input")
  await expect(title).toBeVisible()
  await title.fill("Inherited transition title")
  const duration = page.getByTestId("scene-duration-seconds-input")
  await duration.fill("7")
  await expect(title).toHaveValue("Inherited transition title")
  await expect(duration).toHaveValue("7")
  await save("transition edits", (x) =>
    Object.values(x.scenes).some(
      (scene) =>
        scene.kind === "transition" &&
        scene.title === "Inherited transition title" &&
        scene.durationMs === 7000,
    ),
  )
  const savedScene = Object.values((await readExtras()).scenes).find(
    (scene) => scene.kind === "transition",
  )
  observations.push({
    stage: "native transition persisted",
    scene: savedScene,
  })
  checks.push(
    "scene title and duration edits coexist in authoritative saved document after reload",
  )
  assert.deepEqual(errors, [])
  checks.push("no caught or uncaught JavaScript errors during editor sequence")
} catch (e) {
  failure = String((e as Error).stack ?? e)
  await page
    .screenshot({ path: resolve(out, "failure.png") })
    .catch(() => undefined)
  observations.push({
    failureDom: (
      await page
        .locator("body")
        .innerText()
        .catch(() => "")
    ).slice(0, 14000),
    testIds: await page
      .locator("[data-testid]")
      .evaluateAll((ns) => [
        ...new Set(ns.map((n) => n.getAttribute("data-testid"))),
      ]),
  })
} finally {
  await browser.close()
}

const receipt = {
  at: new Date().toISOString(),
  engine,
  status: failure ? "failed" : "passed",
  quizId,
  questionIds: ids,
  source: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  runtimeSource:
    "root integration7d34a8e3 matching verified pin; QA-only copy uncommitted",
  checks,
  observations,
  errors,
  network,
  failure,
}
await writeFile(resolve(out, "receipt.json"), JSON.stringify(receipt, null, 2))
console.log(
  JSON.stringify({ status: receipt.status, checks, failure, errors, network }),
)

if (failure) {
  process.exitCode = 1
}
