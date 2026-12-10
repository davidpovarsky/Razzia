import assert from "node:assert/strict"
import path from "node:path"
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { readFile, writeFile, mkdir, stat } from "node:fs/promises"
import { createServer } from "node:http"

const [
  sourceRoot,
  dependencyRequireFrom,
  dependencyNodePath,
  publicFallbackRoot,
  factoryInput,
  output,
  mode,
  fixtureInput,
] = process.argv.slice(2)
for (const value of [
  sourceRoot,
  dependencyRequireFrom,
  dependencyNodePath,
  publicFallbackRoot,
  factoryInput,
  output,
  fixtureInput,
])
  assert(path.isAbsolute(value))
assert(["before", "candidate"].includes(mode))
const require = createRequire(dependencyRequireFrom)
const { build } = require("esbuild")
const { chromium, webkit } = require("@playwright/test")
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const factoryPath = path.join(
  sourceRoot,
  "extensions/src/core/show-library/celebration-games.ts",
)
const factoryBytes = await readFile(factoryInput)
const fixtureBytes = await readFile(fixtureInput)
await mkdir(output, { recursive: false })
const report = {
  schemaVersion: 2,
  status: "INCOMPLETE",
  mode,
  startedAt: new Date().toISOString(),
  scope:
    "Native React provider/controller/Stage component acceptance only. Linux Chromium and WebKit emulate viewports; no physical device, application bundle, socket, client data, deployment or independent visual acceptance.",
  factory: {
    logicalPath: factoryPath,
    input: factoryInput,
    sha256: hash(factoryBytes),
  },
  screenshotFiles: [],
  videos: [],
  cases: [],
  errors: [],
  requestsFailed: [],
  assetRequests: [],
  browserVersions: [],
  independentVisualAcceptance: false,
  physicalDeviceTest: false,
  priorRun: {
    status: "FAIL_RETAINED",
    sourceHead: "ce96721370c38d735017b4d43b425b893695459a",
    evidence:
      "/mnt/development/projects/tadazz-perfect-pair-instructions-evidence-494bee86-20261210/pp-instructions-runtime-v1",
    reusedAsFreshEvidence: false,
  },
  surfaceContract:
    "All original embedded 16:9 readability assertions remain active. Full-phone cases are the actual native Stage filling a component viewport; they are not full-application or physical-device acceptance. Any gallery-teaser scope decision belongs to independent QA after evidence.",
}
const save = (name, value) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
  })
let browser, server, activePage, activeIdentity, sourceInputs
const frame = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const captions = [...document.querySelectorAll(".pp-instructions__caption")]
    window.perfectPairCaptionFontLoads = await Promise.all(
      captions.map(async (caption) => {
        const style = getComputedStyle(caption)
        const text = caption.textContent?.trim() ?? ""
        const font = [
          style.fontStyle,
          style.fontWeight,
          style.fontSize,
          style.fontFamily,
        ].join(" ")
        const faces = await document.fonts.load(font, text)
        return {
          text,
          font,
          family: style.fontFamily,
          weight: style.fontWeight,
          checked: document.fonts.check(font, text),
          faces: faces.map((face) => ({
            family: face.family,
            weight: face.weight,
            style: face.style,
            status: face.status,
            unicodeRange: face.unicodeRange,
          })),
        }
      }),
    )
    await document.fonts.ready
    await Promise.all(
      [...document.images].map((image) =>
        image.decode().catch(() => undefined),
      ),
    )
    const stage = document.querySelector(".tzv4-stage")
    if (!stage) throw new Error("Native stage absent")
    const finite = stage
      .getAnimations({ subtree: true })
      .filter((animation) => {
        const t = animation.effect?.getComputedTiming()
        return (
          animation.playState === "running" &&
          t &&
          Number.isFinite(t.endTime) &&
          t.endTime < 3000
        )
      })
    await Promise.allSettled(finite.map((animation) => animation.finished))
  })
  await frame(page)
}
async function shot(page, label) {
  const file = label + ".png"
  const bytes = await page.screenshot({
    path: path.join(output, file),
    fullPage: false,
    timeout: 3000,
  })
  report.screenshotFiles.push({
    file,
    bytes: bytes.length,
    sha256: hash(bytes),
    identity: activeIdentity,
  })
}
async function observe(page) {
  return page.evaluate(() => {
    const box = (node) => {
      if (!node) return null
      const b = node.getBoundingClientRect(),
        s = getComputedStyle(node)
      return {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        right: b.right,
        bottom: b.bottom,
        visible:
          s.display !== "none" &&
          s.visibility !== "hidden" &&
          Number(s.opacity) > 0,
        opacity: s.opacity,
        color: s.color,
        fontSize: Number.parseFloat(s.fontSize),
        fontFamily: s.fontFamily,
        fontWeight: s.fontWeight,
        fontStyle: s.fontStyle,
        lineHeight: s.lineHeight,
        textShadow: s.textShadow,
        background: s.background,
        overflow: s.overflow,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
        text: node.textContent?.trim() ?? "",
        offsetLeft: node.offsetLeft,
        offsetTop: node.offsetTop,
      }
    }
    const text = (node) => {
      if (!node) return null
      const range = document.createRange()
      range.selectNodeContents(node)
      return {
        ...box(node),
        glyphs: [...range.getClientRects()]
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            right: r.right,
            bottom: r.bottom,
          })),
      }
    }
    const stage = document.querySelector(".tzv4-stage")
    const section = document.querySelector(".pp-instructions")
    const native = window.perfectPairQA.sample()
    return {
      native,
      viewport: {
        width: innerWidth,
        height: innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      },
      frame: box(document.getElementById("root")),
      stage: box(stage),
      nativeLayout: stage?.getAttribute("data-native-layout") ?? null,
      nativeResponsive:
        document
          .querySelector(".tzv4-viewport")
          ?.getAttribute("data-native-responsive") ?? null,
      stageLogicalSize: stage
        ? { width: stage.clientWidth, height: stage.clientHeight }
        : null,
      sectionPortrait:
        section?.getAttribute("data-instructions-portrait") ?? null,
      section: box(section),
      stageScale: stage
        ? getComputedStyle(stage).getPropertyValue("--scale").trim()
        : null,
      effectiveScale: stage
        ? stage.getBoundingClientRect().width / stage.clientWidth
        : null,
      direction: section?.getAttribute("dir") ?? null,
      header: box(section?.querySelector(".pp-instructions__header")),
      brand: text(section?.querySelector(".pp-instructions__brand")),
      heading: text(
        section?.querySelector(".pp-instructions__title-fit > .stage-fit-text"),
      ),
      headingFitContainer: box(
        section?.querySelector(".pp-instructions__title-fit"),
      ),
      headingFrame: box(section?.querySelector(".pp-instructions__title")),
      footer: text(section?.querySelector(".pp-instructions__poll-note")),
      cards: [...document.querySelectorAll(".pp-instructions__card")].map(
        (card) => ({
          id: card.getAttribute("data-instruction-step"),
          card: box(card),
          number: text(card.querySelector(".pp-instructions__number")),
          object: box(card.querySelector(".pp-instructions__illustration")),
          caption: text(card.querySelector(".pp-instructions__caption")),
        }),
      ),
      phone: box(document.querySelector(".pp-instructions__phone")),
      phoneGrid: box(document.querySelector(".pp-instructions__keys")),
      keys: [...document.querySelectorAll(".pp-instructions__key")].map(
        (key) => ({
          ...text(key),
          answerKey: key.getAttribute("data-answer-key"),
        }),
      ),
      images: [...document.querySelectorAll(".pp-instructions img")].map(
        (image) => ({
          src: image.getAttribute("src"),
          complete: image.complete,
          naturalWidth: image.naturalWidth,
          naturalHeight: image.naturalHeight,
        }),
      ),
      legacyPhoneCount: document.querySelectorAll(".full-phone").length,
      normalBody: document.body.textContent,
      captionFonts: window.perfectPairCaptionFontLoads ?? [],
      fontFaceSet: [...document.fonts].map((face) => ({
        family: face.family,
        weight: face.weight,
        style: face.style,
        status: face.status,
        unicodeRange: face.unicodeRange,
      })),
      currentBackground: [
        ...document.querySelectorAll(
          '[data-testid="tadazz-backdrop"], [data-testid="tadazz-backdrop"] *',
        ),
      ].map(box),
    }
  })
}
const inside = (inner, outer, tolerance = 1) =>
  inner &&
  outer &&
  inner.x >= outer.x - tolerance &&
  inner.y >= outer.y - tolerance &&
  inner.right <= outer.right + tolerance &&
  inner.bottom <= outer.bottom + tolerance
const overlap = (a, b) =>
  a &&
  b &&
  a.visible !== false &&
  b.visible !== false &&
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1
function checkText(value, parent, label, failures, minScreen, scale) {
  const check = (condition, message) => {
    if (!condition) failures.push(label + ": " + message)
  }
  check(Boolean(value?.visible && value?.text), "visible nonempty text")
  if (!value || !parent) return
  check(inside(value, parent, 2), "text element contained")
  check(
    value.scrollWidth <= value.clientWidth + 1 &&
      value.scrollHeight <= value.clientHeight + 1,
    "text scroll bounds fit",
  )
  for (const glyph of value.glyphs)
    check(inside(glyph, value, 2), "painted glyph range fits text box")
  check(
    value.fontSize * scale >= minScreen - 0.15,
    "effective font floor " +
      minScreen +
      "px, observed " +
      (value.fontSize * scale).toFixed(3) +
      "px",
  )
  check(value.textShadow === "none", "no unintended text glow")
}
function checkCandidate(observation, config, failures) {
  const check = (condition, message) => {
    if (!condition) failures.push(message)
  }
  const native = observation.native,
    route = native.route
  check(native.errors.length === 0, "native controller errors absent")
  check(
    route.themeId === (config.game ?? "perfect-pair") &&
      route.version === "1.1.0",
    "exact native theme binding",
  )
  check(
    route.renderer === "tadazz-classic-stage",
    "actual celebration renderer identity",
  )
  check(
    observation.stage?.visible && observation.stage.width > 0,
    "native Stage painted",
  )
  check(
    observation.viewport.scrollWidth <= observation.viewport.width + 1,
    "no horizontal document overflow",
  )
  if (config.game === "birthday-spotlight" || config.card === "round") {
    check(
      !observation.section && observation.cards.length === 0,
      "Perfect Pair instructions do not replace another native scene",
    )
    if (config.forcePhone) {
      check(
        route.nativePreset === "phone-instructions",
        "control traverses same semantic preset",
      )
      check(
        observation.legacyPhoneCount === 1,
        "other family keeps existing native phone",
      )
    } else {
      check(
        route.nativeKind === "transition",
        "original round remains native transition",
      )
    }
    return
  }
  check(
    route.authoredCardKey === "how-to-play" &&
      route.authoredCardKind === "animation",
    "factory uses stable semantic instruction card",
  )
  check(
    route.nativePreset === "phone-instructions" &&
      route.roundtripPreset === "phone-instructions",
    "preset survives actual native roundtrip",
  )
  check(
    route.visualSlot === "interlude",
    "authored animation uses the actual native application slot",
  )
  const step = route.plan.find((entry) => entry.op === "showFullShowScene")
  check(
    step?.scene === "phone-instructions",
    "real director routes actual native preset",
  )
  if (config.title === undefined) {
    check(
      route.authoredTitle.undefined &&
        route.nativeTitle.undefined &&
        route.roundtripTitle.undefined &&
        step?.title.undefined,
      "absent title stays absent throughout factory, converter, roundtrip and director",
    )
    check(
      observation.heading?.text === route.expectedLocalizedTitle,
      "native component applies selected-language title fallback",
    )
    if (config.locale === "he")
      check(
        observation.heading?.text !== "How to play",
        "Hebrew title is not synthesized English",
      )
  } else {
    check(
      route.nativeTitle.value === config.title &&
        route.roundtripTitle.value === config.title &&
        step?.title.value === config.title,
      "authored heading preserved through native data path",
    )
    check(
      observation.heading?.text === config.title,
      "authored heading preserved on stage",
    )
  }
  check(
    observation.direction === (config.locale === "he" ? "rtl" : "ltr"),
    "actual native text direction",
  )
  check(
    observation.captionFonts.length === 3 &&
      observation.captionFonts.every(
        (font) =>
          font.checked &&
          font.faces.length > 0 &&
          font.faces.every((face) => face.status === "loaded") &&
          font.faces.some((face) => face.family.includes("Rubik Variable")),
      ),
    "actual rendered caption text has loaded matching installed Rubik font faces",
  )
  check(
    observation.cards.length === 3,
    "three native sculptural instruction cards",
  )
  check(
    JSON.stringify(observation.cards.map((card) => card.id)) ===
      JSON.stringify(["listen", "answer", "score"]),
    "stable step identity order",
  )
  check(
    observation.legacyPhoneCount === 0,
    "Perfect Pair uses physical keypad composition",
  )
  const scale = observation.effectiveScale
  check(
    Number.isFinite(scale) && scale > 0,
    "positive observed native transform scale",
  )
  if (config.surfacePurpose === "full-phone") {
    check(
      observation.nativeResponsive === "portrait" &&
        observation.nativeLayout === "portrait" &&
        observation.sectionPortrait === "true",
      "real registered capability activates the native portrait layout",
    )
    check(
      observation.stageLogicalSize?.width === 960 &&
        Math.abs(
          observation.stageLogicalSize.height -
            (960 * config.surface.height) / config.surface.width,
        ) <= 1,
      "actual native Stage uses the owner's responsive logical dimensions",
    )
    check(
      Math.abs(observation.stage.width - config.surface.width) <= 1 &&
        Math.abs(observation.stage.height - config.surface.height) <= 1 &&
        inside(observation.stage, observation.frame, 1),
      "functional full-phone native Stage fills its local viewport",
    )
  } else {
    check(
      observation.nativeLayout === null &&
        observation.stageLogicalSize?.width === 1920 &&
        observation.stageLogicalSize?.height === 1080,
      "original embedded and desktop cases retain canonical native geometry",
    )
  }
  if (observation.section)
    check(
      inside(observation.section, observation.stage, 2),
      "instructions inside native Stage",
    )
  checkText(observation.brand, observation.header, "brand", failures, 12, scale)
  checkText(
    observation.heading,
    observation.headingFrame,
    "heading",
    failures,
    14,
    scale,
  )
  checkText(
    observation.footer,
    observation.section,
    "footer",
    failures,
    12,
    scale,
  )
  check(
    observation.footer?.text === route.expectedPollNote,
    "poll note remains localized native text",
  )
  check(
    !overlap(observation.brand, observation.heading),
    "brand and title do not overlap",
  )
  for (const [index, item] of observation.cards.entries()) {
    check(
      inside(item.card, observation.section, 2),
      "card " + index + " inside scene",
    )
    checkText(item.caption, item.card, "caption " + index, failures, 14, scale)
    checkText(item.number, item.card, "medallion " + index, failures, 12, scale)
    check(
      item.caption?.text === route.expectedCaptions[index],
      "caption " + index + " uses actual localized resource",
    )
    check(
      item.number?.text === String(index + 1),
      "medallion " + index + " retains step number",
    )
    check(
      item.caption?.color === "rgb(255, 249, 235)",
      "authored cream caption ink",
    )
    check(
      item.number?.color === "rgb(23, 61, 41)",
      "authored emerald medallion ink",
    )
    check(
      !overlap(item.number, item.caption),
      "medallion/caption separation " + index,
    )
    check(
      !overlap(item.number, item.object),
      "medallion/object separation " + index,
    )
    check(
      !overlap(item.caption, item.object),
      "object/caption separation " + index,
    )
    check(
      !overlap(item.card, observation.header) &&
        !overlap(item.card, observation.footer),
      "card/header/footer separation " + index,
    )
  }
  for (let i = 0; i < observation.cards.length; i++)
    for (let j = i + 1; j < observation.cards.length; j++) {
      check(
        !overlap(observation.cards[i].card, observation.cards[j].card),
        "sculptural cards do not overlap",
      )
    }
  check(
    JSON.stringify(observation.keys.map((key) => key.text)) ===
      JSON.stringify([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "*",
        "0",
        "#",
      ]),
    "complete standard twelve-key telephone",
  )
  check(
    new Set(observation.keys.map((key) => key.offsetLeft)).size === 3,
    "physical keypad has three columns",
  )
  check(
    new Set(observation.keys.map((key) => key.offsetTop)).size === 4,
    "physical keypad has four rows",
  )
  check(
    observation.keys.filter((key) => key.answerKey === "true").length === 5,
    "only actual answer keys 1–5 highlighted",
  )
  check(
    inside(observation.phone, observation.cards[1]?.object, 3),
    "physical handset stays inside illustration region",
  )
  for (const key of observation.keys) {
    check(
      key.visible && key.width > 0 && key.height > 0,
      "physical key " + key.text + " visible",
    )
    for (const glyph of key.glyphs)
      check(inside(glyph, key, 1.5), "physical key glyph " + key.text + " fits")
  }
  const backgrounds = observation.images.filter((image) =>
    image.src?.endsWith("/backdrop.webp"),
  )
  check(
    backgrounds.length === (config.backdrop?.startsWith("authored-") ? 0 : 1),
    "authored background override is respected; default route retains derived cream backdrop",
  )
  if (config.backdrop === "authored-url") {
    check(
      route.nativeBackground?.url === route.authoredBackground?.url &&
        route.roundtripBackground?.url === route.authoredBackground?.url,
      "authored image survives actual schema and roundtrip",
    )
    check(
      observation.currentBackground.some((layer) =>
        layer.background.includes("instructions/trophy.webp"),
      ),
      "actual Stage retains authored image paint",
    )
  }
  if (config.backdrop === "authored-fill") {
    check(
      route.nativeBackground?.fill?.color === "#182a42" &&
        route.roundtripBackground?.fill?.color === "#182a42",
      "authored fill survives actual schema and roundtrip",
    )
    check(
      observation.currentBackground.some((layer) =>
        layer.background.includes("rgb(24, 42, 66)"),
      ),
      "actual Stage retains authored fill paint",
    )
  }
  const expectedAssets = ["panel.webp", "microphone.webp", "trophy.webp"]
  for (const filename of expectedAssets)
    check(
      observation.images.some((image) => image.src?.endsWith("/" + filename)),
      "original-derived " + filename + " used",
    )
  check(
    observation.images.every(
      (image) =>
        image.complete && image.naturalWidth > 0 && image.naturalHeight > 0,
    ),
    "all actual original-derived images decode",
  )
}
const devices = [
  ["desktop", { width: 1440, height: 900 }, { width: 1426, height: 802.125 }],
  ["tablet", { width: 820, height: 1180 }, { width: 806, height: 453.375 }],
  ["phone", { width: 390, height: 844 }, { width: 376, height: 211.5 }],
]
async function staticCase(page, engine, label, viewport, config) {
  activeIdentity = { engine, label, viewport, config }
  const entry = {
    ...activeIdentity,
    surfaceClass: config.surfacePurpose ?? "original-embedded-or-desktop",
    failures: [],
  }
  try {
    await page.setViewportSize(viewport)
    await page.evaluate((config) => window.perfectPairQA.load(config), {
      reduced: true,
      ...config,
    })
    await settle(page)
    entry.observation = await observe(page)
    await shot(page, engine + "-" + label)
    if (mode === "candidate")
      checkCandidate(entry.observation, config, entry.failures)
    else {
      assert.equal(
        entry.observation.native.route.nativeKind,
        "transition",
        "actual old factory transition",
      )
      assert.equal(
        entry.observation.cards.length,
        0,
        "baseline must reproduce missing three-panel composition",
      )
      assert(entry.observation.stage?.width > 0, "old native Stage painted")
    }
  } catch (error) {
    entry.failures.push(error.stack ?? String(error))
    try {
      await shot(page, engine + "-" + label + "-failure")
    } catch {}
  }
  entry.status = entry.failures.length ? "FAIL" : "PASS"
  report.cases.push(entry)
}
async function motionCase(browser, origin, engine) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: {
      dir: path.join(output, "video"),
      size: { width: 1280, height: 800 },
    },
  })
  const page = await context.newPage()
  const label = engine + "-native-pause-replay"
  activePage = page
  activeIdentity = { engine, label, reduced: false }
  const entry = { ...activeIdentity, failures: [] }
  const check = (condition, message) => {
    if (!condition) entry.failures.push(message)
  }
  try {
    page.setDefaultTimeout(5000)
    page.on("pageerror", (error) =>
      report.errors.push({ engine, label, message: error.message }),
    )
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())
      return url.origin === origin || ["data:", "blob:"].includes(url.protocol)
        ? route.continue()
        : route.abort()
    })
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.perfectPairQA))
    await page.evaluate(() =>
      window.perfectPairQA.load({
        locale: "en",
        reduced: false,
        surface: { width: 1426, height: 802.125 },
      }),
    )
    await page.waitForTimeout(550)
    const initial = await page.evaluate(() => window.perfectPairQA.sample())
    await page.evaluate(() => window.perfectPairQA.pause())
    await frame(page)
    const pausedStart = await page.evaluate(() => window.perfectPairQA.sample())
    await page.waitForTimeout(180)
    const pausedEnd = await page.evaluate(() => window.perfectPairQA.sample())
    // Retain real controller evidence even if the unchanged screenshot deadline fails.
    entry.samples = { initial, pausedStart, pausedEnd }
    const steps = (sample) =>
      sample.animations.filter((a) =>
        String(a.target).includes("pp-instructions__card"),
      )
    check(
      steps(initial).length === 3,
      "all three original cards use actual native WAAPI entrance",
    )
    check(
      steps(pausedStart).every((a) => a.playState === "paused"),
      "native controller pauses all three entrances",
    )
    check(
      steps(pausedEnd).every(
        (a, i) =>
          Math.abs(
            Number(a.currentTime) - Number(steps(pausedStart)[i]?.currentTime),
          ) <= 5,
      ),
      "native pause preserves animation clocks",
    )
    await shot(page, label + "-paused")
    await page.evaluate(() => window.perfectPairQA.resume())
    await page.waitForTimeout(200)
    const resumed = await page.evaluate(() => window.perfectPairQA.sample())
    entry.samples.resumed = resumed
    check(
      steps(resumed).some(
        (a, i) =>
          Number(a.currentTime) > Number(steps(pausedEnd)[i]?.currentTime) + 50,
      ),
      "native resume advances actual animation",
    )
    await settle(page)
    const terminal = await observe(page)
    entry.samples.terminal = terminal
    check(
      terminal.cards.length === 3 &&
        terminal.cards.every((item) => Number(item.card.opacity) >= 0.99),
      "all three cards remain visible after entrance",
    )
    await shot(page, label + "-terminal")
    await page.evaluate(() => window.perfectPairQA.replay())
    await page.waitForTimeout(100)
    const replay = await page.evaluate(() => window.perfectPairQA.sample())
    entry.samples.replay = replay
    check(
      steps(replay).length === 3 &&
        steps(replay).some((a) => Number(a.currentTime) < 400),
      "native replay restarts the original three entrances",
    )
    await page.evaluate(() => window.perfectPairQA.finish())
    entry.samples = {
      initial,
      pausedStart,
      pausedEnd,
      resumed,
      terminal,
      replay,
    }
    check(
      [initial, pausedStart, pausedEnd, resumed, replay].every(
        (sample) => sample.errors.length === 0,
      ),
      "native choreography has no controller errors",
    )
  } catch (error) {
    entry.failures.push(error.stack ?? String(error))
  } finally {
    const video = page.video()
    await page
      .evaluate(() => window.perfectPairQA?.unmount())
      .catch(() => undefined)
    await context.close()
    if (video) {
      const filename = await video.path()
      const bytes = await readFile(filename)
      report.videos.push({
        path: filename,
        bytes: bytes.length,
        sha256: hash(bytes),
        engine,
        label,
      })
    }
  }
  entry.status = entry.failures.length ? "FAIL" : "PASS"
  report.cases.push(entry)
}

try {
  const provenancePath = path.join(
    sourceRoot,
    "extensions/src/presentation/perfect-pair-instructions/artwork-provenance.json",
  )
  const provenance = JSON.parse(await readFile(provenancePath, "utf8"))
  report.artworkProvenance = {
    path: provenancePath,
    sha256: hash(await readFile(provenancePath)),
    reference: provenance.source_reference,
    assets: [],
  }
  for (const asset of provenance.assets) {
    const filename = path.join(
      sourceRoot,
      "packages/web/public/tadazz-show/celebrations/perfect-pair/1.2.0/instructions",
      asset.runtime_file,
    )
    const bytes = await readFile(filename)
    assert.equal(
      hash(bytes),
      asset.runtime_sha256,
      "exact original-derived asset pin",
    )
    report.artworkProvenance.assets.push({
      path: filename,
      bytes: bytes.length,
      sha256: hash(bytes),
    })
  }
  const bundle = await build({
    absWorkingDir: sourceRoot,
    nodePaths: [dependencyNodePath],
    entryPoints: [fixtureInput],
    outfile: path.join(output, "fixture.mjs"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    minify: false,
    metafile: true,
    alias: {
      "@razzia/extensions": path.join(sourceRoot, "extensions/src"),
      "@razzia/common": path.join(sourceRoot, "packages/common/src"),
      "@razzia/web": path.join(sourceRoot, "packages/web/src"),
      "@razzia/socket": path.join(sourceRoot, "packages/socket/src"),
    },
    plugins: [
      {
        name: "exact-perfect-pair-factory-projection",
        setup(builder) {
          builder.onLoad({ filter: /celebration-games\.ts$/ }, (args) =>
            args.path === factoryPath
              ? {
                  contents: factoryBytes.toString("utf8"),
                  loader: "ts",
                  resolveDir: path.dirname(factoryPath),
                }
              : undefined,
          )
          builder.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path.slice(0, -7)),
            namespace: "inline-css",
          }))
          builder.onLoad(
            { filter: /.*/, namespace: "inline-css" },
            async (args) => ({
              contents: await readFile(args.path, "utf8"),
              loader: "text",
            }),
          )
        },
      },
    ],
    external: ["/tadazz-show/*", "/fonts/*"],
    loader: {
      ".svg": "dataurl",
      ".png": "dataurl",
      ".webp": "dataurl",
      ".woff2": "dataurl",
      ".woff": "dataurl",
      ".ttf": "dataurl",
    },
    define: { "process.env.NODE_ENV": '"production"' },
  })
  sourceInputs = []
  for (const key of Object.keys(bundle.metafile.inputs)) {
    const logicalPath = key.startsWith("inline-css:")
      ? key.slice("inline-css:".length)
      : path.resolve(sourceRoot, key)
    const filename = logicalPath === factoryPath ? factoryInput : logicalPath
    const bytes = await readFile(filename)
    sourceInputs.push({
      path: filename,
      logicalPath,
      bytes: bytes.length,
      sha256: hash(bytes),
    })
  }
  await save("BUILD_INPUTS.json", sourceInputs)
  report.fontInputs = sourceInputs.filter(
    (input) =>
      /\.(?:woff2?|ttf)$/.test(input.path) ||
      (input.path.includes("@fontsource-variable") &&
        input.path.endsWith(".css")),
  )
  await save("BUILD_METAFILE.json", bundle.metafile)
  const script = await readFile(path.join(output, "fixture.mjs")),
    stylesheet = await readFile(path.join(output, "fixture.css"))
  const publicRoot = path.join(sourceRoot, "packages/web/public")
  const types = {
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  }
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost")
      if (url.pathname === "/") {
        response.writeHead(200, { "content-type": "text/html" })
        response.end(
          '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111;display:flex;align-items:center;justify-content:center;min-height:100vh"><div id="root" style="position:relative;width:100vw;height:100vh;overflow:hidden;flex:none"></div><script type="module" src="/fixture.mjs"></script></body></html>',
        )
      } else if (
        url.pathname === "/fixture.mjs" ||
        url.pathname === "/fixture.css"
      ) {
        response.writeHead(200, {
          "content-type": types[path.extname(url.pathname)],
        })
        response.end(url.pathname === "/fixture.mjs" ? script : stylesheet)
      } else if (url.pathname === "/favicon.ico") {
        response.writeHead(204)
        response.end()
      } else {
        let filename = path.resolve(
          publicRoot,
          decodeURIComponent(url.pathname).slice(1),
        )
        assert(
          filename.startsWith(publicRoot + path.sep),
          "Asset path outside authorized fixture root",
        )
        try {
          await stat(filename)
        } catch {
          filename = path.resolve(
            publicFallbackRoot,
            decodeURIComponent(url.pathname).slice(1),
          )
          assert(
            filename.startsWith(publicFallbackRoot + path.sep),
            "Asset path outside retained asset fallback",
          )
        }
        const bytes = await readFile(filename)
        report.assetRequests.push({
          url: url.pathname,
          path: filename,
          bytes: bytes.length,
          sha256: hash(bytes),
        })
        response.writeHead(200, {
          "content-type":
            types[path.extname(filename)] ?? "application/octet-stream",
        })
        response.end(bytes)
      }
    } catch (error) {
      report.requestsFailed.push({ url: request.url, message: error.message })
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  report.port = server.address().port
  const origin = "http://127.0.0.1:" + report.port
  const engines =
    mode === "candidate"
      ? [
          ["chromium", chromium],
          ["webkit", webkit],
        ]
      : [["chromium", chromium]]
  for (const [engine, launcher] of engines) {
    browser = await launcher.launch({ headless: true })
    report.browserVersions.push({ engine, version: browser.version() })
    const context = await browser.newContext()
    const page = await context.newPage()
    activePage = page
    page.setDefaultTimeout(5000)
    page.setDefaultNavigationTimeout(10000)
    page.on("pageerror", (error) =>
      report.errors.push({ engine, message: error.message }),
    )
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())
      return url.origin === origin || ["data:", "blob:"].includes(url.protocol)
        ? route.continue()
        : route.abort()
    })
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.perfectPairQA))
    if (mode === "before") {
      await staticCase(page, engine, "before-en-desktop", devices[0][1], {
        locale: "en",
        surface: devices[0][2],
      })
      await staticCase(page, engine, "before-he-phone", devices[2][1], {
        locale: "he",
        surface: devices[2][2],
      })
    } else {
      for (const locale of ["en", "he"])
        for (const [name, viewport, surface] of devices) {
          await staticCase(page, engine, locale + "-" + name, viewport, {
            locale,
            surface,
          })
        }
      for (const locale of ["en", "he"]) {
        const title =
          locale === "en"
            ? "Before the celebration begins, listen carefully, choose your answer and enjoy every moment together"
            : "לפני שהחגיגה מתחילה, מקשיבים היטב, בוחרים את התשובה ונהנים מכל רגע יחד עם המשפחה והחברים"
        await staticCase(
          page,
          engine,
          locale + "-phone-long-authored-heading",
          devices[2][1],
          { locale, title, surface: devices[2][2] },
        )
      }
      await staticCase(
        page,
        engine,
        "he-320-phone",
        { width: 320, height: 720 },
        { locale: "he", surface: { width: 306, height: 172.125 } },
      )
      await staticCase(
        page,
        engine,
        "other-family-phone-control",
        devices[0][1],
        {
          locale: "en",
          game: "birthday-spotlight",
          forcePhone: true,
          surface: devices[0][2],
        },
      )
      await staticCase(
        page,
        engine,
        "existing-perfect-pair-round-control",
        devices[0][1],
        { locale: "en", card: "round", surface: devices[0][2] },
      )
      for (const backdrop of ["authored-url", "authored-fill"]) {
        await staticCase(
          page,
          engine,
          backdrop + "-preservation",
          devices[0][1],
          { locale: "en", backdrop, surface: devices[0][2] },
        )
      }
      for (const locale of ["en", "he"]) {
        for (const viewport of [
          { width: 320, height: 720 },
          { width: 390, height: 844 },
        ]) {
          await staticCase(
            page,
            engine,
            locale + "-full-phone-" + viewport.width,
            viewport,
            {
              locale,
              surface: { ...viewport },
              surfacePurpose: "full-phone",
            },
          )
        }
        const title =
          locale === "en"
            ? "Before the celebration begins, listen carefully, choose your answer and enjoy every moment together"
            : "לפני שהחגיגה מתחילה, מקשיבים היטב, בוחרים את התשובה ונהנים מכל רגע יחד עם המשפחה והחברים"
        await staticCase(
          page,
          engine,
          locale + "-full-phone-320-long-authored-heading",
          { width: 320, height: 720 },
          {
            locale,
            title,
            surface: { width: 320, height: 720 },
            surfacePurpose: "full-phone",
          },
        )
      }
    }
    await page.evaluate(() => window.perfectPairQA.unmount())
    await context.close()
    if (mode === "candidate") await motionCase(browser, origin, engine)
    await browser.close()
    browser = undefined
  }
  for (const item of sourceInputs)
    assert.equal(
      hash(await readFile(item.path)),
      item.sha256,
      "Build input unchanged during native acceptance",
    )
  report.status =
    report.cases.every((entry) => entry.status === "PASS") &&
    report.errors.length === 0 &&
    report.requestsFailed.length === 0
      ? "PASS"
      : "FAIL"
} catch (error) {
  report.status = "FAIL"
  report.fatal = error.stack ?? String(error)
  if (activePage && !activePage.isClosed()) {
    try {
      await shot(activePage, "fatal")
    } catch {}
  }
} finally {
  if (browser)
    await browser.close().catch((error) => {
      report.browserCloseError = String(error)
    })
  if (server) await new Promise((resolve) => server.close(resolve))
  report.finishedAt = new Date().toISOString()
  report.passCount = report.cases.filter(
    (entry) => entry.status === "PASS",
  ).length
  report.failCount = report.cases.filter(
    (entry) => entry.status === "FAIL",
  ).length
  report.surfaceResults = ["original-embedded-or-desktop", "full-phone"].map(
    (surfaceClass) => {
      const cases = report.cases.filter(
        (entry) => entry.surfaceClass === surfaceClass,
      )
      return {
        surfaceClass,
        cases: cases.length,
        passed: cases.filter((entry) => entry.status === "PASS").length,
        failed: cases.filter((entry) => entry.status === "FAIL").length,
      }
    },
  )
  report.scopeDecision =
    "No embedded failure excluded from overall status; independent acceptance scope remains undecided."
  await save("NATIVE_REPORT.json", report)
  console.log(
    JSON.stringify({
      status: report.status,
      cases: report.cases.length,
      pass: report.passCount,
      fail: report.failCount,
      screenshots: report.screenshotFiles.length,
      videos: report.videos.length,
      port: report.port,
      fatal: report.fatal,
    }),
  )
}
if (report.status !== "PASS") process.exitCode = 1
