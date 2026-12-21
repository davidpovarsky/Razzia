import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import http from "node:http"
import crypto from "node:crypto"
import {createRequire} from "node:module"
import {execFileSync} from "node:child_process"
const [mode,source,expectedSha,out,sealedDirectory]=process.argv.slice(2)
assert.equal(mode,"capture")
assert(sealedDirectory,"Exact sealed build directory required")
const git=(args)=>execFileSync("git",args,{cwd:source,encoding:"utf8",timeout:15000,maxBuffer:4*1024*1024}).trim()
const hash=bytes=>crypto.createHash("sha256").update(bytes).digest("hex")
assert.equal(git(["rev-parse","HEAD"]),expectedSha)
assert.equal(git(["status","--porcelain","--untracked-files=no"]),"")
const sealed=JSON.parse(await fs.readFile(path.join(sealedDirectory,"SEALED_BUILD_RECEIPT.json"),"utf8"))
assert.equal(sealed.source,expectedSha);assert.equal(sealed.sourceRoot,source)
for(const file of sealed.receiptFiles)assert.equal(hash(await fs.readFile(path.join(sealedDirectory,file.file))),file.sha256,"Sealed metadata changed: "+file.file)
const beforeInputs=JSON.parse(await fs.readFile(path.join(sealedDirectory,"before-BUILD_INPUTS.json"),"utf8"))
const afterInputs=JSON.parse(await fs.readFile(path.join(sealedDirectory,"after-BUILD_INPUTS.json"),"utf8"))
const beforeMap=new Map(beforeInputs.map(x=>[x.originalKey,x])),afterMap=new Map(afterInputs.map(x=>[x.originalKey,x]))
assert.deepEqual([...beforeMap.keys()],[...afterMap.keys()])
const differences=[...beforeMap].filter(([k,v])=>v.effectiveSourceSha256!==afterMap.get(k).effectiveSourceSha256).map(([k])=>k)
assert.deepEqual(differences,["packages/web/src/features/quizz/components/studio/studio-question-shuffle.css"])
assert.deepEqual(sealed.unknownInputErrors,{before:[],after:[]})
const inputPins=new Map()
for(const row of [...beforeInputs,...afterInputs]){
  if(inputPins.has(row.physicalPath))assert.equal(inputPins.get(row.physicalPath),row.physicalSourceSha256)
  inputPins.set(row.physicalPath,row.physicalSourceSha256)
}
const locale=JSON.parse(await fs.readFile(path.join(sealedDirectory,"EAGER_GLOB_INPUTS.json"),"utf8"))
for(const row of locale.inputs)inputPins.set(row.path,row.sha256)
for(const entry of JSON.parse(await fs.readFile(path.join(sealedDirectory,"TAILWIND_INPUTS.json"),"utf8"))){
  inputPins.set(entry.path,entry.sourceSha256)
  for(const row of entry.dependencies)inputPins.set(row.path,row.sha256)
}
for(const [file,digest] of inputPins)assert.equal(hash(await fs.readFile(file)),digest,"Input changed since native compilation: "+file)
const bundles={}
for(const row of sealed.builds){
  const script=await fs.readFile(path.join(sealedDirectory,row.script)),css=await fs.readFile(path.join(sealedDirectory,row.css))
  assert.equal(hash(script),row.scriptSha256);assert.equal(hash(css),row.cssSha256)
  bundles[row.variant]={script,css}
}
const require=createRequire("/mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f/extensions/package.json")
const {chromium}=require("@playwright/test")
await fs.mkdir(out,{recursive:false})
const save=(name,data)=>fs.writeFile(path.join(out,name),JSON.stringify(data,null,2)+"\n")
const report={scope:"Actual production StudioQuestionImportControls and ShuffleControls with synthetic two-question context; not authenticated Editor acceptance",sources:{before:sealed.baseline,after:expectedSha},sourceRoot:source,sealedBuildDirectory:sealedDirectory,sealedBuildReceiptSha256:hash(await fs.readFile(path.join(sealedDirectory,"SEALED_BUILD_RECEIPT.json"))),builds:sealed.builds,buildInputProof:{keys:beforeInputs.length,effectiveDifferences:differences,unknownInputErrors:sealed.unknownInputErrors,jsByteIdentical:false,rawOutputHashesPreserved:true},newCompile:false,inputHashesReverifiedBeforeBrowser:inputPins.size,cases:[],screenshots:[],errors:[],blocked:[],synthetic:true,customerData:false,physicalDevice:false,independentQuality:false}
const origin="http://127.0.0.1:45430"
let server,browser
const shot=async(page,label)=>{
  const file=label+".png";await page.screenshot({path:path.join(out,file),timeout:6000})
  const bytes=await fs.readFile(path.join(out,file));const item={file,sha256:hash(bytes),bytes:bytes.length}
  report.screenshots.push(item);return item
}
const observe=page=>page.evaluate(()=>{
  const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}}
  const take=e=>{
    const r=rect(e),s=getComputedStyle(e),label=e.querySelector(".studio-question-shuffle-label")??e.querySelector("div>span")
    let textRects=[]
    if(label){const range=document.createRange();range.selectNodeContents(label);textRects=Array.from(range.getClientRects()).map(r=>({x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}))}
    return{testId:e.dataset.testid,text:e.innerText,ariaLabel:e.getAttribute("aria-label"),rect:r,textRects,labelDisplay:label?getComputedStyle(label).display:null,fontFamily:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,lineHeight:s.lineHeight,whiteSpace:s.whiteSpace,color:s.color,background:s.backgroundColor,direction:s.direction,disabled:e.disabled,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth}
  }
  return{sample:window.editorToolbarQA.sample(),viewport:{width:innerWidth,height:innerHeight},document:{width:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth},row:rect(document.querySelector(".studio-question-actions")),buttons:[...document.querySelectorAll(".studio-question-actions button")].map(take),fontsStatus:document.fonts.status,rubikLoaded:document.fonts.check('14px "Rubik Variable"'),menus:[...document.querySelectorAll('[role="menu"]')].map(e=>({text:e.innerText,rect:rect(e),dir:getComputedStyle(e).direction}))}
})
const devices=[
  {id:"narrow-sidebar",width:1365,height:768,panel:235,touch:false},
  {id:"ipad-drawer",width:1024,height:768,panel:320,touch:true},
  {id:"wide-drawer",width:1365,height:768,panel:480,touch:false},
  {id:"phone",width:390,height:844,panel:390,touch:true},
]
try{
  server=http.createServer((req,res)=>{
    const url=new URL(req.url,origin)
    if(req.method!=="GET"){report.blocked.push({method:req.method,url:req.url});res.writeHead(405);res.end();return}
    if(url.pathname==="/"){
      const v=url.searchParams.get("mode")==="before"?"before":"after"
      res.setHeader("content-type","text/html")
      res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/'+v+'.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/'+v+'.mjs"></script></body></html>')
    }else if(/^\/(before|after)\.(mjs|css)$/.test(url.pathname)){
      const [v,ext]=url.pathname.slice(1).split(".");res.setHeader("content-type",ext==="mjs"?"text/javascript":"text/css");res.end(ext==="mjs"?bundles[v].script:bundles[v].css)
    }else if(url.pathname==="/favicon.ico"){res.writeHead(204);res.end()}
    else{report.blocked.push({method:req.method,url:req.url});res.writeHead(404);res.end()}
  })
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(45430,"127.0.0.1",resolve)})
  browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--renderer-process-limit=2","--js-flags=--max-old-space-size=384"]})
  report.browser={name:"Chromium",version:browser.version()}
  for(const variant of ["before","after"]){
    for(const device of devices){
      const context=await browser.newContext({viewport:{width:device.width,height:device.height},hasTouch:device.touch,deviceScaleFactor:1,reducedMotion:"reduce"})
      await context.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url())
        if(request.method()==="GET"&&(url.origin===origin||["data:","blob:"].includes(url.protocol)))return route.continue()
        report.blocked.push({method:request.method(),url:request.url()});return route.abort("blockedbyclient")
      })
      const page=await context.newPage()
      page.on("pageerror",e=>report.errors.push({variant,device:device.id,kind:"pageerror",message:e.message}))
      page.on("console",m=>{if(m.type()==="error")report.errors.push({variant,device:device.id,kind:"console",message:m.text()})})
      try{
        await page.goto(origin+"/?mode="+variant+"&lng=en",{waitUntil:"load",timeout:15000})
        await page.waitForFunction(()=>Boolean(window.editorToolbarQA),undefined,{timeout:10000})
        for(const locale of ["en","he"]){
          await page.evaluate(c=>window.editorToolbarQA.configure(c),{id:device.id,width:device.panel,locale})
          await page.getByTestId("studio-question-library-button").waitFor({state:"visible",timeout:5000})
          await page.evaluate(()=>document.fonts.ready)
          const label=[variant,device.id,locale].join("-"),entry={label,variant,device:device.id,locale,failures:[]}
          entry.observation=await observe(page)
          if(entry.observation.document.width>device.width+1)entry.failures.push("Horizontal document overflow")
          for(const button of entry.observation.buttons){
            if(!button.textRects.length&&button.testId!=="studio-question-more-actions")entry.failures.push(button.testId+": label not painted")
            if(button.textRects.some(r=>r.x<button.rect.x-1||r.right>button.rect.right+1||r.y<button.rect.y-1||r.bottom>button.rect.bottom+1))entry.failures.push(button.testId+": painted label outside button bounds")
            if(variant==="after"&&button.rect.height<43.5)entry.failures.push(button.testId+": target below 44px")
          }
          if(!entry.observation.rubikLoaded)entry.failures.push("Rubik font not ready")
          entry.screenshot=await shot(page,label)
          if(device.id==="narrow-sidebar"){
            const more=page.getByTestId("studio-question-more-actions")
            await more.click()
            const menu=page.getByTestId("studio-question-shuffle-menu-item")
            await menu.waitFor({state:"visible",timeout:4000})
            entry.moreMenu={opened:true,label:await menu.innerText(),rect:await menu.boundingBox(),ordinaryClick:true}
            entry.menuScreenshot=await shot(page,label+"-more-menu")
            await page.keyboard.press("Escape")
            await menu.waitFor({state:"hidden",timeout:4000})
            entry.moreMenu.focusReturned=await more.evaluate(e=>e===document.activeElement)
            const [chooser]=await Promise.all([page.waitForEvent("filechooser",{timeout:4000}),page.getByTestId("studio-question-import-button").click()])
            entry.filePicker={opened:true,multiple:chooser.isMultiple(),accept:await chooser.element().getAttribute("accept"),fileChosen:false,ordinaryClick:true}
          }
          report.cases.push(entry);console.log(JSON.stringify({event:"case",label,failures:entry.failures}))
        }
      }finally{await context.close()}
    }
  }
  for(const [file,digest] of inputPins)assert.equal(hash(await fs.readFile(file)),digest,"Compiled input changed: "+file)
  report.inputHashesReverified=inputPins.size
  report.sourceUnchanged=git(["rev-parse","HEAD"])===expectedSha&&git(["status","--porcelain","--untracked-files=no"])===""
  report.candidateFailures=report.cases.filter(x=>x.variant==="after").flatMap(x=>x.failures.map(f=>({case:x.label,message:f})))
}finally{
  await browser?.close()
  if(server)await new Promise(resolve=>server.close(resolve))
  report.closed=true;await save("REPORT.json",report)
}
console.log(JSON.stringify({cases:report.cases.length,screenshots:report.screenshots.length,errors:report.errors.length,blocked:report.blocked.length,candidateFailures:report.candidateFailures?.length??null,sourceUnchanged:report.sourceUnchanged}))
if(report.errors.length||report.blocked.length||report.candidateFailures?.length)process.exitCode=1
