import fs from "node:fs/promises"
import path from "node:path"
import http from "node:http"
import crypto from "node:crypto"
import {createRequire} from "node:module"
import {pathToFileURL, fileURLToPath} from "node:url"
import {execFileSync} from "node:child_process"

const [mode, source, expectedSha, out, buildDirectory] = process.argv.slice(2)
if (!["build", "capture"].includes(mode) || !source || !expectedSha || !out) throw new Error("Explicit mode/source/SHA/output required")
const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire("/mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f/extensions/package.json")
const sharedNodes = "/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/node_modules"
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex")
const sourceSha = () => execFileSync("git", ["rev-parse", "HEAD"], {cwd: source, encoding: "utf8"}).trim()
if (sourceSha() !== expectedSha) throw new Error("Source SHA changed")
await fs.mkdir(out, {recursive: true})
const locatorPath = "/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/original-packages/native-runtime-handoff.json"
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
      ...(p.id === "staff-party-original" ? [] : [
        {scene:"question",locale:"en",size:"desktop",width:1365,height:768},
        {scene:"leaderboard",locale:"en",size:"desktop",width:1365,height:768},
        {scene:"results",locale:"he",size:"ipad",width:1024,height:768,stress:true},
      ]),
      {scene:"lobby",locale:"he",size:"ipad",width:1024,height:768,stress:true},
      {scene:"leaderboard",locale:"he",size:"phone",width:390,height:844,stress:true},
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
      const scrollProof = {fullContent: null, document: null, internal: null}
      if (scenario.size==="desktop") {
        try {
          const session = await context.newCDPSession(frame)
          const metrics = await session.send("Page.getLayoutMetrics")
          const content = metrics.cssContentSize ?? metrics.contentSize
          const capture = await session.send("Page.captureScreenshot", {format:"png",captureBeyondViewport:true,fromSurface:true,clip:{x:0,y:0,width:Math.ceil(content.width),height:Math.ceil(content.height),scale:1}})
          const fullName = prefix+"-native-full-content.png"
          await fs.writeFile(path.join(out,fullName),Buffer.from(capture.data,"base64"))
          screenshots.push(fullName)
          scrollProof.fullContent = {method:"native child CDP Page.captureScreenshot; viewport unchanged",content,file:fullName}
          await session.detach()
        } catch (error) {
          scrollProof.fullContent = {unavailable:String(error),fallback:"native pointer-scroll viewport captures"}
        }
      }
      const internalSelector = scenario.scene==="leaderboard" ? "ol[data-studio-element='leaderboard']" : scenario.scene==="lobby" ? "ul[class$='-players']" : null
      if (internalSelector) {
        const list = frame.locator(internalSelector)
        const before = await list.evaluate(e=>({scrollTop:e.scrollTop,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,overflow:getComputedStyle(e).overflowY}))
        const box = await list.boundingBox()
        if (box && before.scrollHeight > before.clientHeight) {
          await page.mouse.move(box.x+box.width/2,Math.min(scenario.height-30,box.y+box.height/2))
          await page.mouse.wheel(0,2000)
          await page.waitForTimeout(120)
          const after = await list.evaluate(e=>{
            const r=e.getBoundingClientRect(),last=e.lastElementChild,lastRect=last?.getBoundingClientRect()
            return {scrollTop:e.scrollTop,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,list:{top:r.top,bottom:r.bottom},last:last?{text:last.textContent,top:lastRect.top,bottom:lastRect.bottom}:null}
          })
          const file = prefix+"-inner-list-scrolled.png"
          await page.screenshot({path:path.join(out,file)})
          screenshots.push(file)
          scrollProof.internal = {input:"actual Playwright mouse wheel over native list",before,after,file}
          if (!(after.scrollTop>before.scrollTop)) findings.push({theme:p.id,case:prefix,type:"native-list-wheel-did-not-scroll",before,after})
        } else scrollProof.internal = {before,needed:false}
      }
      if (data.document.height > scenario.height+1) {
        const before = await frame.evaluate(()=>window.scrollY)
        await page.mouse.move(scenario.width-14,scenario.height-40)
        await page.mouse.wheel(0,2000)
        await page.waitForTimeout(120)
        const after = await observed(frame)
        const bottom = prefix+"-document-scrolled.png"
        await page.screenshot({path:path.join(out,bottom)})
        screenshots.push(bottom)
        scrollProof.document = {input:"actual Playwright mouse wheel over native document",before,afterScrollY:after.document.scrollY,after,file:bottom}
        if (!(after.document.scrollY>before)) findings.push({theme:p.id,case:prefix,type:"native-document-wheel-did-not-scroll",before,after:after.document.scrollY})
      }
      if (data.document.width > scenario.width+2) findings.push({theme:p.id,case:prefix,type:"horizontal-document-overflow",width:data.document.width,viewport:scenario.width})
      const badImages = data.images.filter(i=>!i.complete || i.naturalWidth===0)
      if (badImages.length) findings.push({theme:p.id,case:prefix,type:"image-not-loaded",images:badImages})
      const stats = await page.evaluate(()=>({snapshot:window.originalPackagesQA.snapshot(),events:window.originalPackagesQA.events(),metadata:document.querySelector("iframe")?.getAttribute("data-runtime-metadata"),sandbox:document.querySelector("iframe")?.getAttribute("sandbox")}))
      cases.push({theme:p.id,...scenario,screenshots,observation:data,host:stats,scrollProof})
      console.log(JSON.stringify({case:prefix,screenshots,scene:data.scene,document:data.document}))
    }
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
