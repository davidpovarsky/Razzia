import fs from "node:fs/promises"
import path from "node:path"
import http from "node:http"
import { createRequire } from "node:module"

const source = process.env.TADAZZ_CONTINUITY_SOURCE
const dependencies = process.env.TADAZZ_CONTINUITY_DEPS
// Optional original BMS fixture; omitted uses the public SDK primitives and media lifecycle gates.
const themeSource = process.env.TADAZZ_CONTINUITY_THEME
const evidence = process.env.TADAZZ_CONTINUITY_EVIDENCE

if (!source || !dependencies || !evidence) {
  throw new Error(
    "Explicit isolated source, dependency and evidence paths required",
  )
}

const require = createRequire(
  path.join(dependencies, "extensions/package.json"),
)
const { build } = require("esbuild")
const { chromium } = createRequire(
  path.join(dependencies, "packages/e2e/package.json"),
)("@playwright/test")
await fs.mkdir(evidence, { recursive: true })
const stage =
  process.env.TADAZZ_CONTINUITY_STAGE ||
  path.join(
    source,
    "packages/web/src/features/game/components/tadazz-show/PackageStage.tsx",
  )
const runtime = path.join(source, "extensions/src/presentation/package-runtime")
const requestAuth = path.join(source, "packages/web/src/lib/request-auth.ts")
const js = JSON.stringify
const result = {
  fixture: `actual PackageStage, ThemeSandboxHost and SDK with ${
    themeSource ? "BMS source" : "SDK primitives"
  }`,
  lifecycleChecks: [],
  checks: [],
  clockChecks: [],
  expectedClockChecks: 2,
  network: "loopback-only",
  customerData: false,
}
const hostEntry = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {PackageStage} from ${js(stage)};
import {resolveShowTheme} from ${js(path.join(source, "extensions/src/core/show-themes/resolve.ts"))};
import {NativeQuestionMedia} from ${js(path.join(source, "extensions/src/presentation/tadazz-show/native-question-media.tsx"))};
const root = createRoot(document.getElementById('root'));
const phases=['opening','lobby','question','answerCards','voting','voteLocked','results','leaderboard','interlude','closing','personalResult'];
const nativeTheme=resolveShowTheme({role:'manager'});
const sandboxTheme={...nativeTheme,definition:{...nativeTheme.definition,id:'continuity-fixture',assets:[],runtime:{sourceDigest:'a'.repeat(64),buildDigest:'b'.repeat(64)},sandbox:{slots:Object.fromEntries(phases.map(x=>[x,'implemented'])),roles:['manager','spectator','player']}},slots:Object.fromEntries(Object.entries(nativeTheme.slots).map(([key,slot])=>[key,{...slot,logoAssetId:undefined,mediaAssetId:undefined,overlayAssetId:undefined}]))};
window.__theme=sandboxTheme;
window.__runtimeStates=[];
window.__lastMedia=null;
window.__serverClockOffset=0;
window.__nativeFrames=0;
new MutationObserver(()=>{if(document.querySelector('[data-native-fixture]')) window.__nativeFrames++;}).observe(document.getElementById('root'),{childList:true,subtree:true});
let props;
window.__render=(phase,id='q1',extra={})=>{
 const question={key:id,question:extra.hideMedia?'hide-media':'Who was the last speaker that we had in sem?',number:id==='q1'?1:2,totalQuestions:2,answerCount:3,options:phase==='question'?[]:[{label:'Answer one'},{label:'Answer two'},{label:'Answer three'}]};
 window.__theme=extra.native?nativeTheme:extra.atelier?{...sandboxTheme,definition:{...sandboxTheme.definition,id:'yhs-atelier'}}:sandboxTheme;
 const media=extra.media?{type:'audio',url:'/media/continuity.wav'}:undefined;
 const base={key:phase+':'+id,question,questionType:'single',...(media?{media,questionMediaType:'audio'}:{})};
 let scene=phase==='wait'?{kind:'wait',key:'wait:question-content',text:''}:phase==='results'?{...base,kind:'results',reveal:{mode:'quiz',counts:[1,2,0],percentages:[33,67,0],solutions:[1]}}:phase==='question'?{...base,kind:'question'}:{...base,kind:'voting',answers:question.options.map(x=>x.label),seconds:25,remainingSeconds:25,totalPlayers:3};
 props={scene,trustedMedia:media?<NativeQuestionMedia media={media} alt='Continuity media' muted controlledPaused={!!extra.paused} controlledTimeMs={0}/>:undefined,onRuntimeStateChange:(state)=>window.__runtimeStates.push(state),roomId:'fixture-room',questionId:id,epoch:extra.epoch??1,sequence:1,role:extra.role??'manager',paused:!!extra.paused,canAnswer:extra.role==='player'&&phase==='voting',voteLocked:phase==='voteLocked',remainingMs:25000,deadline:Date.now()+window.__serverClockOffset+25000,serverTime:Date.now()+window.__serverClockOffset,serverClockOffset:window.__serverClockOffset,onSubmit:()=>window.__submitted=(window.__submitted??0)+1,onFallback:()=>window.__fallbacks=(window.__fallbacks??0)+1};
 flushSync(()=>root.render(<PackageStage {...props}><div data-native-fixture>Native question{media?<NativeQuestionMedia media={media} alt='Native fallback media' muted controlledPaused={!!extra.paused} controlledTimeMs={0}/>:null}</div></PackageStage>));
};
window.__unmount=()=>flushSync(()=>root.unmount());
window.__render('question');
`
const presentationStub = `
export {AtelierBrush} from ${js(path.join(runtime, "AtelierBrush.tsx"))};
export {displayLobbyDialNumbers} from ${js(path.join(runtime, "../room-join/contract.ts"))};
export {ThemeSandboxHost} from ${js(path.join(runtime, "ThemeSandboxHost.tsx"))};
export {createPackageQuestionAdmission,packageQuestionContentSupported,packageCardsEntrance,packageTicketUsable,packageUsesSandboxForPhase,selectPackageFrame} from ${js(path.join(runtime, "question-family.ts"))};
export {createPackageSceneContinuity} from ${js(path.join(runtime, "scene-continuity.ts"))};
export {packageRuntimePhase,projectPackageClock,projectPackageScene,projectPackagePresentation,packageSceneImageUrls} from ${js(path.join(runtime, "projection.ts"))};
export {projectPackageLobbyAccess} from ${js(path.join(runtime, "lobby-access.ts"))};
export function useShowTheme(){return window.__theme}
`
const aliases = {
  "@razzia/extensions/presentation": presentationStub,
  "@razzia/web/lib/session":
    "export async function ensureSession(){return {token:'fixture-only'}}",
  "react-i18next":
    "const t=(key)=>({ 'game:confirm':'Confirm','extensions:packages.phases.lobby':'Waiting','extensions:packages.phases.results':'Results','extensions:packages.theme':'Game' }[key]??key);const i18n={language:'en'};export function useTranslation(){return {t,i18n}}",
}
const plugin = {
  name: "isolated-platform-services",
  setup(builder) {
    builder.onResolve(
      {
        filter:
          /^@razzia\/extensions\/presentation\/(?:package-runtime\/(?:media-slots|use-package-background-fill)|show-themes\/scene)$/,
      },
      (args) => ({
        path: path.join(
          source,
          "extensions/src/presentation",
          args.path.split("/presentation/")[1] +
            (args.path.endsWith("media-slots") ? ".tsx" : ".ts"),
        ),
      }),
    )
    builder.onResolve({ filter: /^@razzia\/web\/lib\/request-auth$/ }, () => ({
      path: requestAuth,
    }))
    builder.onResolve({ filter: /^\.\/session$/ }, (args) => {
      if (args.importer === requestAuth) {
        return { path: "@razzia/web/lib/session", namespace: "service" }
      }
    })

    builder.onResolve(
      { filter: /^(?:react(?:-dom)?(?:\/.*)?|zod)$/ },
      (args) => ({
        path: createRequire(
          path.join(dependencies, "packages/web/package.json"),
        ).resolve(args.path),
      }),
    )
    builder.onResolve(
      {
        filter:
          /^(?:@razzia\/extensions\/presentation|@razzia\/web\/lib\/session|react-i18next)$/,
      },
      (args) => ({ path: args.path, namespace: "service" }),
    )
    builder.onLoad({ filter: /.*/, namespace: "service" }, (args) => ({
      contents: aliases[args.path],
      loader: "ts",
      resolveDir: source,
    }))
  },
}
const common = {
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  // The web server serves these files; the fixture does not need them.
  external: ["/tadazz-show/*"],
  alias: {
    "@razzia/extensions/core": path.join(source, "extensions/src/core"),
  },
  loader: { ".woff2": "dataurl" },
  plugins: [plugin],
  logLevel: "silent",
}
await build({
  ...common,
  stdin: { contents: hostEntry, loader: "tsx", resolveDir: source },
  outfile: path.join(evidence, "host.js"),
})
await build({
  ...common,
  stdin: {
    contents: `${themeSource ? `import Theme from ${js(path.join(themeSource, "entry.tsx"))};` : `import React from 'react'; import {ThemeStage,QuestionTitle,AnswerCard,AnswerContent,ThemeMedia} from ${js(path.join(runtime, "sdk.tsx"))};function Theme({snapshot}){return <ThemeStage background={false}><section data-continuity-question-panel><QuestionTitle data-continuity-question-title/></section><section>{snapshot.answers.map(answer=><AnswerCard data-continuity-answer key={answer.id} answerId={answer.id}><AnswerContent answerId={answer.id}/></AnswerCard>)}</section>{snapshot.media && snapshot.question !== 'hide-media' ? <ThemeMedia style={{position:'absolute',left:120,top:360,width:360,height:90}}/> : null}</ThemeStage>}`}import {mount} from ${js(path.join(runtime, "sdk.tsx"))};window.__questionAnimations=0;document.addEventListener("animationstart",event=>{if(event.target?.matches?.(".bms-question-paper,.bms-question-title,[data-continuity-question-panel],[data-continuity-question-title]"))window.__questionAnimations++});mount(Theme);`,
    loader: "tsx",
    resolveDir: source,
  },
  outfile: path.join(evidence, "theme.js"),
})
// A local silent WAV exercises the real native audio element without private media.
const audio = Buffer.alloc(44 + 8000 * 2 * 30)
audio.write("RIFF", 0)
audio.writeUInt32LE(audio.length - 8, 4)
audio.write("WAVEfmt ", 8)
audio.writeUInt32LE(16, 16)
audio.writeUInt16LE(1, 20)
audio.writeUInt16LE(1, 22)
audio.writeUInt32LE(8000, 24)
audio.writeUInt32LE(16000, 28)
audio.writeUInt16LE(2, 32)
audio.writeUInt16LE(16, 34)
audio.write("data", 36)
audio.writeUInt32LE(audio.length - 44, 40)
const bundle = await fs.readFile(path.join(evidence, "host.js"))
const theme = await fs.readFile(path.join(evidence, "theme.js"))
const themeCss = await fs.readFile(path.join(evidence, "theme.css"))
let dropNext = false
let capabilityRequests = 0
let childPort = undefined

const child = http.createServer((request, response) => {
  if (request.url.startsWith("/theme.js")) {
    response.writeHead(200, { "Content-Type": "text/javascript" })
    response.end(theme)

    return
  }

  if (request.url.startsWith("/theme.css")) {
    response.writeHead(200, { "Content-Type": "text/css" })
    response.end(themeCss)

    return
  }

  response.writeHead(200, { "Content-Type": "text/html" })
  response.end(
    '<!doctype html><link rel="stylesheet" href="/theme.css"><div id="root"></div><script src="/theme.js"></script>',
  )
})
await new Promise((resolve) => {
  child.listen(0, "127.0.0.1", resolve)
})
childPort = child.address().port
const parent = http.createServer((request, response) => {
  if (request.url === "/media/continuity.wav") {
    response.writeHead(200, {
      "Content-Type": "audio/wav",
      "Content-Length": audio.length,
    })
    response.end(audio)

    return
  }

  if (request.url.startsWith("/api/packages/runtime/")) {
    capabilityRequests += 1
    if (dropNext) {
      dropNext = false
      response.writeHead(503)
      response.end()
      return
    }

    setTimeout(() => {
      response.writeHead(200, { "Content-Type": "application/json" })
      response.end(
        JSON.stringify({
          url: `http://127.0.0.1:${childPort}/?ticket=${capabilityRequests}`,
        }),
      )
    }, 250)

    return
  }

  if (request.url === "/host.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" })
    response.end(bundle)

    return
  }

  response.writeHead(200, { "Content-Type": "text/html" })
  response.end(
    '<!doctype html><style>html,body{margin:0}#root{width:1200px;height:675px}.h-full{height:100%}.w-full{width:100%}.relative{position:relative}iframe{display:block;border:0}</style><div id="root"></div><script src="/host.js"></script>',
  )
})
await new Promise((resolve) => {
  parent.listen(0, "127.0.0.1", resolve)
})
const browser = await chromium.launch({
  headless: true,
  ...(process.env.TADAZZ_CONTINUITY_CHROME
    ? { executablePath: process.env.TADAZZ_CONTINUITY_CHROME }
    : {}),
  args: ["--no-sandbox"],
})
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } })
await page.clock.install()
const errors = []
page.on("pageerror", (error) => {
  if (!error.message.includes("intentional-fixture-failure")) {
    errors.push(error.message)
  }
})
async function frame() {
  const iframe = page.locator('[data-testid="package-runtime-frame"]')
  await iframe.waitFor({ state: "visible" })
  const handle = await iframe.elementHandle()
  const current = await handle.contentFrame()
  await current
    .locator(".bms-question-title,[data-continuity-question-title]")
    .waitFor({ state: "visible" })

  return current
}
async function capture() {
  const current = await frame()

  return current.evaluate(() => {
    const heading = document.querySelector(
      ".bms-question-title,[data-continuity-question-title]",
    )
    const panel = document.querySelector(
      ".bms-question-paper,[data-continuity-question-panel]",
    )
    const box = heading.getBoundingClientRect()
    window.__originalHeading ??= heading
    window.__originalPanel ??= panel
    window.__originalAnswers ??= [
      ...document.querySelectorAll(".bms-answer-card,[data-continuity-answer]"),
    ]

    if (!window.__originalAnswers.length) {
      window.__originalAnswers = [
        ...document.querySelectorAll(
          ".bms-answer-card,[data-continuity-answer]",
        ),
      ]
    }

    window.__documentIdentity ??= crypto.randomUUID()

    return {
      document: window.__documentIdentity,
      questionAnimations: window.__questionAnimations,
      sameHeading: heading === window.__originalHeading,
      samePanel: panel === window.__originalPanel,
      sameAnswers: [
        ...document.querySelectorAll(
          ".bms-answer-card,[data-continuity-answer]",
        ),
      ].every((node, i) => node === window.__originalAnswers[i]),
      question: heading.textContent,
      geometry: [box.x, box.y, box.width, box.height].map(
        (n) => Math.round(n * 10) / 10,
      ),
      correct: [...document.querySelectorAll('[data-correct="true"]')].length,
    }
  })
}
function check(name, pass, details) {
  result.checks.push({ name, passed: Boolean(pass), ...details })
}

async function checkClockCalibration({ name, offset, ageSeconds }) {
  await page.goto(`http://127.0.0.1:${parent.address().port}`)
  await frame()
  await page.waitForTimeout(600)
  const first = await capture()
  const requestsAtLaunch = capabilityRequests
  await page.evaluate((value) => {
    window.__serverClockOffset = value
    window.__render("question")
  }, offset)

  for (let second = 0; second < ageSeconds; second += 1) {
    await page.clock.runFor(1000)
    await page.evaluate(() => Promise.resolve())
  }

  const sameQuestion = await capture()
  await page.evaluate(() => window.__render("question", "q2", { epoch: 3 }))
  await page.waitForTimeout(750)
  const next = await capture()
  result.clockChecks.push({
    name,
    passed:
      sameQuestion.document === first.document &&
      next.document === first.document &&
      capabilityRequests === requestsAtLaunch &&
      errors.length === 0,
    offset,
    ageSeconds,
    requestsAtLaunch,
    capabilityRequests,
  })
}

try {
  await page.goto(`http://127.0.0.1:${parent.address().port}`)
  await frame()
  await page.waitForTimeout(600)
  const reading = await capture()
  const nativeFrames = await page.evaluate(() => window.__nativeFrames)
  const firstStates = await page.evaluate(() => window.__runtimeStates)
  result.lifecycleChecks.push({
    name: "cold admission reports loading then active",
    passed: firstStates[0] === "loading" && firstStates.at(-1) === "active",
    states: firstStates,
  })
  check(
    "loading does not paint then replace a native question",
    nativeFrames === 0,
    { nativeFrames },
  )
  check("no correctness before reveal", reading.correct === 0, {
    correct: reading.correct,
  })
  await page.evaluate(() => window.__render("voting"))
  await page.waitForTimeout(600)
  const voting = await capture()
  check(
    "question and geometry persist when answers arrive",
    voting.document === reading.document &&
      voting.sameHeading &&
      voting.samePanel &&
      voting.questionAnimations === reading.questionAnimations &&
      JSON.stringify(voting.geometry) === JSON.stringify(reading.geometry),
    { reading, voting },
  )
  await page.evaluate(() => window.__render("wait", "q2", { epoch: 2 }))
  await page.waitForTimeout(80)
  await page.evaluate(() => window.__render("voting"))
  await page.waitForTimeout(600)
  const coherent = await capture()
  check(
    "staggered socket messages do not replace iframe or question",
    coherent.document === voting.document &&
      coherent.sameHeading &&
      coherent.sameAnswers,
    { coherent },
  )
  // Advance both parent and real SDK clocks together, flushing each heartbeat.
  // An instant wall-clock jump would intentionally trip runtime health checks.
  for (let second = 0; second < 241; second += 1) {
    await page.clock.runFor(1000)
    await page.evaluate(() => Promise.resolve())
  }
  await page.evaluate(() => window.__render("voteLocked"))
  await page.waitForTimeout(500)
  const locked = await capture()
  const beforeRevealRequests = capabilityRequests
  await page.evaluate(() => window.__render("results"))
  await page.waitForTimeout(600)
  const revealed = await capture()
  check(
    "expired launch ticket is not renewed inside question or reveal",
    capabilityRequests === 1 &&
      locked.document === coherent.document &&
      revealed.document === locked.document,
    { capabilityRequests, beforeRevealRequests },
  )
  check(
    "answers and question persist on correct reveal",
    revealed.document === coherent.document &&
      revealed.sameHeading &&
      revealed.samePanel &&
      revealed.sameAnswers &&
      revealed.questionAnimations === reading.questionAnimations &&
      JSON.stringify(revealed.geometry) === JSON.stringify(reading.geometry) &&
      revealed.correct === 1,
    { revealed },
  )
  await page.evaluate(() => window.__render("results", "q1", { paused: true }))
  await page.waitForTimeout(80)
  await page.evaluate(() => window.__render("results"))
  const resumed = await capture()
  check(
    "pause resume preserves question tree",
    resumed.document === revealed.document &&
      resumed.sameHeading &&
      resumed.sameAnswers,
    {},
  )
  await page.evaluate(() => window.__render("question", "q2", { epoch: 3 }))
  await page.waitForTimeout(750)
  const next = await capture()
  check(
    // A new document per question left the display empty while it loaded.
    "a new question keeps the mounted document and needs no new ticket",
    capabilityRequests === 1 && next.document === resumed.document,
    { capabilityRequests },
  )
  await (
    await frame()
  ).evaluate(() => {
    const broken = document.createElement("script")
    broken.textContent = 'throw new Error("intentional-fixture-failure")'
    document.head.append(broken)
  })
  await page.locator("[data-native-fixture]").waitFor({ state: "visible" })
  await page.evaluate(() => window.__render("voting", "q2", { epoch: 3 }))
  await page.waitForTimeout(100)
  check(
    "real SDK failure activates native fallback and stays latched",
    (await page.locator('[data-testid="package-runtime-frame"]').count()) ===
      0 && (await page.evaluate(() => window.__fallbacks > 0)),
    {},
  )
  const failedStates = await page.evaluate(() => window.__runtimeStates)
  result.lifecycleChecks.push({
    name: "real SDK failure reports fallback for parent controls",
    passed: failedStates.at(-1) === "fallback",
    states: failedStates,
  })
  check("no unexpected browser errors", errors.length === 0, { errors })
  await page.screenshot({ path: path.join(evidence, "fallback.png") })
  const beforeDrop = capabilityRequests
  dropNext = true
  await page.evaluate(() =>
    window.__render("question", "a1", { atelier: true }),
  )
  const atelierFrame = await frame()
  check(
    "Atelier retries a temporary gateway failure exactly once",
    capabilityRequests === beforeDrop + 2,
    { capabilityRequests, beforeDrop },
  )
  await atelierFrame.evaluate(() => {
    const broken = document.createElement("script")
    broken.textContent = 'throw new Error("intentional-fixture-failure")'
    document.head.append(broken)
  })
  await page.locator("[data-native-fixture]").waitFor({ state: "visible" })
  await page.evaluate(() => window.__render("voting", "a1", { atelier: true }))
  check(
    "Atelier retains a safe fallback within the failed question",
    await page.locator("[data-native-fixture]").isVisible(),
    {},
  )
  await page.evaluate(() =>
    window.__render("question", "a2", { atelier: true }),
  )
  await frame()
  check(
    "Atelier recovers its painted renderer on the next question",
    !(await page.locator("[data-native-fixture]").count()),
    {},
  )
  // The same rule for the Atelier display: its document already lived through
  // the questions, and an old ticket no longer reloads it.
  const showDocument = () =>
    page.evaluate(() => {
      const element = document.querySelector(
        '[data-testid="package-runtime-frame"]',
      )
      window.__atelierDocument ??= element

      return {
        same: Boolean(element) && element === window.__atelierDocument,
        url: element?.src,
        visible: element?.style.visibility === "visible",
      }
    })
  const firstDocument = await showDocument()
  const requestsBeforeAging = capabilityRequests
  for (let second = 0; second < 301; second += 1) {
    await page.clock.runFor(1000)
    await page.evaluate(() => Promise.resolve())
  }
  const stages = []
  for (const [phase, id] of [
    ["voting", "a2"],
    ["results", "a2"],
    ["wait", "a3"],
    ["question", "a3"],
    ["voting", "a3"],
  ]) {
    await page.evaluate(
      ([next, question]) => window.__render(next, question, { atelier: true }),
      [phase, id],
    )
    stages.push({ phase, id, ...(await showDocument()) })
  }
  check(
    "Atelier keeps one visible document through questions and an old ticket",
    capabilityRequests === requestsBeforeAging &&
      stages.every(
        (stage) =>
          stage.same && stage.visible && stage.url === firstDocument.url,
      ),
    { stages, capabilityRequests },
  )
  await checkClockCalibration({
    name: "forward calibration never renews the launch capability",
    offset: 600_000,
    ageSeconds: 0,
  })
  await checkClockCalibration({
    name: "an expired launch capability never disturbs the mounted document",
    offset: -600_000,
    ageSeconds: 301,
  })

  if (!themeSource) {
    await page.goto(`http://127.0.0.1:${parent.address().port}`)
    await frame()
    await page.evaluate(() =>
      window.__render("question", "native-media", {
        native: true,
        media: true,
      }),
    )
    await page
      .locator("[data-native-fixture] audio")
      .waitFor({ state: "visible" })
    await page.evaluate(() => {
      window.__oldNative = document.querySelector("[data-native-fixture] audio")
    })
    await page.evaluate(() =>
      window.__render("question", "external-media", { media: true }),
    )
    await frame()
    await page
      .locator('[data-testid="package-runtime-media"] audio')
      .waitFor({ state: "visible" })
    const enter = await page.evaluate(() => ({
      oldConnected: window.__oldNative.isConnected,
      native: document.querySelectorAll("[data-native-fixture]").length,
      audio: document.querySelectorAll("audio").length,
      states: window.__runtimeStates,
      frame: document
        .querySelector('[data-testid="package-runtime-frame"]')
        ?.getAttribute("data-runtime-metadata"),
    }))
    result.lifecycleChecks.push({
      name: "native to external mounts exactly one trusted media layer",
      passed:
        !enter.oldConnected &&
        enter.native === 0 &&
        enter.audio === 1 &&
        enter.states.at(-1) === "active" &&
        enter.frame === "3",
      ...enter,
    })
    await page.evaluate(() => {
      window.__oldLayer = document.querySelector(
        '[data-testid="package-runtime-media"] audio',
      )
      window.__render("question", "external-media", {
        media: true,
        hideMedia: true,
      })
    })
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="package-runtime-media"]'),
    )
    const cleared = await page.evaluate(() => ({
      oldConnected: window.__oldLayer.isConnected,
      audio: document.querySelectorAll("audio").length,
      state: window.__runtimeStates.at(-1),
    }))
    result.lifecycleChecks.push({
      name: "SDK media unmount clears native layer without fallback",
      passed:
        !cleared.oldConnected &&
        cleared.audio === 0 &&
        cleared.state === "active",
      ...cleared,
    })
    await page.evaluate(() =>
      window.__render("question", "external-media", { media: true }),
    )
    await page
      .locator('[data-testid="package-runtime-media"] audio')
      .waitFor({ state: "visible" })
    await page.evaluate(() => {
      window.__oldLayer = document.querySelector(
        '[data-testid="package-runtime-media"] audio',
      )
    })
    await (
      await frame()
    ).evaluate(() =>
      window.dispatchEvent(
        new ErrorEvent("error", { message: "intentional-fixture-failure" }),
      ),
    )
    await page
      .locator("[data-native-fixture] audio")
      .waitFor({ state: "visible" })
    const fallback = await page.evaluate(() => ({
      oldConnected: window.__oldLayer.isConnected,
      layer: document.querySelectorAll('[data-testid="package-runtime-media"]')
        .length,
      frame: document.querySelectorAll('[data-testid="package-runtime-frame"]')
        .length,
      audio: document.querySelectorAll("audio").length,
      state: window.__runtimeStates.at(-1),
    }))
    result.lifecycleChecks.push({
      name: "SDK failure removes trusted media before native replacement",
      passed:
        !fallback.oldConnected &&
        fallback.layer === 0 &&
        fallback.frame === 0 &&
        fallback.audio === 1 &&
        fallback.state === "fallback",
      ...fallback,
    })
    await page.evaluate(() => {
      window.__oldNative = document.querySelector("[data-native-fixture] audio")
      window.__render("voting", "external-media", { media: true })
    })
    const latched = await page.evaluate(() => ({
      sameNative:
        window.__oldNative ===
        document.querySelector("[data-native-fixture] audio"),
      frame: document.querySelectorAll('[data-testid="package-runtime-frame"]')
        .length,
      audio: document.querySelectorAll("audio").length,
    }))
    result.lifecycleChecks.push({
      name: "native media fallback stays mounted within the failed question",
      passed: latched.sameNative && latched.frame === 0 && latched.audio === 1,
      ...latched,
    })
    await page.evaluate(() =>
      window.__render("question", "recovered-media", { media: true }),
    )
    await frame()
    await page
      .locator('[data-testid="package-runtime-media"] audio')
      .waitFor({ state: "visible" })
    const recovered = await page.evaluate(() => ({
      oldConnected: window.__oldNative.isConnected,
      audio: document.querySelectorAll("audio").length,
      state: window.__runtimeStates.at(-1),
    }))
    result.lifecycleChecks.push({
      name: "new question retries external media without retaining fallback",
      passed:
        !recovered.oldConnected &&
        recovered.audio === 1 &&
        recovered.state === "active",
      ...recovered,
    })
    await page.evaluate(() => {
      window.__oldLayer = document.querySelector(
        '[data-testid="package-runtime-media"] audio',
      )
      window.__render("question", "return-native", {
        native: true,
        media: true,
      })
    })
    await page
      .locator("[data-native-fixture] audio")
      .waitFor({ state: "visible" })
    const returned = await page.evaluate(() => ({
      oldConnected: window.__oldLayer.isConnected,
      layer: document.querySelectorAll('[data-testid="package-runtime-media"]')
        .length,
      frame: document.querySelectorAll('[data-testid="package-runtime-frame"]')
        .length,
      audio: document.querySelectorAll("audio").length,
      state: window.__runtimeStates.at(-1),
    }))
    result.lifecycleChecks.push({
      name: "switching back to native releases the external document and media",
      passed:
        !returned.oldConnected &&
        returned.layer === 0 &&
        returned.frame === 0 &&
        returned.audio === 1 &&
        returned.state === "fallback",
      ...returned,
    })
    await page.evaluate(() => {
      window.__unmount()
      window.__statesAtDispose = window.__runtimeStates.length
    })
    await page.clock.runFor(6000)
    const disposed = await page.evaluate(() => ({
      audio: document.querySelectorAll("audio").length,
      statesBefore: window.__statesAtDispose,
      statesAfter: window.__runtimeStates.length,
    }))
    result.lifecycleChecks.push({
      name: "unmount releases media and runtime callbacks",
      passed:
        disposed.audio === 0 && disposed.statesBefore === disposed.statesAfter,
      ...disposed,
    })
  }

  result.passed =
    result.lifecycleChecks.length === (themeSource ? 2 : 9) &&
    result.lifecycleChecks.every((item) => item.passed) &&
    result.checks.length === 14 &&
    result.checks.every((item) => item.passed) &&
    result.clockChecks.length === result.expectedClockChecks &&
    result.clockChecks.every((item) => item.passed)
} catch (error) {
  result.error = String(error)
  result.errors = errors
  result.dom = await page.locator("#root").innerHTML()
  result.passed = false
} finally {
  await browser.close()
  await new Promise((resolve) => {
    parent.close(resolve)
  })
  await new Promise((resolve) => {
    child.close(resolve)
  })
}

await fs.writeFile(
  path.join(evidence, "receipt.json"),
  JSON.stringify(result, null, 2),
)
console.log(JSON.stringify(result))

if (!result.passed) {
  process.exitCode = 1
}
