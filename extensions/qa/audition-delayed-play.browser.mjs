import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import { chromium, expect } from "@playwright/test"

// Source-bound qualification only: this file does not grant browser execution.
const [candidateRoot, browserExecutable, reportPath, extra] =
  process.argv.slice(2)
assert.equal(extra, undefined)
for (const value of [candidateRoot, browserExecutable, reportPath]) {
  assert.equal(typeof value, "string")
  assert(path.isAbsolute(value))
}

assert.equal(path.basename(reportPath), "AUDITION_DELAYED_PLAY_RESULT.json")
assert(
  path.relative(candidateRoot, reportPath).startsWith(`..${path.sep}`),
  "Evidence must be outside the candidate source directory",
)

const prefix = "/tadazz-show/library/20261204/"
const inputPins = {
  "audition.html": {
    bytes: 1436,
    sha256: "3d8aee59f51601212d63a2163b15b2a532e9b58e77ad4585f6d7ab9264b4ca1b",
    type: "text/html; charset=utf-8",
  },
  "audition.js": {
    bytes: 4208,
    sha256: "dfd480e51eda4f7d8ee59b23fbb326dd59d91612f28c3dda47ac7ee50e2f19af",
    type: "text/javascript; charset=utf-8",
  },
  "audition.css": {
    bytes: 1870,
    sha256: "b8f09e2d82ae038e7a530506021262285abc13f99fd62e7fd9d4b4e0e4166f11",
    type: "text/css; charset=utf-8",
  },
  "catalog.json": {
    bytes: 49869,
    sha256: "f1b26303bb2793c710244476734a1c26ebead8d346bcfda2986dc11d2b80e49b",
    type: "application/json",
  },
}

const inSeries = (items, action) =>
  items.reduce(
    (previous, item) => previous.then(() => action(item)),
    Promise.resolve(),
  )
const loadInputs = async () =>
  new Map(
    await Promise.all(
      Object.entries(inputPins).map(async ([name, pin]) => {
        const file = path.join(
          candidateRoot,
          "packages/web/public",
          prefix,
          name,
        )
        const body = await readFile(file)
        assert.equal(body.length, pin.bytes, name)
        assert.equal(
          createHash("sha256").update(body).digest("hex"),
          pin.sha256,
          name,
        )

        return [`${prefix}${name}`, { body, type: pin.type }]
      }),
    ),
  )
const files = await loadInputs()
const catalogue = JSON.parse(
  files.get(`${prefix}catalog.json`).body.toString("utf8"),
)
const music = catalogue.items.filter((item) => item.category === "music")
assert.equal(music.length, 15)
const [first, second] = music
assert.notEqual(first.id, second.id)
for (const item of [first, second]) {
  assert.match(item.id, /^[a-z0-9-]+$/u)
  assert.equal(item.type, "audio")
}

const report = {
  schema: "AUDITION_DELAYED_PLAY_ACTUAL_V1",
  startedAtUtc: new Date().toISOString(),
  inputs: inputPins,
  runtime: { node: process.version, browser: null },
  plannedCaseCount: 14,
  cases: [],
  network: { allowed: 0, blocked: 0, serverRejected: 0 },
  cleanup: { contexts: 0, browserClosed: false, serverClosed: false },
  inputBookendsPassed: false,
  realMediaPlayback: false,
  realNavigationPagehide: false,
  complete: false,
  passed: false,
}

const server = createServer((request, response) => {
  try {
    const { pathname, search } = new URL(request.url, "http://127.0.0.1")
    const allowedMethod = request.method === "GET" || request.method === "HEAD"

    if (allowedMethod && search === "" && pathname === "/favicon.ico") {
      response.writeHead(204)
      response.end()

      return
    }

    const entry = files.get(pathname)

    if (!allowedMethod || search !== "" || !entry) {
      report.network.serverRejected += 1
      response.writeHead(404)
      response.end()

      return
    }

    response.writeHead(200, {
      "Content-Type": entry.type,
      "Content-Length": entry.body.length,
      "Cache-Control": "no-store",
    })
    response.end(request.method === "HEAD" ? undefined : entry.body)
  } catch {
    report.network.serverRejected += 1
    response.writeHead(400)
    response.end()
  }
})

const installDeferredPlay = () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    "play",
  )

  if (!descriptor || typeof descriptor.value !== "function") {
    throw new Error("Original native play descriptor is required")
  }

  if (Object.hasOwn(window, "__tadazzAuditionDeferredPlay")) {
    throw new Error("Deferred-play fixture namespace already exists")
  }

  const entries = []
  function deferredPlay(...args) {
    if (this !== document.querySelector("audio") || args.length !== 0) {
      throw new Error("Unexpected media receiver or play arguments")
    }

    if (entries.length >= 2) {
      throw new Error("Deferred-play call bound exceeded")
    }

    const entry = { state: "pending", source: this.getAttribute("src") }
    entry.promise = new Promise((resolve, reject) => {
      entry.resolve = resolve
      entry.reject = reject
    })
    entries.push(entry)

    return entry.promise
  }

  const snapshot = () => ({
    calls: entries.length,
    pending: entries.filter((entry) => entry.state === "pending").length,
    entries: entries.map((entry) => ({
      state: entry.state,
      source: entry.source,
    })),
  })
  const settle = async (index, outcome) => {
    const entry = entries[index]

    if (!Number.isInteger(index) || !entry || entry.state !== "pending") {
      throw new Error("Pending play call is required")
    }

    if (outcome !== "fulfill" && outcome !== "reject") {
      throw new Error("Unknown play settlement")
    }

    entry.state = outcome

    if (outcome === "fulfill") {
      entry.resolve()
    } else {
      entry.reject(new Error("Controlled local play rejection"))
    }

    // The real handler attached its await reaction before this observation.
    await entry.promise.then(
      () => undefined,
      () => undefined,
    )

    return snapshot()
  }

  const drain = async () => {
    await Promise.all(
      entries.map((entry, index) =>
        entry.state === "pending" ? settle(index, "fulfill") : undefined,
      ),
    )

    return snapshot()
  }

  const restore = () => {
    if (
      snapshot().pending !== 0 ||
      HTMLMediaElement.prototype.play !== deferredPlay
    ) {
      throw new Error("Deferred-play cleanup ownership mismatch")
    }

    Object.defineProperty(HTMLMediaElement.prototype, "play", descriptor)
    delete window.__tadazzAuditionDeferredPlay
  }

  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    ...descriptor,
    value: deferredPlay,
  })
  Object.defineProperty(window, "__tadazzAuditionDeferredPlay", {
    configurable: true,
    value: Object.freeze({ snapshot, settle, drain, restore }),
  })
}

const collectFailure = async (failures, action) => {
  try {
    await action()
  } catch (error) {
    failures.push(error)
  }
}

const throwFailures = (failures, message) => {
  if (failures.length === 1) {
    throw failures[0]
  }

  if (failures.length > 1) {
    throw new AggregateError(failures, message, { cause: failures[0] })
  }
}

const observe = (page) =>
  page.evaluate(() => window.__tadazzAuditionDeferredPlay.snapshot())
const settle = (page, index, outcome) =>
  page.evaluate(
    ({ index: call, outcome: result }) =>
      window.__tadazzAuditionDeferredPlay.settle(call, result),
    { index, outcome },
  )
const expectView = async (page, expected) => {
  await expect(page.locator("#status")).toHaveText(expected.status)
  await expect(page.locator("#now-playing")).toHaveText(expected.title)
  assert.equal(
    await page.locator("audio").evaluate((audio) => audio.getAttribute("src")),
    expected.source,
  )
}

const play = async (page, item) => {
  await page.locator(`[data-play="${item.id}"]`).click()
  await expectView(page, {
    status: "טוען…",
    title: item.title,
    source: item.url,
  })
}

const statusFor = (outcome) =>
  outcome === "fulfill" ? "מנגן" : "לא ניתן לנגן כרגע. נסו שוב."

let browser = null
let origin = null
const failures = []
const runCase = async (name, action) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  })
  context.setDefaultTimeout(5000)
  context.setDefaultNavigationTimeout(12000)
  const caseFailures = []
  const pageErrors = []
  const record = { name, passed: false, settled: null, fixtureRestored: false }
  let page = null
  let fixtureReady = false

  try {
    await context.route("**/*", (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const permitted =
        url.origin === origin &&
        url.search === "" &&
        (files.has(url.pathname) || url.pathname === "/favicon.ico") &&
        (request.method() === "GET" || request.method() === "HEAD")

      if (!permitted || report.network.allowed >= 128) {
        report.network.blocked += 1

        return route.abort("blockedbyclient")
      }

      report.network.allowed += 1

      return route.continue()
    })
    await context.addInitScript(installDeferredPlay)
    page = await context.newPage()
    page.on("pageerror", (error) => {
      if (pageErrors.length < 8) {
        pageErrors.push(error.message.slice(0, 256))
      }
    })
    await page.goto(`${origin}${prefix}audition.html`)
    fixtureReady = true
    await expect(page.locator("[data-play]")).toHaveCount(15)
    await expect(page.locator("audio")).toHaveCount(1)
    await expectView(page, {
      status: "",
      title: "בחרו קטע להאזנה",
      source: null,
    })
    assert.deepEqual(await observe(page), { calls: 0, pending: 0, entries: [] })
    await action(page)
    record.settled = await observe(page)
    assert.equal(record.settled.pending, 0)
    assert.deepEqual(pageErrors, [])
    assert.equal(report.network.blocked, 0)
    assert.equal(report.network.serverRejected, 0)
  } catch (error) {
    caseFailures.push(error)
  } finally {
    if (page && fixtureReady && !page.isClosed()) {
      await collectFailure(caseFailures, async () => {
        const state = await page.evaluate(() =>
          window.__tadazzAuditionDeferredPlay.drain(),
        )
        assert.equal(state.pending, 0)
        await page.evaluate(() => window.__tadazzAuditionDeferredPlay.restore())
        record.fixtureRestored = true
      })
    }

    await collectFailure(caseFailures, async () => {
      await context.close()
      report.cleanup.contexts += 1
    })
  }

  await collectFailure(caseFailures, () => assert.deepEqual(pageErrors, []))
  record.passed = caseFailures.length === 0
  report.cases.push(record)
  throwFailures(caseFailures, `Audition case and cleanup failed: ${name}`)
}

try {
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address()
  assert(address && typeof address === "object")
  origin = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch({
    executablePath: browserExecutable,
    headless: true,
    args: ["--no-sandbox"],
  })
  report.runtime.browser = browser.version()
  const schedules = [
    {
      name: "old-fulfills-first",
      order: [0, 1],
      outcomes: ["fulfill", "fulfill"],
    },
    {
      name: "old-rejects-first",
      order: [0, 1],
      outcomes: ["reject", "fulfill"],
    },
    {
      name: "new-fulfills-first",
      order: [1, 0],
      outcomes: ["reject", "fulfill"],
    },
    {
      name: "new-rejects-first",
      order: [1, 0],
      outcomes: ["fulfill", "reject"],
    },
  ]
  const raceCases = ["different-item", "same-item"].flatMap((relation) =>
    schedules.map((schedule) => ({ relation, schedule })),
  )
  await inSeries(raceCases, async ({ relation, schedule }) => {
    const latest = relation === "same-item" ? first : second
    await runCase(`${relation}/${schedule.name}`, async (page) => {
      await play(page, first)
      await play(page, latest)
      assert.deepEqual(await observe(page), {
        calls: 2,
        pending: 2,
        entries: [
          { state: "pending", source: first.url },
          { state: "pending", source: latest.url },
        ],
      })
      let expectedStatus = "טוען…"
      await inSeries(schedule.order, async (call) => {
        await settle(page, call, schedule.outcomes[call])

        if (call === 1) {
          expectedStatus = statusFor(schedule.outcomes[1])
        }

        await expectView(page, {
          status: expectedStatus,
          title: latest.title,
          source: latest.url,
        })
      })
    })
  })
  const invalidationCases = ["stop", "category", "pagehide"].flatMap(
    (invalidation) =>
      ["fulfill", "reject"].map((outcome) => ({ invalidation, outcome })),
  )
  await inSeries(invalidationCases, async ({ invalidation, outcome }) => {
    await runCase(`${invalidation}/late-${outcome}`, async (page) => {
      await play(page, first)

      if (invalidation === "stop") {
        await page.locator("#stop").click()
      } else if (invalidation === "category") {
        await page.locator('[data-category="sfx"]').click()
        await expect(page.locator("[data-play]")).toHaveCount(36)
      } else {
        await page.evaluate(() => {
          window.dispatchEvent(
            new PageTransitionEvent("pagehide", { persisted: false }),
          )
        })
      }

      const reset = {
        status: invalidation === "category" ? "" : "הנגינה נעצרה",
        title: "בחרו קטע להאזנה",
        source: null,
      }

      await expectView(page, reset)
      assert.equal((await observe(page)).pending, 1)
      await settle(page, 0, outcome)
      await expectView(page, reset)
    })
  })
  assert.equal(report.cases.length, 14)
} catch (error) {
  failures.push(error)
} finally {
  if (browser) {
    await collectFailure(failures, async () => {
      await browser.close()
      report.cleanup.browserClosed = true
    })
  }

  await collectFailure(failures, async () => {
    if (server.listening) {
      const closed = new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
      server.closeAllConnections()
      await closed
    }

    report.cleanup.serverClosed = true
  })
  await collectFailure(failures, async () => {
    await loadInputs()
    report.inputBookendsPassed = true
  })
}

report.complete =
  failures.length === 0 &&
  report.cases.length === 14 &&
  report.cases.every((record) => record.passed && record.fixtureRestored) &&
  report.cleanup.contexts === 14 &&
  report.cleanup.browserClosed &&
  report.cleanup.serverClosed &&
  report.inputBookendsPassed &&
  report.network.blocked === 0 &&
  report.network.serverRejected === 0
report.passed = report.complete
report.finishedAtUtc = new Date().toISOString()
report.failures = failures.map((error) => ({
  name: error instanceof Error ? error.name : "NonError",
  message:
    error instanceof Error ? error.message.slice(0, 512) : "Non-error throw",
}))
const serialized = `${JSON.stringify(report, null, 2)}\n`
assert(Buffer.byteLength(serialized, "utf8") <= 32768, "Result bound exceeded")
await collectFailure(failures, () =>
  writeFile(reportPath, serialized, { flag: "wx", mode: 0o600 }),
)
throwFailures(failures, "Audition delayed-play qualification or cleanup failed")
assert.equal(report.complete, true)
