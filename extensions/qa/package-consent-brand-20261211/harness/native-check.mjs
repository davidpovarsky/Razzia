import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import http from "node:http"
import crypto from "node:crypto"
import {createRequire} from "node:module"
import {fileURLToPath} from "node:url"
import {execFileSync} from "node:child_process"
const [mode,source,expectedSha,out]=process.argv.slice(2)
assert.equal(mode,"capture")
const here=path.dirname(fileURLToPath(import.meta.url))
const base="872f97669a15c5b53248226137b67bca46412812"
const productRel="extensions/src/site/web/studio/StudioPackagePreview.tsx"
const git=(args)=>execFileSync("git",args,{cwd:source,encoding:"utf8",timeout:15000,maxBuffer:4*1024*1024}).trim()
assert.equal(git(["rev-parse","HEAD"]),expectedSha)
assert.equal(git(["status","--porcelain","--untracked-files=no"]),"")
assert.deepEqual(git(["diff","--name-only",base,expectedSha]).split("\n"),[productRel])
await fs.mkdir(out,{recursive:false})
const hash=bytes=>crypto.createHash("sha256").update(bytes).digest("hex")
const require=createRequire("/mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f/extensions/package.json")
const shared="/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm"
const {build,stop}=require("esbuild")
const {chromium,webkit}=require("@playwright/test")
const {compile:compileTailwind}=require(path.join(shared,"@tailwindcss+node@4.3.3/node_modules/@tailwindcss/node/dist/index.js"))
const {Scanner}=require(path.join(shared,"@tailwindcss+oxide@4.3.3/node_modules/@tailwindcss/oxide"))
const sourceText=await fs.readFile(path.join(source,productRel),"utf8")
const baselineText=execFileSync("git",["show",base+":"+productRel],{cwd:source,encoding:"utf8"})
const report={scope:"production StudioPackageSaveConsent with the actual ReferenceCanvas/native controls; synthetic isolated session and inspection; visual scope only",sources:{before:base,after:expectedSha},baselineMethod:"Only product delta is the PackagePage wrapper; before compilation reads exact872 module bytes, all other inputs remain candidate-identical; CSS candidates include both source versions",sourceRoot:source,fixtureSha256:hash(await fs.readFile(path.join(here,"fixture.tsx"))),contextSha256:hash(await fs.readFile(path.join(here,"context.tsx"))),productSources:{before:hash(baselineText),after:hash(sourceText)},builds:[],cases:[],screenshots:[],errors:[],blocked:[],synthetic:true,customerData:false,physicalDevice:false,independentQuality:false}
const save=(name,data)=>fs.writeFile(path.join(out,name),JSON.stringify(data,null,2)+"\n")
await fs.writeFile(path.join(out,"before-product-source.tsx"),baselineText)
await fs.writeFile(path.join(out,"after-product-source.tsx"),sourceText)
const i18nPath=path.join(source,"packages/web/src/i18n.ts"),locales=path.join(source,"packages/web/src/locales")
const modules={},localeInputs=[],inputPins=new Map()
for(const lang of (await fs.readdir(locales,{withFileTypes:true})).filter(x=>x.isDirectory()).map(x=>x.name).sort()){
  for(const f of (await fs.readdir(path.join(locales,lang))).sort()){
    if(f.endsWith(".json")){
      const file=path.join(locales,lang,f),bytes=await fs.readFile(file)
      modules["./locales/"+lang+"/"+f]={default:JSON.parse(bytes.toString("utf8"))}
      localeInputs.push({path:file,sha256:hash(bytes),bytes:bytes.length})
      inputPins.set(file,hash(bytes))
    }
  }
}
const rawI18n=await fs.readFile(i18nPath,"utf8"),glob='import.meta.glob("./locales/*/*.json", { eager: true })'
assert.equal(rawI18n.split(glob).length,2)
await save("EAGER_GLOB_INPUTS.json",{source:i18nPath,sourceSha256:hash(rawI18n),exactReplacement:glob,inputs:localeInputs})
const webCss=path.join(source,"packages/web/src/index.css"),cssByPath=new Map(),tailwindCompilers=[]
for(const relative of ["packages/web/src/index.css","extensions/src/site/themes/native.css"]){
  const file=path.join(source,relative),raw=await fs.readFile(file,"utf8"),dependencies=[]
  const compiler=await compileTailwind(raw,{
    base:path.dirname(file),from:file,onDependency:p=>dependencies.push(p),
    customCssResolver:async(id)=>{
      if(id==="tailwindcss")return path.join(shared,"tailwindcss@4.3.3/node_modules/tailwindcss/index.css")
      if(id.startsWith("tailwindcss/"))return path.join(shared,"tailwindcss@4.3.3/node_modules",id)
      if(id==="tailwindcss-animated")return path.join(shared,"tailwindcss-animated@2.1.0_tailwindcss@4.3.3/node_modules/tailwindcss-animated/src/index.css")
      return undefined
    },
  })
  tailwindCompilers.push({file,raw,compiler,dependencies})
}
const scanner=new Scanner({sources:[{base:source,pattern:"extensions/src/**/*.{ts,tsx,html}",negated:false},{base:source,pattern:"packages/web/src/**/*.{ts,tsx,html}",negated:false},{base:out,pattern:"before-product-source.tsx",negated:false},...tailwindCompilers.flatMap(x=>x.compiler.sources)]})
const candidates=scanner.scan(),tailwindReceipts=[]
for(const entry of tailwindCompilers){
  const css=entry.compiler.build(candidates);cssByPath.set(entry.file,css)
  const dependencies=[]
  for(const file of [...new Set(entry.dependencies)]){const bytes=await fs.readFile(file);dependencies.push({path:file,sha256:hash(bytes),bytes:bytes.length});inputPins.set(file,hash(bytes))}
  inputPins.set(entry.file,hash(entry.raw))
  tailwindReceipts.push({path:entry.file,sourceSha256:hash(entry.raw),compiledSha256:hash(css),compiledBytes:Buffer.byteLength(css),candidates:candidates.length,scannedFiles:scanner.scannedFiles.length,dependencies})
}
await save("TAILWIND_INPUTS.json",tailwindReceipts)
const bundles={}
for(const variant of ["before","after"]){
  const result=await build({
    absWorkingDir:source,entryPoints:[path.join(here,"fixture.tsx")],outfile:path.join(out,variant+".mjs"),
    bundle:true,platform:"browser",format:"esm",target:"es2022",jsx:"automatic",minify:true,metafile:true,
    nodePaths:[path.join(shared,"node_modules"),path.dirname(require.resolve("react"))],
    alias:{"@qa/source":source,"@razzia/extensions":path.join(source,"extensions/src"),"@razzia/web":path.join(source,"packages/web/src"),"@razzia/common":path.join(source,"packages/common/src"),"@razzia/socket":path.join(source,"packages/socket/src")},
    plugins:[{name:"exact-native-source-qa-context-and-eager-glob",setup(b){
      b.onResolve({filter:/(?:^|\/)lib\/session(?:\.ts)?$/},()=>({path:path.join(here,"context.tsx")}))
      b.onLoad({filter:/StudioPackagePreview\.tsx$/},a=>a.path===path.join(source,productRel)?{contents:variant==="before"?baselineText:sourceText,loader:"tsx",resolveDir:path.dirname(a.path)}:undefined)
      b.onLoad({filter:/i18n\.ts$/},a=>a.path===i18nPath?{contents:rawI18n.replace(glob,JSON.stringify(modules)),loader:"ts",resolveDir:path.dirname(a.path)}:undefined)
          b.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
            path: path.resolve(
              a.resolveDir,
              a.path.replace(/^@qa\/source(?=\/)/, source).slice(0, -7),
            ),
            namespace: "inline-css",
          }))
          b.onLoad({ filter: /.*/, namespace: "inline-css" }, async (a) => ({
            contents: cssByPath.get(a.path) ?? (await fs.readFile(a.path, "utf8")),
            loader: "text",
          }))
      b.onLoad({filter:/\.css$/},a=>{
        if(cssByPath.has(a.path))return{contents:cssByPath.get(a.path),loader:"css",resolveDir:path.dirname(a.path)}

      })
    }}],
    loader:{".svg":"dataurl",".png":"dataurl",".webp":"dataurl",".woff":"dataurl",".woff2":"dataurl",".ttf":"dataurl"},
    external:["/fonts/*","/tadazz-show/*"],
    define:{"process.env.NODE_ENV":'"production"'},
    logLevel:"silent",
  })
  // Preserve the raw compiler graph before resolving any input key.
  await save(variant+"-BUILD_METAFILE.json",result.metafile)
  const inputs=[],metadataErrors=[]
  for(const originalKey of Object.keys(result.metafile.inputs)){
    try{
      let physicalKey=originalKey
      const importAttributes=physicalKey.match(/ with \{ type: (?:'json'|"json") \}$/)?.[0]??null
      if(importAttributes)physicalKey=physicalKey.slice(0,-importAttributes.length)
      if(physicalKey.includes(" with {"))throw new Error("Unknown import attributes")
      const namespace=physicalKey.startsWith("inline-css:")?"inline-css":"file"
      if(namespace==="inline-css")physicalKey=physicalKey.slice(11)
      else if(/^[a-z][a-z0-9-]*:/i.test(physicalKey)||physicalKey.startsWith("<"))throw new Error("Unknown virtual namespace")
      const inlineQuery=physicalKey.endsWith(".css?inline")
      if(inlineQuery)physicalKey=physicalKey.slice(0,-7)
      if(physicalKey.includes("?"))throw new Error("Unknown input query")
      const physicalPath=path.resolve(source,physicalKey)
      const projected=variant==="before"&&physicalPath===path.join(source,productRel)
      const physicalBytes=await fs.readFile(physicalPath)
      const effectiveBytes=projected?Buffer.from(baselineText):physicalBytes
      const transformedCss=namespace==="inline-css"?(cssByPath.get(physicalPath)??physicalBytes.toString("utf8")):cssByPath.get(physicalPath)
      inputs.push({originalKey,namespace,importAttributes,inlineQuery,physicalPath,role:physicalPath.startsWith(here)?"qa-fixture":physicalPath.startsWith(source)?"product":"dependency",physicalSourceSha256:hash(physicalBytes),effectiveSourceSha256:hash(effectiveBytes),bytes:effectiveBytes.length,buildSourceRevision:variant==="before"?base:expectedSha,exactGitSource:projected,transformedCssSha256:transformedCss===undefined?null:hash(transformedCss)})
      inputPins.set(physicalPath,hash(physicalBytes))
    }catch(error){metadataErrors.push({originalKey,error:String(error)})}
  }
  await save(variant+"-BUILD_INPUTS.json",inputs)
  await save(variant+"-METADATA_ERRORS.json",metadataErrors)
  if(metadataErrors.length)throw new Error("All metafile keys were checked before browser startup; "+metadataErrors.length+" unresolved inputs; see "+variant+"-METADATA_ERRORS.json")
  bundles[variant]={script:await fs.readFile(path.join(out,variant+".mjs")),css:await fs.readFile(path.join(out,variant+".css"))}
  const item={variant,inputs:inputs.length,jsSha256:hash(bundles[variant].script),jsBytes:bundles[variant].script.length,cssSha256:hash(bundles[variant].css),cssBytes:bundles[variant].css.length}
  report.builds.push(item);console.log(JSON.stringify({event:"compiled",...item}))
}
const beforeInputs=JSON.parse(await fs.readFile(path.join(out,"before-BUILD_INPUTS.json"),"utf8")),afterInputs=JSON.parse(await fs.readFile(path.join(out,"after-BUILD_INPUTS.json"),"utf8"))
const beforeMap=new Map(beforeInputs.map(x=>[x.originalKey,x])),afterMap=new Map(afterInputs.map(x=>[x.originalKey,x]))
assert.deepEqual([...beforeMap.keys()],[...afterMap.keys()])
const effectiveInputDifferences=[...beforeMap].filter(([k,v])=>v.effectiveSourceSha256!==afterMap.get(k).effectiveSourceSha256).map(([k])=>k)
assert.deepEqual(effectiveInputDifferences,[productRel])
report.buildInputProof={keys:beforeInputs.length,effectiveInputDifferences,jsByteIdentical:report.builds[0].jsSha256===report.builds[1].jsSha256,rawOutputHashesPreserved:true}
await stop()

const origins={before:"http://127.0.0.1:45430",after:"http://127.0.0.1:45431"}
const requests=[],servers=[],findings=[]
let browser
const writeReport=()=>save("REPORT.json",{...report,requests,findings,sourceUnchanged:git(["rev-parse","HEAD"])===expectedSha,limits:"Actual StudioPackageSaveConsent/ReferenceCanvas/native Card and controls; synthetic isolated session and GET inspection only. Null-inspection state is component-only, not expired-route/auth admission; no empty/malformed-ID admission is tested. No auth, approval/save/install, physical-device or production acceptance."})
for(const variant of ["before","after"]){
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,origins[variant]);requests.push({variant,method:req.method,path:url.pathname})
  const end=(code,type,bytes)=>{res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store"});res.end(bytes)}
  if(req.method!=="GET")return end(405,"text/plain","No writes in visual fixture")
  if(url.pathname==="/fixture.mjs")return end(200,"text/javascript",bundles[variant].script)
  if(url.pathname==="/fixture.css")return end(200,"text/css",bundles[variant].css)
  if(url.pathname==="/favicon.ico")return end(204,"text/plain","")
  if(url.pathname.startsWith("/api/packages/save-consents/")){
   const requestId=url.pathname.split("/").pop()
   const he=requestId.includes("_he_")
   return end(200,"application/json",JSON.stringify({
    requestId,uploadId:"design_consent_visual_upload_01",revision:2,
    sourceDigest:"a".repeat(64),buildDigest:"b".repeat(64),
    title:he?"חבילת צוות להתאמה אישית — כותרת ארוכה לבדיקת קריאות וגלישת טקסט במסך קטן":"Staff customization package — a long title for layout review",
    contents:[{id:"staff-question-bank-with-personalization",kind:"game"},{id:"staff-party-original",kind:"sandboxed-react-theme"}],
    reviewed:true,canInstall:true,expiresAt:new Date(Date.now()+900000).toISOString(),outcome:null
   }))
  }
  if(url.pathname.startsWith("/tadazz-design-reference/")){
   const rel=url.pathname.slice("/tadazz-design-reference/".length)
   const candidate=path.resolve(here,"../sealed-site-assets-4eb7",rel)
   const basePath=path.resolve(here,"../sealed-site-assets-4eb7")+path.sep
   if(!candidate.startsWith(basePath))return end(404,"text/plain","Not found")
   try{const bytes=await fs.readFile(candidate);return end(200,candidate.endsWith(".webp")?"image/webp":candidate.endsWith(".png")?"image/png":candidate.endsWith(".woff2")?"font/woff2":"application/octet-stream",bytes)}catch{return end(404,"text/plain","Not found")}
  }
  if(url.pathname.startsWith("/studio/package-save-consent/")){
   const id=url.pathname.split("/").pop(),locale=id.includes("_he_")?"he":"en",state=id.includes("_expired_")?"expired":"ready"
   return end(200,"text/html",'<!doctype html><html lang="'+locale+'" dir="'+(locale==="he"?"rtl":"ltr")+'" data-qa-locale="'+locale+'" data-qa-state="'+state+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>html,body,#root{margin:0;width:100%;min-height:100%}</style><title>QA native Studio consent branding</title></head><body><div id="root"></div><script type="module" src="/fixture.mjs"></script></body></html>')
  }
  return end(404,"text/plain","No fixture route")
 })
 await new Promise(resolve=>server.listen(new URL(origins[variant]).port,"127.0.0.1",resolve));servers.push(server)
}
await save("RUNTIME_ENDPOINTS.json",origins)
const settleImages=page=>page.evaluate(async()=>{
 const images=[]
 const walk=root=>{for(const e of root.querySelectorAll("*")){if(e.tagName==="IMG")images.push(e);if(e.shadowRoot)walk(e.shadowRoot)}}
 walk(document)
 const decoded=Promise.allSettled(images.map(img=>img.decode()))
 const result=await Promise.race([decoded.then(()=>"settled"),new Promise(resolve=>setTimeout(()=>resolve("timeout"),4500))])
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
 return {result,images:images.map(img=>({src:img.currentSrc||img.src,complete:img.complete,naturalWidth:img.naturalWidth}))}
})
const observe=page=>page.evaluate(()=>{
 const roots=[document];const all=[]
 for(let i=0;i<roots.length;i++)for(const el of roots[i].querySelectorAll("*")){all.push(el);if(el.shadowRoot)roots.push(el.shadowRoot)}
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"}
 const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}}
 return {viewport:{width:innerWidth,height:innerHeight},document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,scrollY},
  elements:all.filter(e=>e.matches("h1,h2,h3,p,li,button,a,img,[role='status'],[role='alert']")&&visible(e)).map(e=>{const s=getComputedStyle(e);return{tag:e.tagName,text:e.textContent?.slice(0,240),testId:e.getAttribute("data-testid"),rect:rect(e),font:s.font,color:s.color,background:s.backgroundColor,textShadow:s.textShadow,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,disabled:e.disabled??null,href:e.getAttribute("href"),complete:e.tagName==="IMG"?e.complete:null,naturalWidth:e.tagName==="IMG"?e.naturalWidth:null}}),
  mainCount:all.filter(e=>e.tagName==="MAIN"&&visible(e)).length,shadowRoots:roots.length-1}
})
const shot=async(page,label)=>{const file=label+".png";await page.screenshot({path:path.join(out,file),timeout:7000});const bytes=await fs.readFile(path.join(out,file));report.screenshots.push({file,sha256:hash(bytes),bytes:bytes.length});return file}
const scenarios=[
 {engine:"chromium",locale:"en",state:"ready",width:1365,height:768},
 {engine:"chromium",locale:"he",state:"ready",width:390,height:844},
 {engine:"chromium",locale:"he",state:"expired",width:390,height:844},
 {engine:"webkit",locale:"he",state:"ready",width:820,height:1180},
]
try{
 for(const engine of ["chromium","webkit"]){
  browser=await ({chromium,webkit})[engine].launch({headless:true,...(engine==="chromium"?{args:["--no-sandbox","--disable-dev-shm-usage"]}:{})})
  for(const scenario of scenarios.filter(s=>s.engine===engine))for(const variant of ["before","after"]){
   const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height},deviceScaleFactor:1,reducedMotion:"reduce"})
   await context.route("**/*",route=>{
    const req=route.request(),url=new URL(req.url())
    if(req.method()==="GET"&&url.origin===origins[variant])return route.continue()
    if(["data:","blob:"].includes(url.protocol))return route.continue()
    report.blocked.push({variant,url:req.url(),method:req.method()});return route.abort("blockedbyclient")
   })
   const page=await context.newPage();page.on("pageerror",e=>report.errors.push({variant,scenario,text:e.message}))
   page.on("console",msg=>{if(msg.type()==="error")report.errors.push({variant,scenario,text:msg.text()})})
   const id="design_"+scenario.locale+"_"+scenario.state+"_consent_case01"
   await page.goto(origins[variant]+"/studio/package-save-consent/"+id)
   await page.getByTestId("package-save-consent").waitFor({state:"visible",timeout:12000})
   if(scenario.state==="ready")await page.getByTestId("package-save-title").waitFor({state:"visible",timeout:7000})
   await page.evaluate(()=>document.fonts.ready)
   const imageSettle=await settleImages(page)
   if(imageSettle.result!=="settled"||imageSettle.images.some(i=>!i.complete||!i.naturalWidth))findings.push({variant,...scenario,type:"image-did-not-settle",imageSettle})
   const observation=await observe(page),label=variant+"-"+scenario.engine+"-"+scenario.locale+"-"+scenario.width+"-"+scenario.state
   const screenshots=[await shot(page,label)]
   if(variant==="after"){
    if(observation.document.width>scenario.width+2)findings.push({label,type:"horizontal-overflow",observation})
    const logo=observation.elements.find(e=>e.tag==="IMG")
    if(!logo?.complete||!logo.naturalWidth)findings.push({label,type:"brand-logo-not-loaded"})
    if(observation.mainCount!==1)findings.push({label,type:"main-landmark-count",count:observation.mainCount})
    for(const e of observation.elements.filter(e=>["H1","H2","P","LI","BUTTON","A"].includes(e.tag))){
     if(e.rect.x < -2 || e.rect.right>scenario.width+2)findings.push({label,type:"visible-content-outside-viewport",element:e})
    }
   }
   let scrollProof=null
   if(observation.document.height>scenario.height+1){
    await page.mouse.move(scenario.width-14,scenario.height-40);await page.mouse.wheel(0,2000)
    let changed=true
    await page.waitForFunction(before=>scrollY>before,observation.document.scrollY,{timeout:1500}).catch(()=>{changed=false})
    const wheelSettle=await page.evaluate(()=>new Promise(resolve=>{
      let previous=scrollY,stable=0;const start=performance.now()
      const next=()=>{const y=scrollY;stable=Math.abs(y-previous)<.1?stable+1:0;previous=y
       if(stable>=3||performance.now()-start>1000)return resolve({stable:stable>=3,scrollY:y})
       requestAnimationFrame(next)}
      requestAnimationFrame(next)
    }))
    const after=await observe(page);screenshots.push(await shot(page,label+"-scrolled"));scrollProof={before:observation.document.scrollY,after:after.document.scrollY,changed,wheelSettle,observation:after}
    if(!wheelSettle.stable)findings.push({label,type:"ordinary-wheel-did-not-settle",wheelSettle})
    if(after.document.scrollY<=observation.document.scrollY)findings.push({label,type:"ordinary-wheel-did-not-scroll"})
   }
   if(variant==="after"&&scenario.locale==="en"){
    await page.keyboard.press("Tab");screenshots.push(await shot(page,label+"-keyboard-focus"))
   }
   report.cases.push({variant,...scenario,screenshots,observation,imageSettle,scrollProof});await writeReport();await context.close()
  }
  await browser.close();browser=null
 }
 for(const [file,digest] of inputPins)assert.equal(hash(await fs.readFile(file)),digest,"Pinned input changed: "+file)
 assert.equal(git(["rev-parse","HEAD"]),expectedSha)
}finally{
 await browser?.close()
 for(const server of servers)await new Promise(resolve=>server.close(resolve))
 report.noApprovalOrInstallWrites=requests.every(r=>r.method==="GET")
 await writeReport()
}
console.log(JSON.stringify({cases:report.cases.length,images:report.screenshots.length,findings:findings.length,errors:report.errors.length,blocked:report.blocked.length,noWrites:report.noApprovalOrInstallWrites}))
if(findings.length||report.errors.length||report.blocked.length||!report.noApprovalOrInstallWrites)process.exitCode=1
