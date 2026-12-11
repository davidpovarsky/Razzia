import fs from "node:fs/promises"
import path from "node:path"
import http from "node:http"
import crypto from "node:crypto"
import {createRequire} from "node:module"
import {pathToFileURL, fileURLToPath} from "node:url"
import {execFileSync} from "node:child_process"

const [mode, source, expectedSha, out, buildDirectory, locatorOverride] = process.argv.slice(2)
if (!["build", "capture"].includes(mode) || !source || !expectedSha || !out) throw new Error("Explicit mode/source/SHA/output required")
const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(source, "extensions/package.json"))
const sharedNodes = path.join(source, "node_modules/.pnpm/node_modules")
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex")
const sourceSha = () => execFileSync("git", ["rev-parse", "HEAD"], {cwd: source, encoding: "utf8"}).trim()
if (sourceSha() !== expectedSha) throw new Error("Source SHA changed")
await fs.mkdir(out, {recursive: true})
const locatorPath = locatorOverride || "/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/original-packages/native-runtime-handoff.json"
const locator = JSON.parse(await fs.readFile(locatorPath, "utf8"))
if (locator.sourceRoot !== source || locator.sourceCommit !== expectedSha) throw new Error("Source locator mismatch")
const hostRel = "extensions/src/presentation/package-runtime/ThemeSandboxHost.tsx"
const factoryRel = "extensions/src/server/packages/runtime-access.ts"

if (mode === "build") {
  const {build} = require("esbuild")
  const dependencies = {
    name: "exact-original-source-and-compatible-dependencies",
    setup(builder) {
      builder.onResolve({filter: /^@qa\/source\//}, args => ({path: path.join(source, args.path.slice("@qa/source/".length))}))
      builder.onResolve({filter: /^(?:react(?:-dom)?(?:\/.*)?|zod)$/}, args => ({path: require.resolve(args.path)}))
      builder.onResolve({filter: /^@razzia\/extensions(?:\/.*)?$/}, args => ({path: path.join(source, "extensions/src", args.path.replace(/^@razzia\/extensions\/?/, ""))}))
      builder.onResolve({filter: /^@razzia\/web\//}, args => ({path: path.join(source, "packages/web/src", args.path.slice("@razzia/web/".length))}))
    },
  }
  const common = {bundle: true, minify: true, treeShaking: true, metafile: true, logLevel: "silent", plugins: [dependencies], nodePaths: [sharedNodes], absWorkingDir: source}
  const host = await build({...common, entryPoints: [path.join(here, "fixture.tsx")], outfile: path.join(out, "host.js"), platform: "browser", format: "iife", jsx: "automatic", define: {"process.env.NODE_ENV": JSON.stringify("production")}})
  const server = await build({...common, stdin: {contents: 'export {sandboxDocument} from ' + JSON.stringify(path.join(source, factoryRel)), resolveDir: source, loader: "ts"}, outfile: path.join(out, "sandbox-factory.mjs"), platform: "node", format: "esm"})
  const inputs = []
  for (const input of new Set([...Object.keys(host.metafile.inputs), ...Object.keys(server.metafile.inputs)])) {
    if (input === "<stdin>") continue
    const absolute = path.resolve(source, input)
    const bytes = await fs.readFile(absolute)
    inputs.push({path: absolute, sha256: hash(bytes), bytes: bytes.length})
  }
  const outputs = []
  for (const name of ["host.js", "sandbox-factory.mjs"]) {
    const bytes = await fs.readFile(path.join(out, name))
    outputs.push({name, sha256: hash(bytes), bytes: bytes.length})
  }
  const manifest = {source, sourceCommit: expectedSha, compiler: "esbuild host/factory bridge only; no original theme package compilation", nativeHost: hostRel, nativeFactory: factoryRel, inputs, outputs, fixtureSha256: hash(await fs.readFile(path.join(here, "fixture.tsx"))), sourceUnchanged: sourceSha() === expectedSha}
  await fs.writeFile(path.join(out, "BUILD_MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n")
  console.log(JSON.stringify({mode, inputs: inputs.length, outputs, sourceUnchanged: manifest.sourceUnchanged}))
  process.exit(0)
}

if (!buildDirectory) throw new Error("Retained host bridge build required")
const buildManifest = JSON.parse(await fs.readFile(path.join(buildDirectory, "BUILD_MANIFEST.json"), "utf8"))
if (buildManifest.sourceCommit !== expectedSha) throw new Error("Host bridge SHA mismatch")
for (const input of buildManifest.inputs) {
  if (hash(await fs.readFile(input.path)) !== input.sha256) throw new Error("Host bridge input changed: " + input.path)
}
for (const output of buildManifest.outputs) {
  if (hash(await fs.readFile(path.join(buildDirectory, output.name))) !== output.sha256) throw new Error("Host bridge output changed")
}
const {sandboxDocument} = await import(pathToFileURL(path.join(buildDirectory, "sandbox-factory.mjs")))
const bundles = new Map()
const packageReceipts = []
for (const p of locator.packages) {
  const bytes = await fs.readFile(p.retainedNativeBundle)
  if (hash(bytes) !== p.nativeBundleSha256) throw new Error("Original retained bundle changed")
  const bundle = JSON.parse(bytes.toString())[p.id]
  if (!bundle?.js || !bundle?.css) throw new Error("Missing native original bundle")
  bundles.set(p.id, bundle)
  packageReceipts.push({id: p.id, version: p.version, bundle: p.retainedNativeBundle, sha256: hash(bytes), jsSha256: hash(bundle.js), cssSha256: hash(bundle.css), assetCount: Object.keys(bundle.assets || {}).length})
}
const parentOrigin = "http://127.0.0.1:45430"
const requests = []
const blocked = []
const errors = []
const findings = []
const cases = []
const motions = []
const cspReceipts = []
const parentCss = "html,body,#root,#stage{margin:0;width:100%;height:100%;min-height:100%;}html,body{overflow:hidden;background:#111827;}#stage{position:relative;}iframe{display:block;border:0}.h-full{height:100%}.w-full{width:100%}"
const hostJs = await fs.readFile(path.join(buildDirectory, "host.js"))
const server = http.createServer((req, res) => {
  requests.push({origin: "parent", method: req.method, path: req.url})
  if (req.method !== "GET") {res.writeHead(405);res.end();return}
  if (req.url === "/host.js") {res.writeHead(200, {"Content-Type": "application/javascript"});res.end(hostJs);return}
  if (req.url === "/favicon.ico") {res.writeHead(204);res.end();return}
  if (req.url?.startsWith("/?")) {
    res.writeHead(200, {"Content-Type": "text/html"})
    res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + parentCss + '</style><title>QA original packages — synthetic content</title></head><body><div id="root"></div><script src="/host.js"></script></body></html>')
    return
  }
  res.writeHead(404);res.end()
})
const child = http.createServer((req, res) => {
  requests.push({origin: "native-runtime", method: req.method, path: req.url})
  if (req.method !== "GET") {res.writeHead(405);res.end();return}
  const id = req.url?.slice(1)
  const bundle = bundles.get(id)
  if (!bundle) {res.writeHead(404);res.end();return}
  const document = sandboxDocument(bundle.js, bundle.css, parentOrigin)
  cspReceipts.push({theme: id, policy: document.csp, htmlSha256: hash(document.html), exactRetainedJs: document.html.includes(bundle.js), exactRetainedCss: document.html.includes(bundle.css)})
  res.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": document.csp, "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"})
  res.end(document.html)
})
await new Promise(resolve => server.listen(45430, "127.0.0.1", resolve))
await new Promise(resolve => child.listen(0, "127.0.0.1", resolve))
const childOrigin = "http://127.0.0.1:" + child.address().port
await fs.writeFile(path.join(out, "RUNTIME_ENDPOINTS.json"), JSON.stringify({parentOrigin, childOrigin}, null, 2) + "\n")
const {chromium} = require("@playwright/test")
let browser
const observed = (frame) => frame.evaluate(() => {
  const stage = document.querySelector("[data-tadazz-stage]")
  const scene = document.querySelector("[data-number-quest-scene],[data-staff-party-scene],[data-time-travellers-scene]")
  const visible = element => {
    const r = element.getBoundingClientRect()
    const css = getComputedStyle(element)
    return r.width > 0 && r.height > 0 && css.visibility !== "hidden" && css.display !== "none" && css.opacity !== "0"
  }
  const result = {
    stage: stage ? {dir: stage.getAttribute("dir"), lang: stage.getAttribute("lang"), phase: stage.getAttribute("data-runtime-phase"), paused: stage.getAttribute("data-scene-paused"), reducedMotion: stage.getAttribute("data-reduced-motion")} : null,
    scene: scene ? Object.fromEntries([...scene.attributes].filter(a=>a.name.endsWith("-scene")).map(a=>[a.name,a.value])) : null,
    viewport: {width: innerWidth, height: innerHeight},
    document: {width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, scrollY},
    text: document.body.innerText.slice(0,7000),
    images: [...document.images].map(i=>({alt:i.alt, complete:i.complete, naturalWidth:i.naturalWidth, naturalHeight:i.naturalHeight})),
    textBounds: [...document.querySelectorAll("h1,h2,p,button,li,[data-studio-element='leaderboard']")].filter(visible).slice(0,100).map(e=>{
      const r=e.getBoundingClientRect(),css=getComputedStyle(e)
      return {tag:e.tagName,classes:e.className,text:e.textContent?.slice(0,180),x:r.x,y:r.y,width:r.width,height:r.height,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,font:css.font,fontSize:css.fontSize,color:css.color,background:css.backgroundColor,textShadow:css.textShadow}
    }),
    animations: document.getAnimations().slice(0,60).map(a=>({name:a.animationName||a.id||a.constructor.name,playState:a.playState,currentTime:a.currentTime,playbackRate:a.playbackRate,target:a.effect?.target?.className?.baseVal??a.effect?.target?.className??null})),
  }
  return result
})


const leaderboardObservation = (frame) => frame.evaluate(() => {
  const list = document.querySelector("ol[data-studio-element='leaderboard']")
  const last = list?.lastElementChild
  const score = last?.querySelector(".nq-score,.tt-score")
  const title = document.querySelector(".nq-leader-wrap > .nq-section-title,.tt-leader-wrap > .tt-section-title")
  const visibleText = (element) => {
    if (!element) return {fullyVisible:false,rects:[],clip:null}
    const clip = {left:0,top:0,right:innerWidth,bottom:innerHeight}
    for (let ancestor=element.parentElement;ancestor;ancestor=ancestor.parentElement) {
      const css=getComputedStyle(ancestor),r=ancestor.getBoundingClientRect()
      if (/^(auto|scroll|hidden|clip)$/.test(css.overflowX)) {clip.left=Math.max(clip.left,r.left);clip.right=Math.min(clip.right,r.right)}
      if (/^(auto|scroll|hidden|clip)$/.test(css.overflowY)) {clip.top=Math.max(clip.top,r.top);clip.bottom=Math.min(clip.bottom,r.bottom)}
    }
    const range=document.createRange();range.selectNodeContents(element)
    const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0).map(r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom}))
    const css=getComputedStyle(element)
    return {rects,clip,fullyVisible:rects.length>0&&css.visibility!=="hidden"&&css.display!=="none"&&css.opacity!=="0"&&rects.every(r=>r.left>=clip.left-1&&r.right<=clip.right+1&&r.top>=clip.top-1&&r.bottom<=clip.bottom+1)}
  }
  return {count:list?.children.length??0,tabIndex:list?.tabIndex,focused:document.activeElement===list,
    scrollTop:list?.scrollTop??0,scrollHeight:list?.scrollHeight??0,clientHeight:list?.clientHeight??0,
    overflow:list?getComputedStyle(list).overflowY:null,lastText:last?.textContent??"",
    scoreText:score?.textContent??"",score:visibleText(score),titleText:title?.textContent??"",
    title:visibleText(title),documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth}
})

try {
  browser = await chromium.launch({headless: true, args: ["--disable-dev-shm-usage", "--no-sandbox"]})
  for (const p of locator.packages) {
    const context = await browser.newContext({viewport: {width:1365,height:768}, deviceScaleFactor:1, reducedMotion:"reduce"})
    await context.route("**/*", route => {
      const request = route.request()
      const url = new URL(request.url())
      if (request.method() === "GET" && [parentOrigin,childOrigin].includes(url.origin)) return route.continue()
      if (["data:","blob:"].includes(url.protocol)) return route.continue()
      blocked.push({url: request.url(), method: request.method()})
      return route.abort("blockedbyclient")
    })
    const page = await context.newPage()
    page.on("pageerror", error => errors.push({theme:p.id,type:"pageerror",text:error.message}))
    page.on("console", msg => {if(msg.type()==="error") errors.push({theme:p.id,type:"console",text:msg.text()})})
    await page.goto(parentOrigin + "/?theme=" + p.id + "&runtime=" + encodeURIComponent(childOrigin + "/" + p.id))
    await page.waitForFunction(()=>document.body.dataset.ready==="yes" || document.body.dataset.failed==="yes",{},{timeout:15000})
    if (await page.locator("[data-fixture-fallback]").count()) throw new Error("Native runtime fallback: " + p.id)
    const frame = page.frames().find(f=>f.url().startsWith(childOrigin))
    if (!frame) throw new Error("Actual native child frame missing")
    await frame.evaluate(()=>document.fonts.ready)
    const selectors = {"number-quest-original":"data-number-quest-scene","staff-party-original":"data-staff-party-scene","time-travellers-original":"data-time-travellers-scene"}
    const nativeSceneAttribute = selectors[p.id]
    const scenarios = [
      ...["opening","lobby","round","question","results","leaderboard","winner","closing"].map(scene=>({scene,locale:"en",size:"desktop",width:1365,height:768})),
      {scene:"lobby",locale:"he",size:"ipad",width:1024,height:768,stress:true},
      {scene:"results",locale:"he",size:"ipad",width:1024,height:768,stress:true},
      {scene:"opening",locale:"he",size:"phone",width:390,height:844,edited:true},
      {scene:"results",locale:"he",size:"phone",width:390,height:844,stress:true},
      {scene:"leaderboard",locale:"he",size:"phone",width:390,height:844,stress:true},
      {scene:"winner",locale:"he",size:"phone",width:390,height:844,stress:true},
    ]
    for (const scenario of scenarios) {
      await page.setViewportSize({width:scenario.width,height:scenario.height})
      await page.evaluate(c=>window.originalPackagesQA.render(c),scenario)
      await frame.waitForFunction(({attribute,scene,locale}) => {
        const native=document.querySelector("["+attribute+"]")
        return native?.getAttribute(attribute)===scene && document.querySelector("[data-tadazz-stage]")?.getAttribute("lang")===locale
      },{attribute:nativeSceneAttribute,scene:scenario.scene,locale:scenario.locale},{timeout:4000})
      await frame.evaluate(()=>{window.scrollTo(0,0);return document.fonts.ready})
      await page.waitForTimeout(80)
      const data = await observed(frame)
      const prefix = p.id.replace("-original","") + "-" + scenario.locale + "-" + scenario.size + "-" + scenario.scene
      const png = prefix + ".png"
      await page.screenshot({path:path.join(out,png)})
      const screenshots = [png]
      if (scenario.size==="phone" && data.document.height > scenario.height+16) {
        await frame.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight))
        await page.waitForTimeout(30)
        const bottom = prefix+"-bottom.png"
        await page.screenshot({path:path.join(out,bottom)})
        screenshots.push(bottom)
        await frame.evaluate(()=>window.scrollTo(0,0))
      }
      if (data.document.width > scenario.width+2) findings.push({theme:p.id,case:prefix,type:"horizontal-document-overflow",width:data.document.width,viewport:scenario.width})
      const badImages = data.images.filter(i=>!i.complete || i.naturalWidth===0)
      if (badImages.length) findings.push({theme:p.id,case:prefix,type:"image-not-loaded",images:badImages})
      const stats = await page.evaluate(()=>({snapshot:window.originalPackagesQA.snapshot(),events:window.originalPackagesQA.events(),metadata:document.querySelector("iframe")?.getAttribute("data-runtime-metadata"),sandbox:document.querySelector("iframe")?.getAttribute("sandbox")}))
      cases.push({theme:p.id,...scenario,screenshots,observation:data,host:stats})
      console.log(JSON.stringify({case:prefix,screenshots,scene:data.scene,document:data.document}))

      if (scenario.scene==="leaderboard" && scenario.locale==="he" && scenario.size==="phone") {
        const list = frame.locator("ol[data-studio-element='leaderboard']")
        const expectedLast = stats.snapshot.leaders.at(-1)
        const proof = {case:prefix,normal:await leaderboardObservation(frame),expectedLast,longHeading:null,checks:{}}
        proof.checks.normalFinalScoreVisible = proof.normal.score.fullyVisible
        proof.checks.exactFiveRows = proof.normal.count===stats.snapshot.leaders.length && proof.normal.count===5
        proof.checks.expectedLastNameAndScore = proof.normal.lastText.includes(expectedLast.label) && proof.normal.scoreText.replace(/\D/g,"")===String(expectedLast.score)
        await page.evaluate(c=>window.originalPackagesQA.render({...c,leaderboardLongHeading:true}),scenario)
        await frame.waitForFunction(()=>document.querySelector(".nq-leader-wrap > .nq-section-title,.tt-leader-wrap > .tt-section-title")?.textContent?.startsWith("בדיקה — טבלת המובילים הסופית"),{},{timeout:4000})
        await frame.evaluate(()=>document.fonts.ready)
        await page.waitForTimeout(80)
        proof.longHeading = {initial:await leaderboardObservation(frame)}
        const headingPng = prefix+"-long-heading.png"
        await page.screenshot({path:path.join(out,headingPng)});screenshots.push(headingPng)
        proof.checks.longHeadingVisible = proof.longHeading.initial.title.fullyVisible
        proof.checks.longHeadingNoHorizontalOverflow = proof.longHeading.initial.documentWidth<=scenario.width+2
        proof.checks.focusableNativeList = proof.longHeading.initial.tabIndex===0
        await list.focus({timeout:4000})
        const focused = await leaderboardObservation(frame)
        proof.checks.focusRetained = focused.focused
        await page.keyboard.press("End");await page.waitForTimeout(120)
        proof.longHeading.keyboardEnd = await leaderboardObservation(frame)
        proof.checks.keyboardFinalScoreVisible = proof.longHeading.keyboardEnd.score.fullyVisible && proof.longHeading.keyboardEnd.focused
        await page.keyboard.press("Home");await page.waitForTimeout(120)
        proof.longHeading.keyboardHome = await leaderboardObservation(frame)
        const box=await list.boundingBox()
        if (!box) throw new Error("Native focused leaderboard has no box")
        await page.mouse.move(Math.max(1,Math.min(scenario.width-2,box.x+box.width/2)),Math.max(1,Math.min(scenario.height-30,box.y+box.height/2)))
        await page.mouse.wheel(0,2000);await page.waitForTimeout(120)
        proof.longHeading.wheelEnd = await leaderboardObservation(frame)
        proof.checks.wheelFinalScoreVisible = proof.longHeading.wheelEnd.score.fullyVisible
        const needsScroll=proof.longHeading.keyboardHome.scrollHeight>proof.longHeading.keyboardHome.clientHeight+1
        proof.checks.nativeOverflowRemainsScrollable = !needsScroll || (["auto","scroll"].includes(proof.longHeading.keyboardHome.overflow) && proof.longHeading.wheelEnd.scrollTop>proof.longHeading.keyboardHome.scrollTop)
        proof.checks.expectedLongHeadingLastScore = proof.longHeading.wheelEnd.count===5 && proof.longHeading.wheelEnd.lastText.includes(expectedLast.label) && proof.longHeading.wheelEnd.scoreText.replace(/\D/g,"")===String(expectedLast.score)
        const scrolledPng=prefix+"-long-heading-inner-list-scrolled.png"
        await page.screenshot({path:path.join(out,scrolledPng)});screenshots.push(scrolledPng)
        proof.passed=Object.values(proof.checks).every(Boolean)
        cases.at(-1).leaderboardControls=proof
        if (!proof.passed) findings.push({theme:p.id,case:prefix,type:"leaderboard-visible-fifth-score-or-focus-scroll",checks:proof.checks})
        await page.evaluate(c=>window.originalPackagesQA.render(c),scenario)
        await frame.waitForFunction(({attribute,locale})=>document.querySelector("["+attribute+"]")?.getAttribute(attribute)==="leaderboard"&&document.querySelector("[data-tadazz-stage]")?.getAttribute("lang")===locale,{attribute:nativeSceneAttribute,locale:scenario.locale},{timeout:4000})
      }
    }
    await page.setViewportSize({width:1365,height:768})
    await page.emulateMedia({reducedMotion:"no-preference"})
    await page.evaluate(()=>window.originalPackagesQA.render({scene:"winner",identity:"qa-motion-winner",locale:"en",motion:true,paused:false,elapsed:0}))
    await page.waitForTimeout(100)
    const movingStart = await observed(frame)
    await page.waitForTimeout(180)
    const movingEnd = await observed(frame)
    await page.screenshot({path:path.join(out,p.id.replace("-original","")+"-en-desktop-winner-motion.png")})
    await page.evaluate(()=>window.originalPackagesQA.render({scene:"winner",identity:"qa-motion-winner",locale:"en",motion:true,paused:true,elapsed:300}))
    await page.waitForTimeout(80)
    const pausedStart = await observed(frame)
    await page.waitForTimeout(150)
    const pausedEnd = await observed(frame)
    await page.screenshot({path:path.join(out,p.id.replace("-original","")+"-en-desktop-winner-paused.png")})
    await page.emulateMedia({reducedMotion:"reduce"})
    await page.evaluate(()=>window.originalPackagesQA.render({scene:"winner",identity:"qa-motion-winner",locale:"en",motion:false,paused:false,elapsed:3000}))
    await page.waitForTimeout(80)
    const reduced = await observed(frame)
    motions.push({theme:p.id,scene:"winner",movingStart,movingEnd,pausedStart,pausedEnd,reduced})
    await context.close()
  }
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
  await new Promise(resolve=>child.close(resolve))
  const report = {sourceCommit:expectedSha,sourceUnchanged:sourceSha()===expectedSha,syntheticData:true,customerData:false,newPackageCompilation:false,nativeHost:hostRel,nativeFactory:factoryRel,parentOrigin,childOrigin,buildDirectory,packageReceipts,cases,motions,requests,blocked,errors,findings,cspReceipts,limits:"Local source runtime acceptance only; no private install/select/save/reopen or production acceptance"}
  await fs.writeFile(path.join(out,"REPORT.json"),JSON.stringify(report,null,2)+"\n")
  console.log(JSON.stringify({cases:cases.length,screenshots:cases.reduce((n,c)=>n+c.screenshots.length,0),findings:findings.length,errors:errors.length,blocked:blocked.length}))
}
if (errors.length || blocked.length) process.exitCode=1
