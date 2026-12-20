import React, {useLayoutEffect, useRef} from "react";
import {ThemeStage, QuestionTitle, AnswerCard, AnswerBadge, AnswerContent, AnswerButton, SubmitButton, ThemeMedia, StoryTieChoices, type ThemeSDK} from "@tadazz/theme-sdk";
import "./style.css";
import {Watch} from "./Watch";
import {AtelierStory} from "./AtelierStory";

function FitCaption({text}:{text:string}) {
 const ref=useRef<HTMLSpanElement>(null);
 useLayoutEffect(()=>{
  const el=ref.current, box=el?.parentElement;if(!el||!box)return;
  const fit=()=>{
   const w=box.clientWidth,h=box.clientHeight;
   if(!w||!h)return;
   let low=0, high=h;
   for(let i=0;i<11;i++){
    const mid=(low+high)/2;
    el.style.fontSize=mid+"px";
    if(el.scrollWidth<=w-1&&el.scrollHeight<=h-1&&el.offsetHeight<=h-1)low=mid;else high=mid;
   }
   el.style.fontSize=low+"px";
  };
  fit();
  const observer=new ResizeObserver(fit);
  observer.observe(box);
  return ()=>{observer.disconnect()};
 },[text]);
 return <span ref={ref}>{text}</span>;
}



function useAnswerFit(grid:React.RefObject<HTMLElement|null>,key:string) {
 useLayoutEffect(()=>{
  const root=grid.current
  if(!root)return
  const labels=Array.from(root.querySelectorAll<HTMLElement>(".answer-footer .caption > span"))
  if(!labels.length)return
  const boxes=labels.map(el=>el.parentElement!)
  const apply=(n:number)=>{for(const el of labels)el.style.fontSize=n+"px"}
  const fit=()=>{
    const bounds=boxes.map(b=>[b.clientWidth-2,b.clientHeight-2])
    if(bounds.some(([w,h])=>w<=0||h<=0))return
    let low=0,high=Math.min(...bounds.map(b=>b[1]))+1
    while(high-low>1){
      const mid=Math.floor((low+high)/2)
      apply(mid)
      if(labels.every((el,i)=>el.scrollWidth<=Math.min(el.clientWidth,bounds[i][0])&&Math.max(el.scrollHeight,el.offsetHeight)<=bounds[i][1]))low=mid
      else high=mid
    }
    apply(Math.max(low,1))
  }
  fit()
  const obs=new ResizeObserver(fit)
  boxes.forEach(b=>obs.observe(b))
  const fonts=root.ownerDocument.fonts
  fonts?.addEventListener("loadingdone",fit)
  return ()=>{obs.disconnect();fonts?.removeEventListener("loadingdone",fit)}
 },[key])
}
function publicName(value:string){
 const clean=value.trim().replace(/[\u202a-\u202e\u2066-\u2069]/g,"")
 const match=/^caller[_ -]?(\d{4})$/i.exec(clean)
 if(match)return "••• "+match[1]
 if(!clean)return "Participant"
 const digits=clean.replace(/\D/g,"")
 if(digits.length>=4)return "••• "+digits.slice(-4)
 return clean
}
function FitName({text}:{text:string}){
 const ref=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
 const el=ref.current, box=el?.parentElement
 if(!el||!box)return
 const fit=()=>{
 const w=box.clientWidth,h=box.clientHeight
 if(!w||!h)return
 let lo=0,hi=Math.min(w*.22,h*.88,el.closest(".dense")?Math.min(h*.86,w*(text.length<10 ? .22 : .135)):Infinity)
 for(let n=0;n<10;n++){
 const mid=(lo+hi)/2
 el.style.fontSize=mid+"px"
 el.style.whiteSpace=text.length<10?"nowrap":"normal"
 if(el.scrollWidth<=w&&el.offsetHeight<=h)lo=mid;else hi=mid
 }
 el.style.fontSize=lo+"px"
 }
 fit()
 const observer=new ResizeObserver(fit);observer.observe(box)
 return ()=>observer.disconnect()
 },[text])
 return <span ref={ref}>{text}</span>
}
function JoinPanel({s}:{s:ThemeSDK["snapshot"]}){
 const order=useRef(new Map<string,number>())
 const pending=useRef(new Set<string>())
 const serial=useRef(0)
 const [page,setPage]=React.useState(0)
 const [fresh,setFresh]=React.useState<string[]>([])
 const active=new Map<string,string>()
 for(const p of s.roster||[])if(p.connected)active.set(p.id,publicName(p.label))
 const ids=Array.from(active.keys())
 ids.sort((a,b)=>(order.current.get(a)??Infinity)-(order.current.get(b)??Infinity))
 const count=ids.length
 const longest=ids.reduce((n,id)=>Math.max(n,active.get(id)!.length),0)
 const cols=count<=6?1:count<=16?2:longest<=9&&count>27?4:longest<=14?3:2
 const maxRows=cols===4?10:cols===3?12:longest>22?15:18
 const size=cols*maxRows
 const pages=Math.max(1,Math.ceil(count/size))
 const index=Math.min(page,pages-1)
 const visible=ids.slice(index*size,(index+1)*size)
 const rows=Math.max(1,Math.ceil(visible.length/cols))
 const key=JSON.stringify(ids)
 const [priority,setPriority]=React.useState(-1)
 useLayoutEffect(()=>{
   const seen=order.current,queue=pending.current
   for(const id of seen.keys())if(!active.has(id)){seen.delete(id);queue.delete(id)}
   for(const id of ids)if(!seen.has(id)){
     seen.set(id,++serial.current)
     queue.add(id)
   }
   const added=visible.filter(id=>queue.delete(id))
   setFresh(old=>[...old.filter(id=>visible.includes(id)&&!added.includes(id)),...added])
   const next=ids.findIndex(id=>queue.has(id))
   setPriority(next<0?-1:Math.floor(next/size))
   if(page!==index)setPage(index)
 },[key,index,size])
 useLayoutEffect(()=>{
   if(!fresh.length)return
   const timeout=setTimeout(()=>setFresh([]),1150)
   return ()=>clearTimeout(timeout)
 },[fresh])
 useLayoutEffect(()=>{
   if(pages<2||s.paused)return
   const timer=setTimeout(()=>setPage(priority>=0?priority:(index+1)%pages),priority>=0?1650:6400)
   return ()=>clearTimeout(timer)
 },[pages,index,priority,s.paused])
 const phone=(s.joinPhoneNumber||"—").replace(/^\+44\s?(\d{2})(\d{4})(\d{4})$/,"0$1 $2 $3").replace(/^\+972\s?(\d{2})(\d{3})(\d{4})$/,"0$1 $2 $3")
 return <div className="atelier-join">
 <div className="aj-call">1. Call this number</div>
 <div className="aj-phone" dir="ltr"><FitCaption text={phone}/></div>
 <div className="aj-enter">2. Enter the room PIN</div>
 <div className="aj-pin" dir="ltr"><FitCaption text={String(s.joinCode||"—")}/></div>
 <div className="aj-stay">3. Stay on the line</div>
 <div className="aj-count">{count} {count===1?"player":"players"} connected</div>
 <div key={index} className={"aj-list"+(cols===1?" single":count>16?" dense":"")} style={{gridTemplateColumns:"repeat("+cols+",minmax(0,1fr))",gridTemplateRows:"repeat("+rows+",minmax(0,1fr))"}}>
 {visible.map(id=><div key={id} className={"aj-person"+(active.get(id)!.startsWith("•••")?" suffix":"")+(fresh.includes(id)?" arriving":"")}><i/><div dir="auto"><FitName text={active.get(id)!}/></div></div>)}
 </div>
 {pages>1&&<div className="aj-page">{index+1} / {pages}</div>}
 </div>
}

function PresenterStroke({name,art}:{name:string;art:string}){
 const label=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
  const el=label.current,box=el?.parentElement
  if(!el||!box)return
  const fit=()=>{
   el.style.fontSize=""
   const height=box.clientHeight
   const width=box.clientWidth-2*parseFloat(getComputedStyle(box).paddingInlineStart)
   if(!height||width<=0||el.scrollHeight<=height&&el.scrollWidth<=width+1)return
   let low=0,high=parseFloat(getComputedStyle(el).fontSize)
   for(let i=0;i<11;i++){
    const size=(low+high)/2
    el.style.fontSize=size+"px"
    if(el.scrollHeight<=height&&el.scrollWidth<=width+1)low=size
    else high=size
   }
   el.style.fontSize=low+"px"
  }
  fit()
  const observer=new ResizeObserver(fit)
  observer.observe(box)
  return ()=>observer.disconnect()
 },[name])
 return <div className="slt-intro" data-studio-element="subtitle" style={{backgroundImage:"url("+art+")"}}><span dir="auto" ref={label}>{name}</span></div>
}
const presenters=["The Big Pitch","Snack Attack","The Big Reveal"];
const roles=["Character","Crisis","Helper","Tool","Ending"];

function percentages(v:number[]){const total=v.reduce((a,b)=>a+b,0); if(!total)return v.map(()=>0);return v.map(n=>Math.round(1000*n/total)/10);}
export default function Stage({snapshot:s,asset,submitAnswer}:ThemeSDK){
 const path=(n:string)=>asset(`shared/${n}.webp`);
 const paper={backgroundImage:`url(${path("canvas-texture")})`};
 const phase=s.phase
 const rawTitle=s.cardTitle||s.title||""
 // The platform also projects SHOW_START as opening. Only the authored
 // film is an opening here. Preserve a committed round slate through setup.
 const film=phase==="opening"&&s.cardKind!=="start"&&s.media?.type==="video"
 const room=JSON.stringify([s.roomId,s.role])
 const started=useRef("")
 // Connecting and WAIT can also be projected as the lobby phase.
 const initialLobby=phase==="lobby"&&(!s.cardKind||s.cardKind==="lobby")&&!s.scene?.preset&&started.current!==room
 const transientLobby=phase==="lobby"&&!initialLobby
 useLayoutEffect(()=>{
   if(started.current!==room)started.current=""
   if(phase!=="lobby"&&s.cardKind!=="wait")started.current=room
 },[room,phase,s.cardKind])
 const setup=transientLobby||s.scene?.preset==="phone-instructions"||s.cardKind==="start"||s.cardKind==="prepared"||s.cardKind==="wait"||(phase==="opening"&&!film)
 const slate=useRef<{scope:string;title:string;round:number;name?:string}|null>(null)
 const legacyRound=rawTitle.match(/^round\s+([1-4])\b/i)
 const liveRound=phase==="interlude"&&(s.cardKind==="transition"||!s.cardKind)
   ? s.scene?.round??(legacyRound?Number(legacyRound[1]):null)
   : null
 useLayoutEffect(()=>{
   if(liveRound!==null)slate.current={scope:room,title:rawTitle,round:liveRound,name:s.scene?.description}
   else if(!setup||slate.current?.scope!==room)slate.current=null
 },[room,liveRound,rawTitle,setup,s.scene?.description])
 const retained=setup&&slate.current?.scope===room?slate.current:null
 const title=setup?retained?.title??"":rawTitle
 const roundNumber=setup?retained?.round??null:liveRound
 const roundSubtitle=(setup?retained?.name:s.scene?.description)?.trim()
 const recapName=/^(Masterpiece [1-3]|Gallery of masterpieces)\b/i
 const recapSlot=s.cardKind==="answerRecap" || (phase==="interlude" && recapName.test(title))
 const storySlot=s.scene?.preset==="story-assembly"||s.scene?.preset==="story-live"
 const reading=phase==="question" && s.role!=="player"
 const scope=JSON.stringify([s.roomId,s.role])
 const lastResult=useRef<{scope:string;number:number}|null>(null)
 const request=JSON.stringify([scope,s.questionId,s.questionNumber,s.question])
 const [accepted,accept]=React.useState("")
 const boundary=lastResult.current
 // A provisional next-round question may arrive before the timeline recap.
 // Only delay an out-of-order read, never a vote, recap or explicit round card.
 const provisional=reading&&boundary?.scope===scope&&accepted!==request
 useLayoutEffect(()=>{
   if(phase==="results"&&s.questionNumber&&s.questionNumber%5===0){
     lastResult.current={scope,number:s.questionNumber}
     accept("")
   }else if(provisional){
     const timer=setTimeout(()=>accept(request),360)
     return ()=>clearTimeout(timer)
   }else if(s.cardKind!=="prepared"&&s.cardKind!=="wait"&&phase!=="voteLocked"){
     lastResult.current=null
   }
 },[scope,phase,s.cardKind,s.questionNumber,provisional,request])
 const bridge=(setup&&!retained)||provisional

 const answers=s.answers||[];const result=phase==="results";const player=s.role==="player";const voting=phase==="voting";
 const questionPhase=!setup&&!bridge&&!recapSlot&&!storySlot&&["question","answerCards","voting","voteLocked","results"].includes(phase)&&(phase==="question"||phase==="answerCards"||answers.length>0);
 const hud=useRef<HTMLElement>(null)
 const grid=useRef<HTMLElement>(null)
 
 const questionKey=JSON.stringify([s.roomId,s.questionNumber,s.question])
 const entering=phase==="answerCards"||voting
 const missing=answers.some(a=>(a.display==="both"||a.display==="image")&&!a.image)
 useAnswerFit(grid,JSON.stringify([questionKey,phase,questionPhase,s.revealStage,player,answers.map(a=>[a.id,a.label,a.display,!!a.image])]))
 const images=answers.map(a=>a.image).join("|")
 useLayoutEffect(()=>{
   const header=hud.current, panel=grid.current
   if(!questionPhase||!header||!panel){return}
   if(phase==="question"){
     
     header.classList.add("placing")
     panel.removeAttribute("data-entered")
     return
   }
   if(voting){panel.setAttribute("data-entered","true");return}
   if(!entering||!answers.length||panel.hasAttribute("data-entered"))return
   let disposed=false
   const show=()=>{if(!disposed)panel.setAttribute("data-entered","true")}
   const titleDone=Promise.all(header.getAnimations().map(a=>a.finished.catch(()=>{})))
   const photos=Array.from(panel.querySelectorAll("img")).map(img=>img.decode().catch(()=>{}))
   const ready=Promise.all([titleDone,...photos])
   if(!missing)ready.then(show)
   // Keep text choices usable even if an image cannot be delivered.
   const fallback=setTimeout(()=>{titleDone.then(show)},1800)
   return ()=>{disposed=true;clearTimeout(fallback)}
 },[questionKey,phase,questionPhase,missing,images,answers.length])
 const votesKnown=answers.every(a=>typeof a.votes==="number");const votes=answers.map(a=>a.votes??0);const pct=votesKnown?percentages(votes):answers.map(a=>a.percent??0);
 const counts=votesKnown?votes:pct;const max=Math.max(0,...counts);const leaders=counts.map((p,i)=>p===max&&max>0?i:-1).filter(i=>i>=0);
 const picture=answers.some(a=>a.image&&a.display!=="text"); const media=Boolean(s.questionImage||s.media)&&!picture;
 const joining=initialLobby&&!setup&&!bridge
 const rec=setup||joining||bridge?undefined:s.answerRecap
 const recapTitle=recapName.test(title)?title:recapName.test(rec?.title||"")?rec!.title:""
 const all=rec?.items||[];const grand=!!rec&&/gallery of masterpieces/i.test(rec.title||title);
 const how=/how to play/i.test(title);const isRound=roundNumber!==null;const closing=phase==="closing";const lobby=joining; const sceneMedia=!setup&&Boolean(s.media)&&!questionPhase&&s.media?.type!=="audio";
 const storyMixer=s.scene?.preset==="story-assembly";const storyReveal=s.scene?.preset==="story-live";
 const background=closing?"closed":bridge||recapSlot?"gallery-wall":sceneMedia&&phase==="opening"?"closed":sceneMedia&&s.cardKind==="media"?"last-frame":questionPhase||storyMixer||storyReveal||phase==="question"||rec||phase==="leaderboard"?"gallery-wall":lobby?"join":how?"how":isRound?"round":"gallery-wall";
 const art=(name:string,cls:string)=> <img data-studio-element={cls==="backdrop"?"background":undefined} className={cls} alt="" draggable={false} src={path(name)}/>;

 function renderPicture({answer,index}:{answer:(typeof answers)[number],index:number}){
  const has=Boolean(answer.image)&&answer.display!=="text";
  const showResult=result&&s.revealStage!=="pending";
  const winning=showResult&&leaders.includes(index);
  const children=<><AnswerBadge answerId={answer.id} className="number answer-corner-badge"/>{picture&&<div className="portrait" style={{backgroundImage:"url("+path("portrait-frame")+")"}}><AnswerContent answerId={answer.id} className="answer-figure">{has?<img style={{filter:"url(#atelier-detail)"}} className="photo" src={answer.image} alt={answer.alt||answer.label}/>:<div className="no-photo"/>}</AnswerContent></div>}<div className="answer-footer" style={{...paper,position:"relative",isolation:"isolate",overflow:"hidden"}}>{showResult&&<div aria-hidden="true" key={"ink"+questionKey+":"+pct[index]} className="ink-meter" style={{width:Math.max(0,Math.min(100,pct[index]||0))+"%"}}/>}<AnswerContent answerId={answer.id} className="caption"><span>{answer.label}</span></AnswerContent>{showResult&&<span className="percentage" aria-label={pct[index]+" percent"}>{pct[index]}%</span>}</div></>;
  const cls="answer-card"+(winning?" lead":"")+(showResult?" revealed-card":"");
  return player&&voting?<AnswerButton answerId={answer.id} className={cls} onClick={s.questionType==="multi"?undefined:()=>submitAnswer([answer.id])}>{children}</AnswerButton>:<AnswerCard answerId={answer.id} className={cls}>{children}</AnswerCard>;
 }
 function renderStoryCard({item,index}:{item:any,index:number}){const winners=item?.winningOptions||[];return <article className={`story-card ${winners.length?"chosen":"empty"}`} style={{animationDelay:`${index*140}ms`}}>{!grand&&<div className="slt-paint">{roles[item?.questionNumber?(item.questionNumber-1)%5:index]}</div>}<div className="story-photo" style={{backgroundImage:`url(${path("portrait-frame")})`}}>{winners.length===1&&winners[0].imageUrl?<img style={{filter:"url(#atelier-detail)"}} src={winners[0].imageUrl} alt={winners[0].alt||winners[0].label}/>:winners.length>1?<div className="shared-choice">{winners.map((o:any)=><img key={o.answerIndex} src={o.imageUrl} alt={o.alt||o.label}/>)}</div>:<div className="story-label">{winners.length===1?winners[0].label:"No votes"}</div>}</div><div className="story-caption" style={paper}>{grand&&<span>{roles[index%5]}</span>}<strong>{winners.length?winners.map((o:any)=>o.label).join(" / "):""}</strong></div></article>}
 const groups=Array.from({length:Math.ceil(all.length/5)},(_,i)=>all.slice(i*5,i*5+5));
 const gallery=useRef<HTMLElement>(null)
 const captionKey=JSON.stringify(all.map(item=>item.winningOptions?.map(o=>o.label)))
 useLayoutEffect(()=>{
  const el=gallery.current
  if(!el)return
  const labels=Array.from(el.querySelectorAll<HTMLElement>(".story-caption strong"))
  const fit=()=>{
   const w=el.clientWidth
   if(!w)return
   const cap=el.clientHeight*.30-w*.009
   const padding=w*.017
   let font=w*.01715
   for(let i=0;i<24;i++){
    el.style.setProperty("--recap-font",font+"px")
    const h=Math.max(0,...labels.map(label=>label.offsetHeight))
    if(h+padding<=cap||i===23){
     el.style.setProperty("--recap-height",Math.min(cap,Math.max(w*.054,h+padding))+"px")
     break
    }
    font*=.95
   }
  }
  fit()
  const obs=new ResizeObserver(fit)
  obs.observe(el)
  const fonts=el.ownerDocument.fonts
  fonts?.addEventListener("loadingdone",fit)
  return ()=>{obs.disconnect();fonts?.removeEventListener("loadingdone",fit)}
 },[captionKey,grand,recapTitle])
 const stable=useRef<{room:string;view:React.ReactElement}|null>(null)
 const pending=bridge||(recapSlot&&!rec?.items?.length)
 const stage=useRef<HTMLElement>(null)
 const still=useRef<{scope:string;node:HTMLElement}|null>(null)
 const outlet=useRef<HTMLDivElement>(null)
 const view=<ThemeStage className="atelier-shell" background={false}><main ref={stage} className={`stage ${s.reducedMotion?"no-motion":""} ${questionPhase?"qstage":""} ${picture?"pictures":"text-answers"} ${result?"results":""} ${rec?"story-stage":""}`} data-theme-layout="office-plot-twist-atelier" data-atelier-intro={joining?"join":how?"how":undefined} data-phase={phase} data-still={s.paused||undefined}>
 {art(background,"backdrop")}
 <div aria-hidden="true" style={{position:"absolute",width:1,height:1,opacity:0,overflow:"hidden",pointerEvents:"none"}}>{["closed","gallery-wall","last-frame","join","how","round"].map(n=><img key={n} width="1" height="1" alt="" src={path(n)}/>)}</div>
 {background==="join"&&!player&&!s.reducedMotion&&<div className="aj-air" aria-hidden="true">
 {art("join","silk")}<i className="sun"/><i className="rim"/><i className="rails"/><i className="glint"/>
 </div>}
 {!player && !s.reducedMotion && !setup && !closing && !recapSlot && phase!=="opening" && (!questionPhase||phase==="question") &&
 <svg key={questionPhase?s.questionId+s.question:phase+title+s.scene?.preset} className="paint-pass" aria-hidden="true" viewBox="0 0 1600 900" preserveAspectRatio="none">
 <path fill="white" opacity=".085" d="M620 0H1230L1178 66L1191 60L1090 209L1120 189L1040 311Q950 433 925 525L955 489L836 681L857 663L716 900H165L239 786L215 797L320 646Q431 456 518 217L485 266L563 97L538 129Z"/>
<path fill="white" opacity=".08" d="M914 0H1180Q837 442 640 900H365L422 835L398 849L561 630L527 651Q715 412 914 0Z"/>
<path fill="none" stroke="white" strokeWidth="8" opacity=".21" d="M905 -12Q795 303 368 910M1215 -4Q1012 245 905 474M798 620L659 905"/>
<path fill="none" stroke="white" strokeWidth="3" opacity=".33" d="M626 0Q495 429 160 916M958 -20Q846 260 587 575M526 661L342 915M1165 0Q884 378 720 830"/>
</svg>}
 <svg width="0" height="0" style={{position:"absolute"}} aria-hidden="true"><defs><filter id="atelier-detail" colorInterpolationFilters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="0.95" result="soft"/><feComposite in="SourceGraphic" in2="soft" operator="arithmetic" k2="1.42" k3="-0.42"/></filter></defs></svg>
 {how&&<img className="how-restore" aria-hidden="true" src={path("how-restored")} alt=""/>}
 
 {bridge?null:storyMixer||storyReveal?<AtelierStory presenters={presenters} roles={roles} snapshot={s} asset={asset} mixer={storyMixer}/>:sceneMedia?<><ThemeMedia className="full-stage-media"/></>:questionPhase?<>
 <header ref={hud} key={questionKey} className="hud"><QuestionTitle className="question-title" style={{fontSize:s.question.length>76?"2.62cqw":s.question.length>47?"3.12cqw":s.question.length>35?"3.52cqw":"4.05cqw"}}>{s.question}</QuestionTitle>{(voting||phase==="voteLocked"||phase==="answerCards"&&answers.length>0)&&<Watch asset={asset} s={s}/>}</header>
 <section ref={grid} key={"grid"+questionKey} className={`answer-grid ${media?"shared-media":""} ${answers.length===5?"five":""}`} data-studio-element="answers" style={{"--count":answers.length} as React.CSSProperties}>
 {media&&<div className="shared-picture" style={{backgroundImage:`url(${path("portrait-frame")})`}}>{s.questionImage?<img src={s.questionImage} alt={s.questionImageAlt||""}/>:<ThemeMedia/>}</div>}
 <div className="cards">{(phase==="question"?[]:answers).map((a,i)=><React.Fragment key={JSON.stringify([questionKey,a.id])}>{renderPicture({answer:a,index:i})}</React.Fragment>)}</div></section>
 {player&&voting&&s.questionType==="multi"&&<SubmitButton/>}
 </>:(recapSlot||rec)?<>
 {recapTitle&&<header className="hud recap-header"><QuestionTitle className="question-title" style={{fontSize:"4.05cqw"}}>{!grand?presenters[Math.max(0,Number(recapTitle.match(/[1-3]/)?.[0]||1)-1)]:(recapTitle||"").replace(/ · Round [0-9]+$/i,"")}</QuestionTitle></header>}
 {!rec?.items?.length?null:grand?<section className="final-gallery" style={{"--groups":Math.max(1,groups.length)} as React.CSSProperties}>{groups.map((group,i)=><div className="masterpiece" key={i} style={paper}><h2>{presenters[i]}</h2><div>{group.map((item,j)=><React.Fragment key={item.questionId}>{renderStoryCard({item,index:j})}</React.Fragment>)}</div></div>)}</section>:<section ref={gallery} className="story-gallery">{Array.from({length:5},(_,i)=><React.Fragment key={all[i]?.questionId??i}>{renderStoryCard({item:all[i],index:i})}</React.Fragment>)}</section>}
 {Boolean(s.fullShow?.tieCandidates?.length)&&<StoryTieChoices/>}
 </>:lobby&&player?<><div className="opening-copy"><QuestionTitle>The Office Plot Twist</QuestionTitle></div></>:lobby?<><JoinPanel key={s.roomId} s={s}/></>:how?<><div className="how-title"><QuestionTitle>How to play</QuestionTitle></div><section className="how-steps"><article><strong>Choose</strong><span>Look at<br/>the four<br/>pictures.</span></article><article><strong>Vote</strong><span>Press 1, 2, 3 or 4<br/>on your phone.</span></article><article><strong>Create</strong><span>Tell a story<br/>with all five<br/>choices!</span></article></section></>:isRound?<><div className="round-school" aria-hidden="true"/><div className="round-number">{roundNumber}</div><div className="round-title"><QuestionTitle>{title}</QuestionTitle></div>{roundSubtitle&&<PresenterStroke key={roundNumber} name={roundSubtitle} art={path("slt-rose")}/>}</>:phase==="leaderboard"&&s.finalLeaderboard&&s.leaders.length>0&&s.leaders.length<=3?<><header className="recap-header" style={paper}><QuestionTitle>{s.leaders.length===1?"Winner":"Podium"}</QuestionTitle></header><section className="podium">{s.leaders.map((l,i)=><article key={i} style={paper}>{l.rank===1&&art("palette-trophy","trophy")}<b>{l.rank}</b><strong>{l.label}</strong><span>{l.score}</span></article>)}</section></>:phase==="leaderboard"&&s.leaders.length>0?<><header className="recap-header" style={paper}><QuestionTitle>Leaderboard</QuestionTitle></header><div className="ranks">{s.leaders.slice(0,5).map((l,i)=><div key={i} style={{...paper,animationDelay:`${(4-i)*240}ms`}}><b>{l.rank}</b><span>{l.label}</span><strong>{l.score}</strong></div>)}</div></>:closing?<><div className="velvet-finale" aria-hidden="true"><i/><i/></div><section className="tadazz-outro" dir="ltr">
 <img src={path("tadazz-brand")} alt="Tadazz" draggable={false}/>
 <strong>tadazz.com</strong>
 <div className="outro-rule" aria-hidden="true"><i/></div>
 <p>THAT'S A WRAP!</p>
 <b style={{fontSize:"3.1cqw"}}>Three adventures. One brilliantly unpredictable team.</b>
 <aside className="atelier-music-credit" dir={s.locale.toLowerCase().startsWith("he")?"rtl":"ltr"} aria-label={s.locale.toLowerCase().startsWith("he")?"קרדיט מוזיקה":"Music credit"}>
  <span dir="ltr">“Cutie Patootie” — Eric Matyas · Soundimage.org</span>
  <span dir="ltr">Soundimage International Public License · https://soundimage.org/sample-page/</span>
  <span dir="ltr">Source: https://soundimage.org/wp-content/uploads/2025/07/Cutie-Patootie.mp3</span>
 </aside>
 </section></>:null}
 </main></ThemeStage>
 useLayoutEffect(()=>{
  if(pending){
   if(still.current?.scope===room && outlet.current)outlet.current.replaceChildren(still.current.node)
   return
  }
  stable.current={room,view}
  if(phase!=="results"){still.current=null;return}
  const root=stage.current
  if(!root)return
  const capture=()=>{
   if(root===stage.current&&root.querySelector(".answer-card"))still.current={scope:room,node:root.cloneNode(true) as HTMLElement}
  }
  capture()
  const frame=requestAnimationFrame(capture)
  return ()=>cancelAnimationFrame(frame)
 })
 if(pending&&still.current?.scope===room)return <div ref={outlet} className="atelier-shell atelier-hold" aria-hidden="true" />
 return pending&&stable.current?.room===room?stable.current.view:view
}
