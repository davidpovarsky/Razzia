// Actual public MarketingSite/GamePreviewSurface/native digest-loader fixture.
// Adapted from existing catalogue native-check; no product renderer substitutions.
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {readFile,writeFile,mkdir,readdir} from "node:fs/promises"
import {createServer,request as httpRequest} from "node:http"
import {execFileSync} from "node:child_process"
import {createRequire} from "node:module"
import path from "node:path"
const [sourceRoot, sourceSha, outDir, fixturePath] = process.argv.slice(2)
assert(sourceRoot && /^[a-f0-9]{40}$/.test(sourceSha) && outDir && fixturePath)
const require=createRequire(path.join(sourceRoot,"extensions/package.json"))
const {build}=require("esbuild")
const {chromium,webkit,expect}=require("@playwright/test")
const {compile:compileTailwind}=require("/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/@tailwindcss+node@4.3.3/node_modules/@tailwindcss/node/dist/index.js")
const {Scanner}=require("/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/@tailwindcss+oxide@4.3.3/node_modules/@tailwindcss/oxide")
const sha=b=>createHash("sha256").update(b).digest("hex")
const git=(root,args)=>execFileSync("git",["-C",root,...args],{encoding:"utf8",timeout:15000,maxBuffer:4*1024*1024}).trim()
assert.equal(git(sourceRoot,["rev-parse","HEAD"]),sourceSha)
const roots={after:sourceRoot},shas={after:sourceSha},bundles={}
const report={sourceRoot,sourceSha,fixtureSha256:sha(await readFile(fixturePath)),scope:"Actual public MarketingSite and digest-verified native runtime; real isolated source API; no consent injection",builds:[],cases:[],errors:[],requests:[],blocked:[],screenshots:[],assetRequests:[]}
const save=(name,data)=>writeFile(path.join(outDir,name),JSON.stringify(data,null,2)+"\n")
await mkdir(outDir,{recursive:false})
await writeFile(path.join(outDir,"fixture-source.tsx"),await readFile(fixturePath))
await writeFile(path.join(outDir,"native-check-source.mjs"),await readFile(new URL(import.meta.url)))
async function compile(mode) {
  const sourceRoot = roots[mode]
  const i18nPath = path.join(sourceRoot, "packages/web/src/i18n.ts"),
    localeRoot = path.join(sourceRoot, "packages/web/src/locales")
  const modules = {}
  for (const lang of (await readdir(localeRoot, { withFileTypes: true }))
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort()) {
    for (const filename of (
      await readdir(path.join(localeRoot, lang))
    ).sort()) {
      if (filename.endsWith(".json"))
        modules["./locales/" + lang + "/" + filename] = {
          default: JSON.parse(
            await readFile(path.join(localeRoot, lang, filename), "utf8"),
          ),
        }
    }
  }
  const rawI18n = await readFile(i18nPath, "utf8"),
    glob = 'import.meta.glob("./locales/*/*.json", { eager: true })'
  assert.equal(
    rawI18n.split(glob).length,
    2,
    "Exact native eager-glob expansion",
  )
  const cssByPath = new Map(),
    tailwindCompilers = []
  for (const relative of [
    "packages/web/src/index.css",
    "extensions/src/site/themes/native.css",
  ]) {
    const file = path.join(sourceRoot, relative),
      raw = await readFile(file, "utf8"),
      dependencies = []
    const compiler = await compileTailwind(raw, {
      base: path.dirname(file),
      from: file,
      onDependency: (p) => dependencies.push(p),
    })
    tailwindCompilers.push({ file, raw, compiler, dependencies })
  }
  const scanner = new Scanner({
    sources: [
      {
        base: sourceRoot,
        pattern: "extensions/src/**/*.{ts,tsx,html}",
        negated: false,
      },
      {
        base: sourceRoot,
        pattern: "packages/web/src/**/*.{ts,tsx,html}",
        negated: false,
      },
      ...tailwindCompilers.flatMap((x) => x.compiler.sources),
    ],
  })
  const candidates = scanner.scan(),
    tailwind = []
  for (const entry of tailwindCompilers) {
    const css = entry.compiler.build(candidates)
    cssByPath.set(entry.file, css)
    const dependencies = []
    for (const file of entry.dependencies) {
      const bytes = await readFile(file)
      dependencies.push({ path: file, sha256: sha(bytes), bytes: bytes.length })
    }
    tailwind.push({
      path: entry.file,
      sourceSha256: sha(Buffer.from(entry.raw)),
      compiledSha256: sha(Buffer.from(css)),
      compiledBytes: css.length,
      candidates: candidates.length,
      scannedFiles: scanner.scannedFiles.length,
      dependencies,
    })
  }
  await save(mode + "-TAILWIND_INPUTS.json", tailwind)
  const outfile = path.join(outDir, mode + ".mjs")
  const result = await build({
    absWorkingDir: sourceRoot,
    entryPoints: [fixturePath],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    minify: false,
    metafile: true,
    nodePaths: [
      path.join(sourceRoot, "extensions/node_modules"),
      path.join(sourceRoot, "node_modules"),
      "/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/node_modules",
    ],
    alias: {
      "@qa/source": sourceRoot,
      "@razzia/extensions": path.join(sourceRoot, "extensions/src"),
      "@razzia/common": path.join(sourceRoot, "packages/common/src"),
      "@razzia/web": path.join(sourceRoot, "packages/web/src"),
      "@razzia/socket": path.join(sourceRoot, "packages/socket/src"),
    },
    plugins: [
      {
        name: "retained-native-css-and-eager-glob-bridge",
        setup(b) {
          b.onLoad({ filter: /i18n\.ts$/ }, (a) =>
            a.path === i18nPath
              ? {
                  contents: rawI18n.replace(glob, JSON.stringify(modules)),
                  loader: "ts",
                  resolveDir: path.dirname(i18nPath),
                }
              : undefined,
          )
          b.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
            path: path.resolve(
              a.resolveDir,
              a.path.replace(/^@qa\/source(?=\/)/, sourceRoot).slice(0, -7),
            ),
            namespace: "inline-css",
          }))
          b.onLoad({ filter: /.*/, namespace: "inline-css" }, async (a) => ({
            contents: cssByPath.get(a.path) ?? (await readFile(a.path, "utf8")),
            loader: "text",
          }))
          b.onLoad({ filter: /\.css$/ }, (a) =>
            cssByPath.has(a.path)
              ? {
                  contents: cssByPath.get(a.path),
                  loader: "css",
                  resolveDir: path.dirname(a.path),
                }
              : undefined,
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
  const inputs = []
  for (const name of Object.keys(result.metafile.inputs)) {
    const physicalName = name.replace(/ with \{ type: (?:'json'|"json") \}$/, "")
    const physicalPath = physicalName.startsWith("inline-css:") ? physicalName.slice(11) : physicalName
    assert(!/^[a-z-]+:/.test(physicalPath), "Unrecognized input namespace: " + name)
    const resolved = path.resolve(sourceRoot, physicalPath.replace(/\.css\?inline$/, ".css"))
    const bytes = await readFile(resolved)
    inputs.push({ metadataKey: name, path: resolved, bytes: bytes.length, sha256: sha(bytes) })
  }
  await save(mode + "-BUILD_INPUTS.json", inputs)
  await save(mode + "-BUILD_METAFILE.json", result.metafile)
  bundles[mode] = {
    script: await readFile(outfile),
    css: await readFile(path.join(outDir, mode + ".css")),
  }
  report.builds.push({
    mode,
    source: shas[mode],
    inputs: inputs.length,
    scriptBytes: bundles[mode].script.length,
    scriptSha256: sha(bundles[mode].script),
    cssBytes: bundles[mode].css.length,
    cssSha256: sha(bundles[mode].css),
    i18nSourceSha256: sha(Buffer.from(rawI18n)),
    localeFiles: Object.keys(modules).length,
  })
  console.log(
    JSON.stringify({ event: "compiled", mode, ...report.builds.at(-1) }),
  )
}

const artifactDir=path.join(sourceRoot,"extensions/dist/application-preview")
const manifestPath=path.join(sourceRoot,"extensions/src/core/show-library/application-preview-build.json")
const manifest=JSON.parse(await readFile(manifestPath,"utf8"))
const runtimeFiles={}
for(const item of manifest.files){
 const bytes=await readFile(path.join(artifactDir,item.name))
 assert.equal(bytes.length,item.bytes);assert.equal(sha(bytes),item.sha256)
 runtimeFiles[item.name]=item
}
report.nativeManifestSha256=sha(await readFile(manifestPath))
report.nativeFiles=runtimeFiles
report.nativeArtifactSha256=sha(await readFile(path.join(artifactDir,"artifact.json")))
const artifact=JSON.parse(await readFile(path.join(artifactDir,"artifact.json"),"utf8"))
for(const item of artifact.source){assert.equal(sha(await readFile(path.join(sourceRoot,item.path))),item.sha256,"Native source changed: "+item.path)}
report.nativeSourceInputsVerified=artifact.source.length
let browser,server,activePage
const origin="http://127.0.0.1:45420",api="http://127.0.0.1:45421"
const mime={".css":"text/css",".mjs":"text/javascript",".js":"text/javascript",".png":"image/png",".webp":"image/webp",".svg":"image/svg+xml",".woff2":"font/woff2",".woff":"font/woff",".ttf":"font/ttf",".mp3":"audio/mpeg",".ogg":"audio/ogg",".mp4":"video/mp4"}
const assetCache=new Map()
async function asset(url){
 assert(/^\/(?:tadazz-show|tadazz-design-reference|fonts|sounds|favicon)[/.-]/.test(url),"Unknown asset "+url)
 const rel=decodeURIComponent(url).slice(1);assert(!rel.split("/").includes("..")&&!rel.includes("\0"))
 if(assetCache.has(rel))return assetCache.get(rel)
 const sourcePath=rel.startsWith("tadazz-design-reference/")?"extensions/site-assets/"+rel.slice(24):"packages/web/public/"+rel
 const bytes=execFileSync("git",["-C",sourceRoot,"show",sourceSha+":"+sourcePath],{timeout:10000,maxBuffer:20*1024*1024,stdio:["ignore","pipe","pipe"]})
 report.assetRequests.push({url,sourcePath,bytes:bytes.length,sha256:sha(bytes)})
 if(bytes.length<4*1024*1024)assetCache.set(rel,bytes)
 return bytes
}
async function observe(page){return page.evaluate(()=>{
 const roots=[document];for(let i=0;i<roots.length;i++)for(const el of roots[i].querySelectorAll("*"))if(el.shadowRoot)roots.push(el.shadowRoot)
 const find=s=>roots.flatMap(r=>[...r.querySelectorAll(s)])
 const rect=e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom}}
 const take=e=>{const c=getComputedStyle(e);return{tag:e.tagName,classes:String(e.className),text:e.textContent.trim().slice(0,300),rect:rect(e),font:c.fontFamily,fontSize:c.fontSize,lineHeight:c.lineHeight,color:c.color,background:c.backgroundColor,transform:c.transform,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,scrollTop:e.scrollTop,pointerEvents:c.pointerEvents,aspectRatio:c.aspectRatio,flexBasis:c.flexBasis,textShadow:c.textShadow,boxShadow:c.boxShadow,direction:c.direction,unicodeBidi:c.unicodeBidi}}
 return{url:location.href,viewport:{width:innerWidth,height:innerHeight},storageKeys:Object.keys(localStorage),consent:localStorage.getItem("tadazz.activity.preference.v1"),dialogs:find(".game-viewer-dialog").map(e=>({...take(e),open:e.open,modal:e.matches(":modal"),expanded:e.dataset.expanded})),stages:find(".game-viewer-stage").map(take),runtime:find("[data-native-application-preview]").map(e=>({...take(e),ready:e.dataset.previewReady,chapter:e.dataset.previewChapterIndex,phase:e.dataset.previewPhase})),native:find("[data-native-responsive],[data-native-layout],.tzv4-stage").map(e=>({...take(e),responsive:e.dataset.nativeResponsive,layout:e.dataset.nativeLayout})),timeline:find(".game-preview-timeline output").map(take),question:find(".tzv4-question-title,.q-text,.q-frame,.answer-title,.choice-slot,.tzv4-answers,.tzv4-timer").map(take),answerImages:find(".tzv4-stage .answer-image").map(e=>({src:e.currentSrc,complete:e.complete,naturalWidth:e.naturalWidth,naturalHeight:e.naturalHeight,rect:rect(e)})),photoFrames:find(".tzv4-stage .tz-photo-frame").map(take),answers:find(".tzv4-stage .answers").map(take),voteStatus:find(".tzv4-stage .vote-status").map(take),answerIndices:find(".tzv4-stage .answer-index").map(take),auxiliary:find(".tz-screen").map(e=>({...take(e),visible:e.classList.contains("is-visible")})),privacy:find(".activity-privacy-card").map(take),ranges:find(".stage-round-pill bdi").map(take),choices:find(".tzv4-stage .choice-slot").map(e=>({index:Number(e.dataset.index),layout:e.dataset.answerLayout,rect:rect(e),card:take(e.querySelector(".answer-card")),number:take(e.querySelector(".answer-index")),percentage:take(e.querySelector(".result-percentage"))})),winner:find('[data-royal-winner] .tz-win-name, [data-royal-winner] .tz-win-headline, [data-royal-winner] .tz-win-score, .royal-winning-name, .royal-winning-score, .royal-winning-name .stage-fit-text').map(take),fonts:document.fonts.status}
})}
async function settle(page){await page.evaluate(async()=>{await document.fonts.ready;const roots=[document];for(let i=0;i<roots.length;i++)for(const e of roots[i].querySelectorAll("*"))if(e.shadowRoot)roots.push(e.shadowRoot);await Promise.race([Promise.allSettled(roots.flatMap(r=>[...r.querySelectorAll("img")]).map(e=>e.decode())),new Promise(r=>setTimeout(r,1600))]);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})}
async function snapshot(page,label){await settle(page);const data=await observe(page);await save(label+".json",data);const file=path.join(outDir,label+".png");await page.screenshot({path:file,timeout:8000});const bytes=await readFile(file);report.screenshots.push({label,file,bytes:bytes.length,sha256:sha(bytes)});return data}
async function seek(page,index){
 const slider=page.locator('.game-preview-timeline input[type="range"]').first()
 const current=Number(await slider.inputValue())
 if(index===0)await slider.press("Home")
 else for(let i=0;i<Math.abs(index-current);i++)await slider.press(index>current?"ArrowRight":"ArrowLeft")
 await page.waitForFunction(n=>{const roots=[document];for(let i=0;i<roots.length;i++)for(const e of roots[i].querySelectorAll("*"))if(e.shadowRoot)roots.push(e.shadowRoot);return roots.some(r=>{const a=r.querySelector('.game-preview-timeline input[type="range"]');return a?.value===String(n)&&a.getAttribute("aria-busy")!=="true"})},index,{timeout:12000})
 await page.locator('[data-native-application-preview][data-preview-ready="true"]').first().waitFor({state:"visible",timeout:12000})
 await settle(page)
}

async function chooseEssential(page,item) {
 const card=page.locator(".activity-privacy-card");await expect(card).toBeVisible()
 const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==="/api/activity/collect"&&r.request().method()==="DELETE"),card.getByRole("button",{name:/^(Essential only|חיוני בלבד)$/,exact:true}).click()])
 assert(response.ok());item.choice={method:"ordinary click",status:response.status()};await expect(card).toHaveCount(0)
}
function physicalSize(data,element){const stage=data.native.find(e=>e.classes.split(" ").includes("tzv4-stage"));assert(stage);return parseFloat(element.fontSize)*stage.rect.width/stage.clientWidth}
function checkRange(data,expected){const range=data.ranges.find(e=>e.text===expected);assert(range,"Question numeric range changed or is not isolated: "+expected);assert.equal(range.direction,"ltr");assert.equal(range.unicodeBidi,"isolate")}
function checkImageRows(data){
 const choices=[...data.choices].sort((a,b)=>a.index-b.index);assert.equal(choices.length,4)
 const rows=[]
 for(const start of [0,2]){const a=choices[start],b=choices[start+1];const row={indices:[a.index,b.index],cardBottomDelta:Math.abs(a.card.rect.bottom-b.card.rect.bottom),numberBottomDelta:Math.abs(a.number.rect.bottom-b.number.rect.bottom),percentageBottomDelta:Math.abs(a.percentage.rect.bottom-b.percentage.rect.bottom)};rows.push(row);assert(row.cardBottomDelta<=1,"Image cards differ in height");assert(row.numberBottomDelta<=1,"Image number baselines differ");assert(row.percentageBottomDelta<=1,"Percentage baselines differ")}
 return rows
}
function contrast(a,b){const luminance=s=>{const rgb=s.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
async function runQuestion(config){
 const item={...config,name:`after-${config.family}-${config.engine}-${config.locale}`,states:[],failures:[]};report.cases.push(item)
 browser=await ({chromium,webkit}[config.engine]).launch({headless:true})
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:"reduce",locale:config.locale==="he"?"he-IL":"en-GB",serviceWorkers:"block"})
 await context.route("**/*",async route=>{const url=new URL(route.request().url());if(url.origin===origin||["data:","blob:"].includes(url.protocol))return route.continue();report.blocked.push({url:url.href});return route.abort("blockedbyclient")})
 const page=await context.newPage();activePage=page;page.setDefaultTimeout(12000)
 page.on("pageerror",e=>report.errors.push({case:item.name,type:"pageerror",message:String(e)}))
 page.on("response",async response=>{const url=new URL(response.url());if(url.pathname.startsWith("/api/extensions/preview/public-runtime/")){const name=url.pathname.split("/").at(-1),expected=runtimeFiles[name],bytes=await response.body();report.requests.push({case:item.name,type:"native-runtime",url:response.url(),status:response.status(),bytes:bytes.length,sha256:sha(bytes),valid:!!expected&&bytes.length===expected.bytes&&sha(bytes)===expected.sha256})}})
 const shot=async suffix=>{const data=await snapshot(page,item.name+"-"+suffix);item.states.push({label:suffix,file:item.name+"-"+suffix+".png",native:data.native.map(e=>({classes:e.classes,layout:e.layout,responsive:e.responsive})),ranges:data.ranges});return data}
 try {
  const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==="/api/extensions/preview/public/"+config.family&&r.status()===200),page.goto(origin+"/?view=preview&game="+config.family+"&lng="+config.locale,{waitUntil:"domcontentloaded",timeout:20000})])
  const publicData=await response.json();await save(item.name+"-public-source.json",publicData);item.immutableRevision=publicData.source.immutableRevision
  await page.locator('[data-native-application-preview][data-preview-ready="true"]').first().waitFor({state:"visible",timeout:20000})
  await chooseEssential(page,item);await page.getByTestId("game-preview-play-pause").click()
  await seek(page,config.stop);await expect(page.locator('[data-native-application-preview][data-preview-ready="true"][data-preview-chapter-index="'+config.chapter+'"]')).toBeVisible()
  let data=await shot(config.control?"phone-baseline-control":"phone-results")
  checkRange(data,config.range)
  if(config.control){assert(!data.native.some(e=>e.layout==="portrait"));item.status="SOURCE_BOUND_CONTROL_PENDING_VISUAL_REVIEW";return}
  assert(data.native.some(e=>e.layout==="portrait"),"Native portrait not admitted")
  assert.equal(data.answerImages.length,4);assert(data.answerImages.every(e=>e.complete&&e.naturalWidth>0&&e.rect.width>60&&e.rect.height>60),"Original photos missing/collapsed")
  const question=data.question.find(e=>e.classes.split(" ").includes("q-text"));assert(question);item.questionPhysicalPx=physicalSize(data,question);assert(item.questionPhysicalPx>=21.5)
  if(config.family==="birthday-spotlight") item.rows=checkImageRows(data)
  if(config.family==="the-big-12") {item.badges=data.answerIndices.map(e=>({text:e.text,physicalPx:physicalSize(data,e),contrast:contrast(e.color,e.background),textShadow:e.textShadow,boxShadow:e.boxShadow}));assert(item.badges.every(e=>e.physicalPx>=19.5&&e.contrast>=7&&e.textShadow==="none"&&e.boxShadow==="none"),"Big12 number contrast/shadow regression")}
  const answers=page.locator(".tzv4-stage .answers").first(),beforeScroll=await answers.evaluate(e=>e.scrollTop),extent=await answers.evaluate(e=>e.scrollHeight-e.clientHeight)
  await answers.hover();await page.mouse.wheel(0,600);await page.waitForTimeout(250)
  data=await shot("real-wheel");item.scroll={before:beforeScroll,after:data.answers[0].scrollTop,extent}
  if(extent>1)assert(data.answers[0].scrollTop>beforeScroll,"Real wheel failed to scroll")
  assert(data.answerIndices.slice(-2).every(e=>e.rect.bottom<=data.answers[0].rect.bottom+2&&e.rect.y>=data.answers[0].rect.y-2),"Lower numbers remain clipped")
  if(config.family==="birthday-spotlight")item.scrolledRows=checkImageRows(data)
  await seek(page,config.stop-1);data=await shot("closed-vote")
  assert.equal(data.voteStatus.length,1);assert(data.voteStatus[0].rect.bottom<=data.answers[0].rect.y+2,"Closed status overlaps photos");checkRange(data,config.range)
  if(config.engine==="chromium") {
   await seek(page,config.stop);await page.getByTestId("game-viewer-expand").click();await shot("expanded-results");await page.getByTestId("game-viewer-expand").click()
   await page.setViewportSize({width:844,height:390});data=await shot("landscape-control");assert(!data.native.some(e=>e.layout==="portrait"));checkRange(data,config.range)
   if(config.family==="the-big-12"){await page.setViewportSize({width:1920,height:1080});data=await shot("projector-control");assert(!data.native.some(e=>e.layout==="portrait"));checkRange(data,config.range)}
   await page.setViewportSize({width:390,height:844});await seek(page,0);data=await shot("opening-control");assert(!data.native.some(e=>e.responsive==="portrait"),"Question capability leaked to opening")
  }
  item.status="SOURCE_BOUND_CAPTURE_PENDING_VISUAL_REVIEW"
 }catch(e){item.status="FAIL";item.failures.push(String(e.stack||e));await shot("failure").catch(()=>{})}
 finally{await context.close();await browser.close();browser=undefined;activePage=undefined}
}

try{
 await compile("after")
 const list=git(sourceRoot,["ls-tree","-r",sourceSha]).split("\n");const blobs=new Map(list.map(line=>{const [info,name]=line.split("\t");return[name,info.split(" ")[2]]}))
 const inputs=JSON.parse(await readFile(path.join(outDir,"after-BUILD_INPUTS.json"),"utf8"))
 for(const entry of inputs){if(!entry.path.startsWith(sourceRoot+"/"))continue;const relative=entry.path.slice(sourceRoot.length+1);if(relative.includes("node_modules"))continue;if(relative==="extensions/src/core/show-library/application-preview-build.json"){assert.equal(entry.sha256,report.nativeManifestSha256);continue}const bytes=await readFile(entry.path);assert.equal(createHash("sha1").update(Buffer.from("blob "+bytes.length+"\0")).update(bytes).digest("hex"),blobs.get(relative),"Product input differs from source SHA: "+relative)}
 report.frontendProductInputsVerified=true
 server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,origin)
 if(url.pathname.startsWith("/api/")){
 assert(req.method==="GET"||(req.method==="DELETE"&&url.pathname==="/api/activity/collect"),"Unexpected local write")
 assert.equal(req.headers.host,new URL(origin).host,"Local proxy must preserve browser host")
  const upstreamHeaders={host:req.headers.host}
  if(typeof req.headers.origin==="string")upstreamHeaders.origin=req.headers.origin
  if(typeof req.headers.cookie==="string")upstreamHeaders.cookie=req.headers.cookie
  if(req.method==="DELETE")assert.equal(upstreamHeaders.origin,origin,"Use the actual same-origin browser request")
  const upstream=await new Promise((resolve,reject)=>{const pending=httpRequest(api+url.pathname+url.search,{method:req.method,headers:upstreamHeaders},response=>{const chunks=[];response.on("data",chunk=>chunks.push(chunk));response.on("end",()=>resolve({status:response.statusCode,headers:response.headers,bytes:Buffer.concat(chunks)}));response.on("error",reject)});pending.on("error",reject);pending.end()})
  const bytes=upstream.bytes;report.requests.push({type:"source-api",path:url.pathname,method:req.method,status:upstream.status,bytes:bytes.length,sha256:sha(bytes),host:upstreamHeaders.host,origin:upstreamHeaders.origin??null})
  const responseHeaders={"content-type":upstream.headers["content-type"]||"application/octet-stream","cache-control":"no-store"};if(upstream.headers["set-cookie"])responseHeaders["set-cookie"]=upstream.headers["set-cookie"];res.writeHead(upstream.status,responseHeaders);res.end(bytes);return
 }
 if(url.pathname==="/app.mjs"){res.writeHead(200,{"content-type":"text/javascript"});res.end(bundles.after.script);return}
 if(url.pathname==="/app.css"){res.writeHead(200,{"content-type":"text/css"});res.end(bundles.after.css);return}
 if(url.pathname==="/"){res.writeHead(200,{"content-type":"text/html"});res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.mjs"></script></body></html>');return}
 const bytes=await asset(url.pathname);res.writeHead(200,{"content-type":mime[path.extname(url.pathname)]||"application/octet-stream"});res.end(bytes)
 }catch(e){report.errors.push({type:"server",path:req.url,error:String(e)});res.writeHead(404);res.end("Unavailable")}})
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(45420,"127.0.0.1",resolve)})
 const cases=[
 {family:"birthday-spotlight",engine:"chromium",locale:"he",stop:17,chapter:27,range:"05 / 20"},
 {family:"birthday-spotlight",engine:"webkit",locale:"he",stop:17,chapter:27,range:"05 / 20"},
 {family:"the-big-12",engine:"webkit",locale:"he",stop:5,chapter:7,range:"01 / 20"},
 {family:"the-big-12",engine:"chromium",locale:"en",stop:5,chapter:7,range:"01 / 20"},
 {family:"through-the-years",engine:"chromium",locale:"he",stop:3,chapter:5,range:"01 / 20",control:true},
 ]
 for(const config of cases)await runQuestion(config)
 report.status=report.cases.length===cases.length&&report.cases.every(c=>c.status.startsWith("SOURCE_BOUND_"))&&report.errors.length===0&&report.requests.filter(r=>r.type==="native-runtime").every(r=>r.valid)?"SOURCE_BOUND_CAPTURE_PENDING_VISUAL_REVIEW":"FAILED_OR_BLOCKED"
}catch(e){report.status="FAILED_OR_BLOCKED";report.errors.push({type:"fatal",message:String(e)})}
finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await save("phone-answers-report.json",report);console.log(JSON.stringify({status:report.status,cases:report.cases.map(c=>({engine:c.engine,status:c.status,failures:c.failures})),errors:report.errors,screenshots:report.screenshots}));process.exitCode=report.status==="SOURCE_BOUND_CAPTURE_PENDING_VISUAL_REVIEW"?0:1}
