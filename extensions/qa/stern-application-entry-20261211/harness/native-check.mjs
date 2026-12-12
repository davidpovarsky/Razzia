// Finite adaptation of the retained native-check.mjs fixtures, not a replacement renderer.
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {readFile,writeFile,mkdir,readdir,stat} from "node:fs/promises"
import {createServer} from "node:http"
import {execFileSync} from "node:child_process"
import {createRequire} from "node:module"
import path from "node:path"
const [beforeRoot,afterRoot,afterSha,outDir,fixturePath]=process.argv.slice(2).map(x=>x?.trim())
const beforeSha="2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7"
assert(beforeRoot&&afterRoot&&/^[a-f0-9]{40}$/.test(afterSha??"")&&outDir&&fixturePath,"Expected baseline/candidate/fullSHA/output/fixture")
const sha=bytes=>createHash("sha256").update(bytes).digest("hex")
const git=(root,args)=>execFileSync("git",["-C",root,...args],{encoding:"utf8",timeout:15000,maxBuffer:4*1024*1024}).trim()
const roots={before:path.resolve(beforeRoot),after:path.resolve(afterRoot)}
const shas={before:beforeSha,after:afterSha}
for(const mode of ["before","after"]){assert.equal(git(roots[mode],["rev-parse","HEAD"]),shas[mode]);assert.equal(git(roots[mode],["status","--porcelain","--untracked-files=no"]),"","Tracked source must be clean")}
await mkdir(outDir,{recursive:false})
await writeFile(path.join(outDir,"fixture-source.tsx"),await readFile(fixturePath))
await writeFile(path.join(outDir,"native-check-source.mjs"),await readFile(new URL(import.meta.url)))
const dependencyFrom=process.env.TADAZZ_QA_REQUIRE_FROM??path.join(afterRoot,"extensions/package.json")
const require=createRequire(dependencyFrom)
const captureModes=["after"]
const {build}=require("esbuild")
const {chromium}=require("@playwright/test")
const {compile:compileTailwind}=require("/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/@tailwindcss+node@4.3.3/node_modules/@tailwindcss/node/dist/index.js")
const {Scanner}=require("/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/@tailwindcss+oxide@4.3.3/node_modules/@tailwindcss/oxide")
const report={captureModes,dependencyFrom,scope:"Stern actual ApplicationPreviewStage and TadazzShowView entry qualification",startedAt:new Date().toISOString(),sources:shas,sourceRoots:roots,fixtureSha256:sha(await readFile(fixturePath)),baselineMethod:"2fa source pin recorded only; no mixed-source baseline. Four unchanged original PNG references are retained for visual comparison.",syntheticSceneContent:true,actualEntryComponents:true,authenticatedRoomTransport:false,showPreparation:false,persistence:false,customerDataWrites:false,physicalDevice:false,independentAcceptance:false,builds:[],cases:[],errors:[],assetRequests:[],blockedRequests:[],screenshots:[],originalReferences:[]}
const save=(name,data)=>writeFile(path.join(outDir,name),JSON.stringify(data,null,2)+"\n")
let browser,server,activeMode="after",running=true,totalPngBytes=0
const deadline=setTimeout(()=>{report.errors.push({phase:"deadline",error:"Finite 210 second node deadline exceeded"});running=false;void browser?.close();server?.close()},210000)
const bundles={}
const assetCache=new Map()
async function compile(mode){
 const sourceRoot=roots[mode]
 const i18nPath=path.join(sourceRoot,"packages/web/src/i18n.ts"),localeRoot=path.join(sourceRoot,"packages/web/src/locales")
 const modules={}
 for(const lang of (await readdir(localeRoot,{withFileTypes:true})).filter(x=>x.isDirectory()).map(x=>x.name).sort()){
  for(const filename of (await readdir(path.join(localeRoot,lang))).sort()){
   if(filename.endsWith(".json"))modules["./locales/"+lang+"/"+filename]={default:JSON.parse(await readFile(path.join(localeRoot,lang,filename),"utf8"))}
  }
 }
 const rawI18n=await readFile(i18nPath,"utf8"),glob='import.meta.glob("./locales/*/*.json", { eager: true })'
 assert.equal(rawI18n.split(glob).length,2,"Exact native eager-glob expansion")
 const cssByPath=new Map(),tailwindCompilers=[]
 for(const relative of ["packages/web/src/index.css","extensions/src/site/themes/native.css"]){
  const file=path.join(sourceRoot,relative),raw=await readFile(file,"utf8"),dependencies=[]
  const compiler=await compileTailwind(raw,{base:path.dirname(file),from:file,onDependency:p=>dependencies.push(p),customCssResolver:async id=>{
   if(id==="tailwindcss")return require.resolve("tailwindcss/index.css")
   if(id.startsWith("tailwindcss/"))return require.resolve(id)
   if(id==="tailwindcss-animated")return "/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/tailwindcss-animated@2.1.0_tailwindcss@4.3.3/node_modules/tailwindcss-animated/src/index.css"
   return undefined
  }})
  tailwindCompilers.push({file,raw,compiler,dependencies})
 }
 const scanner=new Scanner({sources:[{base:sourceRoot,pattern:"extensions/src/**/*.{ts,tsx,html}",negated:false},{base:sourceRoot,pattern:"packages/web/src/**/*.{ts,tsx,html}",negated:false},...tailwindCompilers.flatMap(x=>x.compiler.sources)]})
 const candidates=scanner.scan(),tailwind=[]
 for(const entry of tailwindCompilers){
  const css=entry.compiler.build(candidates);cssByPath.set(entry.file,css)
  const dependencies=[];for(const file of entry.dependencies){const bytes=await readFile(file);dependencies.push({path:file,sha256:sha(bytes),bytes:bytes.length})}
  tailwind.push({path:entry.file,sourceSha256:sha(Buffer.from(entry.raw)),compiledSha256:sha(Buffer.from(css)),compiledBytes:css.length,candidates:candidates.length,scannedFiles:scanner.scannedFiles.length,dependencies})
 }
 await save(mode+"-TAILWIND_INPUTS.json",tailwind)
 const outfile=path.join(outDir,mode+".mjs")
 const result=await build({
  absWorkingDir:sourceRoot,entryPoints:[fixturePath],outfile,bundle:true,format:"esm",platform:"browser",target:"es2022",jsx:"automatic",minify:false,metafile:true,
  nodePaths:[path.join(sourceRoot,"extensions/node_modules"),path.join(sourceRoot,"node_modules"),path.join(path.dirname(dependencyFrom),"node_modules"),"/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/node_modules"],
  alias:{"@qa/source":sourceRoot,"@razzia/extensions":path.join(sourceRoot,"extensions/src"),"@razzia/common":path.join(sourceRoot,"packages/common/src"),"@razzia/web":path.join(sourceRoot,"packages/web/src"),"@razzia/socket":path.join(sourceRoot,"packages/socket/src")},
  plugins:[{name:"retained-native-css-and-eager-glob-bridge",setup(b){
   b.onLoad({filter:/i18n\.ts$/},a=>a.path===i18nPath?{contents:rawI18n.replace(glob,JSON.stringify(modules)),loader:"ts",resolveDir:path.dirname(i18nPath)}:undefined)
   b.onResolve({filter:/\.css\?inline$/},a=>({path:path.resolve(a.resolveDir,a.path.replace(/^@qa\/source(?=\/)/,sourceRoot).slice(0,-7)),namespace:"inline-css"}))
   b.onLoad({filter:/.*/,namespace:"inline-css"},async a=>({contents:cssByPath.get(a.path)??await readFile(a.path,"utf8"),loader:"text"}))
   b.onLoad({filter:/\.css$/},a=>cssByPath.has(a.path)?{contents:cssByPath.get(a.path),loader:"css",resolveDir:path.dirname(a.path)}:undefined)
  }}],
  external:["/tadazz-show/*","/fonts/*"],
  loader:{".svg":"dataurl",".png":"dataurl",".webp":"dataurl",".woff2":"dataurl",".woff":"dataurl",".ttf":"dataurl"},
  define:{"process.env.NODE_ENV":'"production"'}
 })
 await save(mode+"-BUILD_METAFILE.json",result.metafile)
 const inputs=[]
 for(const name of Object.keys(result.metafile.inputs)){
  // Retain the exact esbuild key; normalize only documented file decorations.
  let normalized=name.replace(/ with \{ type: (?:'json'|"json") \}$/u,"")
  if(normalized.startsWith("inline-css:"))normalized=normalized.slice(11)
  if(normalized.endsWith(".css?inline"))normalized=normalized.slice(0,-7)
  assert(!normalized.includes(" with {")&&!/^[a-z][a-z0-9-]*:/i.test(normalized),"Unknown virtual source key: "+name)
  const resolved=path.resolve(sourceRoot,normalized)
  const bytes=await readFile(resolved);inputs.push({metadataKey:name,path:resolved,bytes:bytes.length,sha256:sha(bytes)})
 }
 // i18n eager JSON is embedded by the retained bridge, so retain its raw inputs too.
 for(const relative of Object.keys(modules)){
  const resolved=path.join(sourceRoot,"packages/web/src",relative),bytes=await readFile(resolved)
  if(!inputs.some(input=>input.path===resolved))inputs.push({path:resolved,bytes:bytes.length,sha256:sha(bytes),embeddedLocale:true})
 }
 const mandatory=[
  "extensions/src/presentation/show-library-preview/application-preview-stage.tsx",
  "packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx",
  "extensions/src/presentation/tadazz-show/TadazzV4StageAdapter.tsx",
  "extensions/src/presentation/tadazz-show/show-director.ts",
  "extensions/src/presentation/tadazz-show/native-scene-screens.tsx",
 ]
 for(const rel of mandatory)assert(inputs.some(input=>input.path===path.join(sourceRoot,rel)),"Actual entry dependency absent: "+rel)
 const indexed=new Map(git(sourceRoot,["ls-files","--stage"]).split("\n").map(line=>{
  const tab=line.indexOf("\t");return[line.slice(tab+1),line.slice(0,tab).split(" ")[1]]
 }))
 let verified=0
 for(const input of inputs){
  if(input.path.startsWith(sourceRoot+"/")){
   const relative=path.relative(sourceRoot,input.path),bytes=await readFile(input.path)
   const blob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex")
   assert.equal(blob,indexed.get(relative),"Compiled source differs from tracked Git bytes: "+relative)
   input.gitBlob=blob;verified++
  }
 }
 report.metadataPolicy={rawSavedBeforeNormalization:true,inlineCss:"retained executed native bridge",jsonImportAttribute:"new exact terminal JSON-type decoration only; raw key retained",unknownVirtualKeys:"rejected"}
 report.actualEntryDependencies=mandatory
 report.verifiedProjectInputs=verified
 await save(mode+"-BUILD_INPUTS.json",inputs)
 bundles[mode]={script:await readFile(outfile),css:await readFile(path.join(outDir,mode+".css"))}
 report.builds.push({mode,source:shas[mode],inputs:inputs.length,scriptBytes:bundles[mode].script.length,scriptSha256:sha(bundles[mode].script),cssBytes:bundles[mode].css.length,cssSha256:sha(bundles[mode].css),i18nSourceSha256:sha(Buffer.from(rawI18n)),localeFiles:Object.keys(modules).length})
 console.log(JSON.stringify({event:"compiled",mode,...report.builds.at(-1)}))
}
async function asset(mode,url){
 assert(/^\/(?:tadazz-show|tadazz-design-reference|fonts|sounds|assets|favicon)[/.-]/.test(url),"Asset outside native public prefixes: "+url)
 const rel=decodeURIComponent(url).replace(/^\//,"")
 assert(!rel.split("/").includes("..")&&!rel.includes("\0"),"Invalid asset path")
 const key=mode+":"+rel
 if(assetCache.has(key))return assetCache.get(key)
 const buffer=execFileSync("git",["-C",roots[mode],"show",shas[mode]+":packages/web/public/"+rel],{timeout:10000,maxBuffer:20*1024*1024,stdio:["ignore","pipe","pipe"]})
 report.assetRequests.push({mode,url,source:shas[mode],bytes:buffer.length,sha256:sha(buffer)})
 if(buffer.length<4*1024*1024)assetCache.set(key,buffer)
 return buffer
}
const mime={".mjs":"text/javascript",".css":"text/css",".png":"image/png",".webp":"image/webp",".jpg":"image/jpeg",".jpeg":"image/jpeg",".svg":"image/svg+xml",".woff2":"font/woff2",".woff":"font/woff",".ttf":"font/ttf",".mp3":"audio/mpeg",".ogg":"audio/ogg",".mp4":"video/mp4"}
async function settle(page){
 await page.evaluate(async()=>{
  await document.fonts.ready
  const imgs=(root)=>[...root.querySelectorAll("img"),...[...root.querySelectorAll("*")].filter(e=>e.shadowRoot).flatMap(e=>imgs(e.shadowRoot))]
  await Promise.allSettled(imgs(document).map(img=>img.decode()))
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
 })
 await page.waitForLoadState("networkidle",{timeout:4000}).catch(()=>{})
}
async function observe(page){
 return page.evaluate(()=>{
  const roots=[document];for(let n=0;n<roots.length;n++)for(const node of roots[n].querySelectorAll("*"))if(node.shadowRoot)roots.push(node.shadowRoot)
  const find=selector=>roots.flatMap(root=>[...root.querySelectorAll(selector)])
  const rect=e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom}}
  const take=e=>{const s=getComputedStyle(e),r=rect(e),range=document.createRange();range.selectNodeContents(e);const tr=range.getBoundingClientRect();const scale=e.offsetWidth?r.width/e.offsetWidth:1;return{tag:e.tagName,className:String(e.className),text:e.textContent?.trim().slice(0,500),rect:r,textRect:{x:tr.x,y:tr.y,right:tr.right,bottom:tr.bottom,width:tr.width,height:tr.height},fontFamily:s.fontFamily,fontSize:s.fontSize,renderedFontSize:parseFloat(s.fontSize)*scale,fontWeight:s.fontWeight,lineHeight:s.lineHeight,color:s.color,textShadow:s.textShadow,direction:s.direction,overflow:s.overflow,transform:s.transform,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight}}
  const selected=find(".tdz-illustrated-interim,.tdz-illustrated-interim__copy,.tdz-illustrated-interim__round,.tdz-illustrated-interim__title,.tdz-illustrated-interim__subtitle,.tdz-illustrated-interim__rule,.tdz-illustrated-interim__text-fit,.tdz-illustrated-interim__art,.interlude-title,.interlude-sub").filter(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height)
  return{liveEntry:find('[data-testid="tadazz-show"]').map(e=>({theme:e.getAttribute("data-show-theme"),version:e.getAttribute("data-show-theme-version"),paused:e.getAttribute("data-game-paused")})),previewEntry:find("[data-preview-engine]").map(e=>({engine:e.getAttribute("data-preview-engine")})),native:window.sternEntryQA.sample(),viewport:{width:innerWidth,height:innerHeight},document:{scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,scrollHeight:document.documentElement.scrollHeight},stage:find(".tzv4-stage").map(take),frames:find(".tzv4-viewport,.tzv4-fit,.tz-custom-screen").map(take),elements:selected.map(take),images:find("img").map(e=>({src:e.currentSrc,complete:e.complete,naturalWidth:e.naturalWidth,naturalHeight:e.naturalHeight,rect:rect(e),objectFit:getComputedStyle(e).objectFit})),illustrated:find('[data-testid="tadazz-illustrated-interim"]').map(e=>({layout:e.getAttribute("data-art-layout"),theme:e.getAttribute("data-native-theme"),rect:rect(e)})),scrims:find(".tz-custom-screen").map(e=>({backgroundImage:getComputedStyle(e,"::before").backgroundImage,backdropFilter:getComputedStyle(e,"::before").backdropFilter})),veils:find(".veil").map(e=>({display:getComputedStyle(e).display,backgroundImage:getComputedStyle(e).backgroundImage})),backdrops:find(".stage-bg").map(e=>({opacity:getComputedStyle(e).opacity,filter:getComputedStyle(e).filter,backgroundImage:getComputedStyle(e).backgroundImage,src:e.currentSrc??null,rect:rect(e)})),fontStatus:document.fonts.status,stageFlags:find(".tzv4-stage").map(e=>({reduced:e.getAttribute("data-reduced-motion"),paused:e.getAttribute("data-scene-paused"),scene:e.getAttribute("data-v4-scene")}))}
 })
}
async function motionSample(page){
 return page.evaluate(()=>{
  const img=document.querySelector('[data-theme-element="theme:interim-layer"] > img')
  return {time:performance.now(),native:window.sternEntryQA.sample().current,transform:img?getComputedStyle(img).transform:null,translate:img?getComputedStyle(img).translate:null,animations:img?img.getAnimations().map(a=>({name:a.animationName??a.id??"",playState:a.playState,currentTime:Number(a.currentTime??0)})):[]}
 })
}
async function motionPair(page){
 const first=await motionSample(page)
 await page.waitForTimeout(180)
 const second=await motionSample(page)
 return {first,second,advancedMilliseconds:first.animations.map((a,i)=>({name:a.name,delta:(second.animations[i]?.currentTime??a.currentTime)-a.currentTime}))}
}
async function shot(page,name){
 const p=path.join(outDir,name+".png")
 await page.screenshot({path:p,fullPage:false,timeout:6000})
 const bytes=await readFile(p);totalPngBytes+=bytes.length
 if(totalPngBytes>130*1024*1024)throw new Error("Screenshot byte budget exceeded")
 const item={file:p,bytes:bytes.length,sha256:sha(bytes)};report.screenshots.push(item);return item
}
async function contextPage(mode,viewport,reduced="reduce"){
 const context=await browser.newContext({viewport,deviceScaleFactor:1,reducedMotion:reduced,locale:"en-US"})
 await context.route("**/*",r=>{
  const url=new URL(r.request().url());if((url.origin===origin&&["GET","HEAD"].includes(r.request().method()))||url.protocol==="data:"||url.protocol==="blob:")return r.continue()
  report.blockedRequests.push({mode,url:r.request().url()});return r.abort("blockedbyclient")
 })
 const page=await context.newPage()
 page.on("pageerror",e=>report.errors.push({mode,phase:"pageerror",message:String(e)}))
 await page.goto(origin+"/?mode="+mode,{waitUntil:"load",timeout:15000})
 await page.waitForFunction(()=>Boolean(window.sternEntryQA),undefined,{timeout:15000})
 return {page,context}
}
let origin
try{
 for(const mode of captureModes)await compile(mode)
 server=createServer(async(req,res)=>{
  try{
   if(!["GET","HEAD"].includes(req.method??"GET")){report.blockedRequests.push({method:req.method,url:req.url});res.writeHead(405);res.end();return}
   const url=new URL(req.url??"/","http://localhost")
   if(url.pathname==="/"){
    const mode=url.searchParams.get("mode")==="after"?"after":"before"
    res.writeHead(200,{"content-type":"text/html"})
    res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/'+mode+'.css"></head><body style="margin:0;background:#111"><div id="root" data-synthetic-fixture="true"></div><script type="module" src="/'+mode+'.mjs"></script></body></html>')
   }else if(/^\/(before|after)\.(mjs|css)$/.test(url.pathname)){
    const [mode,ext]=url.pathname.slice(1).split(".");res.writeHead(200,{"content-type":mime["."+ext]});res.end(ext==="mjs"?bundles[mode].script:bundles[mode].css)
   }else if(url.pathname==="/favicon.ico"){res.writeHead(204);res.end()}
   else{const buffer=await asset(activeMode,url.pathname);res.writeHead(200,{"content-type":mime[path.extname(url.pathname)]??"application/octet-stream","cache-control":"no-store"});res.end(buffer)}
  }catch(e){report.errors.push({mode:activeMode,phase:"asset",url:req.url,error:String(e).slice(0,600)});res.writeHead(404);res.end()}
 })
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(45430,"127.0.0.1",resolve)})
 origin="http://127.0.0.1:45430"
 browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--renderer-process-limit=2","--js-flags=--max-old-space-size=512"]})
 report.browser={name:"chromium",version:browser.version(),executable:chromium.executablePath()}
 const originalsRoot="/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/stern-art-layers-v1/originals"
 const originals=[
  ["round-01-family-stars.png","d2cb610670d64b70092f8190897a12dd7085d3056c12502ac75f03037afb5cc8"],
  ["round-02-family-roots.png","802804a9ddacd1e803dbefc5c47a79064c9154b2903d8bdbb29cfefa51b94b8c"],
  ["round-03-memories.png","fe25a47b2efaa47b027eb7782b0805557538a4460e8c42bf5ca721efd58fca0d"],
  ["round-04-brain-challenge.png","ff7087959d0be12001da001fb2c03bf669268793a1c50aae0bce0868464c6bd0"]
 ]
 for(const [file,digest] of originals){
  const bytes=await readFile(path.join(originalsRoot,file));assert.equal(sha(bytes),digest)
  const output=path.join(originalsRoot,file)
  report.originalReferences.push({file:output,sha256:digest,bytes:bytes.length,unchanged:true})
 }
 const projector={width:1920,height:1080}
 const matrix=[
  ...["preview","live"].flatMap(entry=>[1,2,3,4].map(round=>({
    id:entry+"-round-"+round+"-he-projector",entry,round,viewport:projector,reduced:true,paused:true
  }))),
  {id:"live-round-1-pause-resume",entry:"live",round:1,viewport:projector,reduced:false,paused:false,mediaMotion:"no-preference",motionProbe:true},
 ]
 report.reusedRendererQualification={
  source:"5a3a4c0f8e29ae80a13fa10c2d1f5f0bc91fb8f4",
  qa:"19714c98b413c41858447f8d2077eec4293b6abd",
  gallery:"extensions/qa/stern-native-recovery-20261211/index.html",
  notRepeated:["phone typography","EN control","other native family preservation","authored style override"]
 }
 report.entryScope={
  admitted:["ApplicationPreviewStage","TadazzShowView","authoredShowToNativeBundleDraft","actual live pause prop"],
  notRun:["authenticated room transport","public digest loader","Show Preparation","editor persistence","physical device"],
  noModuleStubs:true,noProductEdits:true,noCustomerDataWrites:true
 }
 activeMode="after"
 for(const item of matrix){
  if(!running)throw new Error("Capture deadline reached")
  const {page,context}=await contextPage("after",item.viewport,item.mediaMotion??"reduce")
  const entry={label:"stern-entry-"+item.id,source:afterSha,config:item,failures:[],findings:[]}
  try{
   await page.evaluate(c=>window.sternEntryQA.load(c),item)
   await page.waitForFunction(()=>{
    const e=document.querySelector('[data-testid="tadazz-illustrated-interim"]')
    if(!e)return false
    const r=e.getBoundingClientRect(),c=e.closest(".tz-custom-screen")
    return r.width>100&&r.height>100&&(!c||Number(getComputedStyle(c).opacity)>0.99)
   },undefined,{timeout:10000})
   await settle(page)
   entry.observation=await observe(page)
   const o=entry.observation,n=o.native
   if(n.errors.length)entry.failures.push(...n.errors)
   if(n.route.entry!==(item.entry==="preview"?"ApplicationPreviewStage":"TadazzShowView"))entry.failures.push("Wrong actual entry component")
   if(item.entry==="preview"&&n.committed<1)entry.failures.push("Actual Preview did not commit")
   if(item.entry==="live"&&(o.liveEntry.length!==1||o.liveEntry[0].theme!=="family-mixup"||n.route.liveTheme?.diagnostics?.length))entry.failures.push("Actual live entry/theme was not admitted")
   if(n.transport.connected||n.transport.outgoingEvents.length||n.transport.bufferedEvents.length)entry.failures.push("Read-only fixture attempted live transport")
   if(o.document.scrollWidth>item.viewport.width+1)entry.failures.push("Document horizontal overflow")
   if(o.images.some(i=>!i.complete||i.naturalWidth===0))entry.failures.push("Undecoded native image")
   if(o.illustrated.length!==1||o.illustrated[0].layout!=="full-frame")entry.failures.push("Full-frame authored art missing after actual entry director")
   const foreground="/tadazz-show/stern-interims/round-"+String(item.round).padStart(2,"0")+"-foreground.png"
   if(!o.images.some(i=>new URL(i.src).pathname===foreground&&i.naturalWidth===[1676,1675,1673,1670][item.round-1]))entry.failures.push("Wrong original-derived foreground")
   if(o.scrims.some(s=>s.backgroundImage!=="none"||!["none",""].includes(s.backdropFilter)))entry.failures.push("Native custom-screen scrim covers authored artwork")
   if(o.veils.some(s=>s.display!=="none"))entry.failures.push("Native veil covers authored artwork")
   if(o.backdrops.some(s=>s.opacity!=="1"||s.filter!=="none"))entry.failures.push("Native stage altered authored backplate opacity/filter")
   const titles=o.elements.filter(e=>e.className==="tdz-illustrated-interim__title")
   const subs=o.elements.filter(e=>e.className==="tdz-illustrated-interim__subtitle")
   if(titles.length!==1||subs.length!==1||subs[0].text!==n.route.subtitle)entry.failures.push("Live title/subtitle missing or duplicated")
   for(const e of [...titles,...subs]){
    if(e.textRect.x<e.rect.x-2||e.textRect.right>e.rect.right+2||e.textRect.y<e.rect.y-2||e.textRect.bottom>e.rect.bottom+2)entry.findings.push({kind:"copy-bounds",element:e.className,rect:e.rect,textRect:e.textRect})
   }
   entry.screenshot=await shot(page,entry.label)
   if(item.motionProbe){
    entry.motion=await motionPair(page)
    if(!entry.motion.first.animations.length||!entry.motion.advancedMilliseconds.some(x=>x.delta>20))entry.failures.push("Actual live entry foreground did not advance")
    await page.evaluate(()=>window.sternEntryQA.pause());await page.waitForTimeout(80)
    entry.pausedMotion=await motionPair(page)
    entry.pausedObservation=await observe(page)
    if(!entry.pausedObservation.stageFlags.some(x=>x.paused==="true"))entry.failures.push("Live pause did not propagate to native Stage")
    if(entry.pausedMotion.advancedMilliseconds.some(x=>Math.abs(x.delta)>2))entry.failures.push("Actual live entry foreground continued while paused")
    await page.evaluate(()=>window.sternEntryQA.resume());await page.waitForTimeout(80)
    entry.resumedMotion=await motionPair(page)
    if(!entry.resumedMotion.advancedMilliseconds.some(x=>x.delta>20))entry.failures.push("Actual live entry foreground did not resume")
   }
  }catch(e){entry.exception=true;entry.failures.push(String(e?.stack??e));await shot(page,entry.label+"-error").catch(()=>{})}
  finally{await page.evaluate(()=>window.sternEntryQA?.unmount()).catch(()=>{});await context.close()}
  entry.status=entry.failures.length?"FAIL":entry.findings.length?"CAPTURED_WITH_FINDINGS":"CAPTURED"
  report.cases.push(entry);console.log(JSON.stringify({event:"case",label:entry.label,status:entry.status,failures:entry.failures,findings:entry.findings}))
  if(entry.exception||entry.failures.some(message=>/unavailable|missing after actual|Read-only fixture attempted/.test(message)))break
 }

 const expectedArt=[
  {
    "url": "/tadazz-show/stern-interims/round-01-backplate.png",
    "sha256": "a8f49b9cb9d8d3365403d5d70b34a7f95ded394bbda886a1f4d0b2121ad03ee4"
  },
  {
    "url": "/tadazz-show/stern-interims/round-01-foreground.png",
    "sha256": "3fc4fad2218d542779199c6af8df95df5109287163a6058f1d9a8e2252a28070"
  },
  {
    "url": "/tadazz-show/stern-interims/round-02-backplate.png",
    "sha256": "d0aaf4d0a1cfa1854edcde057ca05a63f1b2a7c4be5b0b7371b6fddb4c8abe5e"
  },
  {
    "url": "/tadazz-show/stern-interims/round-02-foreground.png",
    "sha256": "6eb5a09d209e7ff69dd263ec80faa5d32de36eeadcfc3823484e78245dead267"
  },
  {
    "url": "/tadazz-show/stern-interims/round-03-backplate.png",
    "sha256": "be7e89f4b903f9d6700a10653fbd288940ebc6a73f56aa549e554699c7315820"
  },
  {
    "url": "/tadazz-show/stern-interims/round-03-foreground.png",
    "sha256": "38180d201c53964f42178f55f5f09a018c6f0efb98c3e2fb080a9fe23845e25f"
  },
  {
    "url": "/tadazz-show/stern-interims/round-04-backplate.png",
    "sha256": "325f5f904cde2cfb9272f8d592890f404712e8ea3d43b8df7c4b00f5e33416c4"
  },
  {
    "url": "/tadazz-show/stern-interims/round-04-foreground.png",
    "sha256": "a2ba76774f96eb9dc10c6a0b11a2a96e10c932add213cdd5580244c1c45b4602"
  }
]
 for(const expected of expectedArt)assert(report.assetRequests.some(asset=>asset.url===expected.url&&asset.sha256===expected.sha256),"Exact pinned Stern layer was not served: "+expected.url)
 report.verifiedArt=expectedArt
 for(const mode of ["before","after"]){assert.equal(git(roots[mode],["rev-parse","HEAD"]),shas[mode],"Source HEAD changed during capture");assert.equal(git(roots[mode],["status","--porcelain","--untracked-files=no"]),"","Tracked source changed during capture")}
}catch(e){report.errors.push({phase:"run",error:String(e?.stack??e)});process.exitCode=1}
finally{
 clearTimeout(deadline);await browser?.close().catch(()=>{})
 if(server)await new Promise(resolve=>server.close(resolve))
 report.finishedAt=new Date().toISOString();report.totalPngBytes=totalPngBytes
 report.status=report.errors.length||report.cases.some(c=>c.status!=="CAPTURED")?"CAPTURE_WITH_FINDINGS":"CAPTURED_AWAITING_VISUAL_REVIEW"
 await save("NATIVE_REPORT.json",report)
 console.log(JSON.stringify({event:"finished",status:report.status,cases:report.cases.length,screenshots:report.screenshots.length,errors:report.errors.length,totalPngBytes}))
}
