import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { build, version } from "esbuild"
import { createHash } from "node:crypto"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const buildCapture = createRequire(import.meta.url)(
  path.join(root, "extensions/deployment/package-runtime/build-capture.cjs"),
)
const captureBridge = await buildCapture({ build, version }, root)
const engine = process.env.QA_BROWSER ?? "chromium"

if (engine !== "chromium" && engine !== "webkit") {
  throw new Error("QA_BROWSER must be chromium or webkit")
}

const browserType = { chromium, webkit }[engine]
const output = path.join(
  root,
  ".sdk-parity-evidence",
  engine === "chromium" ? "" : engine,
)
await mkdir(output, { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(output, "fixture.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "safari17"],
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [path.join(root, "extensions/node_modules")],
  loader: { ".woff2": "dataurl" },
})
const js = await readFile(path.join(output, "fixture.js"))
const css = await readFile(path.join(output, "fixture.css"))
assert(
  js.length + css.length < 3_000_000,
  "SDK remains within the real package output budget",
)
await build({
  absWorkingDir: root,
  stdin: {
    contents:
      'export { sandboxDocument } from "./extensions/src/server/packages/runtime-access.ts"',
    resolveDir: root,
    loader: "ts",
  },
  outfile: path.join(output, "sandbox-document.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  logLevel: "silent",
})
const { sandboxDocument } = createRequire(import.meta.url)(
  path.join(output, "sandbox-document.cjs"),
)
const checks = [],
  errors = []
const server = createServer((req, res) => {
  if (req.url === "/fixture.js") {
    res.setHeader("content-type", "text/javascript")
    res.end(js)

    return
  }

  if (req.url === "/fixture.css") {
    res.setHeader("content-type", "text/css")
    res.end(css)

    return
  }

  if (req.url === "/favicon.ico") {
    res.writeHead(204)
    res.end()

    return
  }

  res.setHeader("content-type", "text/html")

  if (req.url === "/frame") {
    const doc = sandboxDocument(
      js.toString(),
      `${css.toString()}\nhtml,body,#root{margin:0;width:100%;height:100%}*{box-sizing:border-box}`,
      `http://127.0.0.1:${server.address().port}`,
      undefined,
      captureBridge.source,
    )
    res.setHeader("Content-Security-Policy", doc.csp)
    res.end(doc.html)

    return
  }

  res.end(
    '<!doctype html><html><body style="margin:0"><iframe id="child" sandbox="allow-scripts" src="/frame" style="width:100vw;height:100vh;border:0"></iframe><script>window.sdkHost={messages:[],sequence:0};window.addEventListener("message",event=>{if(event.source===document.getElementById("child").contentWindow){window.sdkHost.messages.push(event.data);if(event.data.type==="MEDIA_LAYOUT_BATCH")for(const layout of event.data.layouts)window.sdkHost.messages.push({...event.data,type:"MEDIA_LAYOUT",...layout})}})</script></body></html>',
  )
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const browser = await browserType.launch({
  headless: true,
  ...(engine === "chromium"
    ? {
        executablePath:
          process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
        args: ["--no-sandbox"],
      }
    : {}),
})

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.addInitScript(() => {
    window.__runtimePolicyViolations = []
    document.addEventListener("securitypolicyviolation", (event) =>
      window.__runtimePolicyViolations.push({
        directive: event.violatedDirective,
        effective: event.effectiveDirective,
        blocked: event.blockedURI,
        source: event.sourceFile,
        line: event.lineNumber,
        sample: event.sample,
      }),
    )
  })
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  const child = page.frames().find((frame) => frame !== page.mainFrame())
  await child.waitForFunction(() => Boolean(window.sdkQA))
  let current = {
    roomId: "room",
    questionId: "q1",
    epoch: 1,
    sequence: 1,
    role: "spectator",
    phase: "answerCards",
    locale: "he",
    reducedMotion: false,
    title: "SDK show",
    question: "Question",
    questionType: "single",
    answers: Array.from({ length: 4 }, (_, i) => ({
      id: String(i),
      label: `Answer ${i + 1}`,
    })),
    leaders: [],
    personalResult: null,
    serverTime: 1000,
    deadline: 11000,
    remainingMs: 10000,
    paused: true,
    canAnswer: false,
    phaseElapsedMs: 0,
    presentation: {
      answerEntrance: "cascade-drop",
      answerEntranceKey: "q1-run1",
      answerEntranceElapsedMs: 0,
    },
    labels: { submit: "Submit", waiting: "Wait", results: "Results" },
  }
  let revision = 1
  async function send(changes = {}, initial = false) {
    current = {
      ...current,
      ...changes,
      epoch: current.epoch + 1,
      sequence: (revision += 1),
    }
    await page.evaluate(
      ({ snapshot, bootstrap }) => {
        const state = window.sdkHost
        document.getElementById("child").contentWindow.postMessage(
          {
            v: 1,
            channel: "a".repeat(64),
            roomId: snapshot.roomId,
            questionId: snapshot.questionId,
            role: snapshot.role,
            epoch: snapshot.epoch,
            sequence: (state.sequence += 1),
            type: bootstrap ? "BOOTSTRAP" : "STATE_SNAPSHOT",
            snapshot,
            ...(bootstrap ? { assetMap: {} } : {}),
          },
          "*",
        )
      },
      { snapshot: current, bootstrap: initial },
    )
    await child.waitForFunction(
      (expected) =>
        window.sdkQA.sample().question === expected.questionId &&
        window.sdkQA.sample().phase === expected.phase,
      current,
    )
    await child.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        }),
    )
  }
  const sample = () => child.evaluate(() => window.sdkQA.sample())
  const record = (name) => {
    checks.push(name)
    console.log("PASS", name)
  }
  const snapshot = () => structuredClone(current)
  await send({}, true)
  assert.deepEqual(
    await page.evaluate(() =>
      window.sdkHost.messages
        .filter((m) => m.type === "RUNTIME_CAPABILITIES")
        .map((m) => m.snapshotMetadataVersion),
    ),
    [1, 2, 3],
  )
  record("additive v1/v2/v3 negotiation")
  assert(
    await child.evaluate(async () => {
      await document.fonts.load('16px "Rubik Variable"', "תשובה")

      return document.fonts.check('16px "Rubik Variable"', "תשובה")
    }),
  )
  record("native Rubik font is available without network")

  const presets = {
    "cascade-drop": [1000, 620],
    "magnetic-flip": [840, 380],
    "snap-build": [1100, 460],
  }
  let epoch = 1
  for (const manual of [false, true]) {
    for (const [preset, [duration, stagger]] of Object.entries(presets)) {
      for (const count of [2, 3, 5]) {
        const key = `preset-${(epoch += 1)}`
        await send({
          questionId: key,
          epoch,
          phase: "answerCards",
          paused: true,
          phaseElapsedMs: 0,
          scene: { preset: manual ? "markers" : "primitives" },
          answers: Array.from({ length: count }, (_, i) => ({
            id: String(i),
            label: `Answer ${i}`,
          })),
          presentation: {
            answerEntrance: preset,
            answerEntranceKey: key,
            answerEntranceElapsedMs: 0,
          },
        })
        let state = await sample()
        const tracks = state.animations.filter((a) =>
          /^answer:[0-9]+$/.test(a.marker ?? ""),
        )
        assert.equal(
          tracks.length,
          count,
          JSON.stringify({ preset, manual, count, state }),
        )
        assert.deepEqual(
          tracks.map((t) => t.delay),
          Array.from({ length: count }, (_, i) => i * stagger),
        )
        assert(tracks.every((t) => t.duration === duration))
        assert(state.cards.every((c) => c.opacity < 0.01))
        const serials = state.animations.map((a) => a.serial)
        await send({ sequence: revision + 1 })
        assert.deepEqual(
          (await sample()).animations.map((a) => a.serial),
          serials,
        )
        await send({
          presentation: {
            ...current.presentation,
            answerEntranceElapsedMs: 350,
          },
        })
        state = await sample()
        assert(state.animations.every((a) => Math.abs(a.time - 350) < 1))
        assert(state.cards[0].opacity > 0.1)
        assert(state.cards.at(-1).opacity < 0.01)
        await send({ phase: "voting", epoch: epoch + 1000 })
        assert.deepEqual(
          (await sample()).animations.map((a) => a.serial),
          serials,
          "phase/transport epoch must not replay",
        )
        await send({
          presentation: {
            ...current.presentation,
            answerEntranceElapsedMs: 10000,
          },
        })
        state = await sample()
        assert(
          state.cards.every(
            (c) => c.opacity > 0.99 && c.width > 0 && c.height > 0,
          ),
        )
        assert(
          state.cards.every(
            (c) =>
              c.color === "rgb(251, 202, 137)" &&
              c.background === "rgb(66, 100, 135)",
          ),
        )
        assert(
          state.cards.every((c) => c.transform !== "none"),
          "authored card rotation survives",
        )
        record(`${manual ? "markers" : "primitives"}:${preset}:${count}`)
      }
    }
  }
  const stable = snapshot()
  await send({
    questionId: "reduced",
    epoch: (epoch += 1),
    phase: "answerCards",
    paused: false,
    reducedMotion: true,
    presentation: {
      answerEntrance: "cascade-drop",
      answerEntranceKey: "reduced",
      answerEntranceElapsedMs: 0,
    },
  })
  assert.equal((await sample()).animations.length, 0)
  assert((await sample()).cards.every((c) => c.opacity > 0.99))
  await send({ reducedMotion: false })
  assert.equal(
    (await sample()).animations.length,
    0,
    "turning accessibility off never hides already visible cards",
  )
  record("reduced-motion stability")
  await send({
    questionId: "late",
    epoch: (epoch += 1),
    phase: "voting",
    paused: false,
    presentation: {
      answerEntrance: "cascade-drop",
      answerEntranceKey: "late",
      answerEntranceElapsedMs: 10000,
    },
  })
  assert.equal((await sample()).animations.length, 0)
  assert((await sample()).cards.every((c) => c.opacity > 0.99))
  record("late admission settles")

  for (const preset of [
    "none",
    "fade",
    "slide-up",
    "slide-side",
    "zoom-soft",
    "spotlight",
    "curtain",
    "pop-bounce",
    "wobble-settle",
    "cascade",
    "fan-flip",
    "wipe-ripple",
  ]) {
    const key = `stage-${(epoch += 1)}`
    await send({
      questionId: key,
      epoch,
      phase: "question",
      answers: [],
      paused: true,
      phaseElapsedMs: 0,
      presentation: {
        answerEntranceKey: key,
        stageAnimations: {
          questionEntrance: {
            preset,
            durationMs: 900,
            timing: "simultaneous",
            staggerMs: 90,
          },
        },
      },
    })
    const state = await sample()
    assert.equal(
      state.animations.length,
      preset === "none" ? 0 : 1,
      JSON.stringify({ preset, state }),
    )

    if (preset !== "none") {
      assert.equal(state.animations[0].duration, 900)
    }

    record(`stage:${preset}`)
  }

  await send({
    ...stable,
    questionId: "player",
    epoch: (epoch += 1),
    role: "player",
    questionType: "multi",
    phase: "voting",
    paused: false,
    canAnswer: true,
    scene: { preset: "primitives" },
    presentation: {
      answerEntrance: "cascade-drop",
      answerEntranceKey: "player",
      answerEntranceElapsedMs: 0,
    },
    answers: [
      { id: "0", label: "One" },
      { id: "1", label: "Two" },
    ],
  })
  assert.equal((await sample()).animations.length, 0)
  assert((await sample()).cards.every((card) => card.opacity > 0.99))
  record("player controls remain immediate with display entrance selected")
  await child.locator("#choose-0").click()
  await child.locator("#choose-1").click()
  await child.locator("#submit").click()
  assert.deepEqual(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "ANSWER_INTENT").at(-1)
          .optionIds,
    ),
    ["0", "1"],
  )
  record("multi-selection and submit")
  const sentCount = await page.evaluate(
    () =>
      window.sdkHost.messages.filter((m) => m.type === "ANSWER_INTENT").length,
  )
  await send({ paused: true })
  await child.evaluate(() => window.sdkQA.submit(["0"]))
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "ANSWER_INTENT")
          .length,
    ),
    sentCount,
  )
  await send({ paused: false, questionType: "single" })
  await child.evaluate(() => window.sdkQA.submit(["0", "1"]))
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "ANSWER_INTENT")
          .length,
    ),
    sentCount,
  )
  record("paused/invalid selection rejected before send")
  await send({
    questionId: "estimate",
    epoch: (epoch += 1),
    questionType: "estimation",
    estimation: { min: 0, max: 100, step: 1, inputMode: "input" },
    answers: [],
  })
  await child.locator("input").fill("42")
  await child.locator("#estimate-submit").click()
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages
          .filter((m) => m.type === "ESTIMATION_ANSWER_INTENT")
          .at(-1).value,
    ),
    42,
  )
  const estimates = await page.evaluate(
    () =>
      window.sdkHost.messages.filter(
        (m) => m.type === "ESTIMATION_ANSWER_INTENT",
      ).length,
  )
  await child.evaluate(() => {
    window.sdkQA.estimate(Infinity)
    window.sdkQA.estimate(-1)
    window.sdkQA.estimate(101)
  })
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter(
          (m) => m.type === "ESTIMATION_ANSWER_INTENT",
        ).length,
    ),
    estimates,
  )
  record("finite bounded estimation")

  await send({
    questionId: "lobby",
    epoch: (epoch += 1),
    role: "spectator",
    phase: "lobby",
    canAnswer: false,
    questionType: "single",
    estimation: undefined,
    answers: [],
    joinUrl: "https://example.test/game",
    joinCode: "123456",
    joinPhoneNumber: "+1234567",
  })
  assert.equal(await child.locator("[data-tadazz-room-join] svg").count(), 1)
  assert.equal(
    await child.locator("[data-tadazz-join-code]").textContent(),
    "123456",
  )
  record("QR and joining")
  await child.locator("[data-tadazz-room-join] a").click()
  await page.waitForFunction(() =>
    window.sdkHost.messages.some((m) => m.type === "JOIN_INTENT"),
  )
  record("trusted join intent replaces blocked iframe navigation")

  await send({
    questionId: "media",
    epoch: (epoch += 1),
    phase: "interlude",
    media: { key: "movie-1", type: "video", fit: "contain" },
  })
  await page.waitForFunction(() =>
    window.sdkHost.messages.some(
      (m) =>
        m.type === "MEDIA_LAYOUT" &&
        m.mediaKey === "movie-1" &&
        m.rect?.width > 0,
    ),
  )
  const media = await page.evaluate(() =>
    window.sdkHost.messages
      .filter((m) => m.type === "MEDIA_LAYOUT" && m.rect)
      .at(-1),
  )
  assert(
    media.rect.x >= 0 &&
      media.rect.x + media.rect.width <= 1 &&
      media.rect.y >= 0 &&
      media.rect.y + media.rect.height <= 1,
  )
  await send({ media: undefined })
  await page.waitForFunction(() =>
    window.sdkHost.messages.some(
      (m) =>
        m.type === "MEDIA_LAYOUT" &&
        m.mediaKey === "movie-1" &&
        m.rect === null,
    ),
  )
  record("trusted media slot geometry and cleanup")

  await send({
    questionId: "editable",
    epoch: (epoch += 1),
    phase: "answerCards",
    answers: [{ id: "0", label: "One" }],
    paused: true,
    presentation: {
      answerEntrance: "native",
      answerEntranceKey: "editable",
      elements: { "answer:0": { color: "#112233", borderRadius: 13 } },
      editableElements: [],
    },
  })
  assert.equal(
    await child.locator(".my-card").evaluate((n) => getComputedStyle(n).color),
    "rgb(17, 34, 51)",
  )
  assert.equal(
    await child
      .locator(".my-card")
      .evaluate((n) => getComputedStyle(n).borderRadius),
    "13px",
  )
  record("Studio override reaches external card")
  const selections = await page.evaluate(
    () =>
      window.sdkHost.messages.filter((m) => m.type === "ELEMENT_SELECT").length,
  )
  await child.locator(".my-card").click()
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "ELEMENT_SELECT")
          .length,
    ),
    selections,
  )
  await send({ presentation: { ...current.presentation, editing: true } })
  await child.locator(".my-card").click()
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages
          .filter((m) => m.type === "ELEMENT_SELECT")
          .at(-1).elementId,
    ),
    "answer:0",
  )
  record("Studio semantic selection is opt-in and survives opaque iframe")
  await send({
    presentation: {
      ...current.presentation,
      elements: { "answer:0": { width: 80 } },
    },
  })
  await page.waitForFunction(() =>
    window.sdkHost.messages.some(
      (m) =>
        m.type === "ELEMENT_SELECT" &&
        m.action === "measure" &&
        m.rect?.width > 0,
    ),
  )
  record("selected geometry tracks authored size changes")

  await send({
    questionId: "story-tie",
    role: "manager",
    phase: "interlude",
    paused: false,
    canResolveStoryTie: true,
    presentation: { ...current.presentation, editing: false },
    fullShow: {
      tieCandidates: [
        { answerIndex: 3, label: "Candidate Three", count: 2, percentage: 50 },
      ],
      tieResolvedIndex: null,
    },
  })
  await child.locator("[data-tadazz-story-tie] button").click()
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages
          .filter((m) => m.type === "STORY_TIE_INTENT")
          .at(-1).candidateIndex,
    ),
    0,
  )
  const ties = await page.evaluate(
    () =>
      window.sdkHost.messages.filter((m) => m.type === "STORY_TIE_INTENT")
        .length,
  )
  await child.evaluate(() => {
    window.sdkQA.resolveTie(-1)
    window.sdkQA.resolveTie(1)
    window.sdkQA.resolveTie(0.5)
  })
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "STORY_TIE_INTENT")
          .length,
    ),
    ties,
  )
  await send({ phase: "voting" })
  assert(await child.locator("[data-tadazz-story-tie] button").isDisabled())
  await child.evaluate(() => window.sdkQA.resolveTie(0))
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "STORY_TIE_INTENT")
          .length,
    ),
    ties,
  )
  await send({ phase: "interlude", canResolveStoryTie: false })
  assert(await child.locator("[data-tadazz-story-tie] button").isDisabled())
  await child.evaluate(() => window.sdkQA.resolveTie(0))
  assert.equal(
    await page.evaluate(
      () =>
        window.sdkHost.messages.filter((m) => m.type === "STORY_TIE_INTENT")
          .length,
    ),
    ties,
  )
  record("Story tie action preserves manager authority and candidate offset")
  assert.deepEqual(
    await child.evaluate(() => window.__runtimePolicyViolations),
    [],
  )
  assert(
    await child.evaluate(() => {
      const nonce = document.querySelector(
        'meta[name="tadazz-style-nonce"]',
      )?.content

      return (
        nonce &&
        [...document.querySelectorAll("[data-studio-theme-scope] style")].every(
          (style) => style.nonce === nonce,
        )
      )
    }),
  )
  record("production CSP admits nonce-bound SDK styles without violations")
  const previous = await sample()
  await page.evaluate(() => {
    const forgedSnapshot = { roomId: "ignored" }
    document
      .getElementById("child")
      .contentWindow.postMessage(
        { type: "STATE_SNAPSHOT", snapshot: forgedSnapshot },
        "*",
      )
  })
  await child.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(resolve)
      }),
  )
  assert.equal((await sample()).question, previous.question)
  record("malformed parent snapshot ignored")
  await page.evaluate(() => {
    const state = window.sdkHost
    document.getElementById("child").contentWindow.postMessage(
      {
        v: 1,
        channel: "a".repeat(64),
        roomId: "room",
        questionId: "editable",
        role: "spectator",
        epoch: 99999,
        sequence: (state.sequence += 1),
        type: "DISPOSE",
      },
      "*",
    )
  })
  await child.waitForFunction(
    () => document.getElementById("root").children.length === 0,
  )
  assert.equal(await child.evaluate(() => document.getAnimations().length), 0)
  record("dispose releases DOM and animation owners")
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await writeFile(
    path.join(output, "browser-receipt.json"),
    JSON.stringify(
      {
        engine,
        browserVersion: browser.version(),
        status: process.exitCode ? "FAIL" : "PASS",
        checks,
        errors,
        bundleBytes: js.length,
        cssBytes: css.length,
        captureBridgeSha256: createHash("sha256")
          .update(captureBridge.source)
          .digest("hex"),
      },
      null,
      2,
    ),
  )
  await browser.close()
  server.close()
}
