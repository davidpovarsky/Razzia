import React,{useRef,useLayoutEffect} from "react"
import type {ThemeSDK} from "@tadazz/theme-sdk"

export function paintWatch(el:HTMLElement,ms:number,total:number){
 const left=Math.max(0,Math.round(ms)),seconds=Math.ceil(left/1000)
 const level=left===0?"done":left<=5000?"ruby":left<=10000?"pink":"normal"
 if(el.dataset.level!==level)el.dataset.level=level
 const out=el.querySelector("output")!
 if(out.textContent!==String(seconds))out.textContent=String(seconds)
 const face=el.querySelector<HTMLElement>(".pw-tint")!
 face.style.opacity=String(left<=5000 ? .96 : Math.min(.9,Math.max(0,(10000-left)/3300)))
 const ring=el.querySelector<SVGCircleElement>(".pw-progress")!
 ring.style.strokeDashoffset=String(100-100*Math.min(1,left/Math.max(1,total)))
}
export function Watch({asset,s}:{asset:ThemeSDK["asset"],s?:ThemeSDK["snapshot"]}){
 const node=useRef<HTMLDivElement>(null)
 const total=useRef(0)
 const glide=useRef(!s||((s.phaseElapsedMs||0)<1300&&s.phase==="answerCards"))
 useLayoutEffect(()=>{
  if(!s||!node.current)return
  if(s.phase==="voting")total.current=Math.max(total.current,s.remainingMs+(s.phaseElapsedMs||0))
  paintWatch(node.current,s.remainingMs,total.current)
 },[s?.remainingMs,s?.phase,s?.phaseElapsedMs])
 return <div className={"pw"+(s&&glide.current?" pw-glide":"")} ref={node} data-studio-element="timer">
  <img draggable={false} alt="" src={asset("shared/watch.webp")}/>
  <div className="pw-tint"/><div className="pw-flare"/>
  <svg viewBox="0 0 500 500" aria-hidden="true">
   <circle cx="243" cy="282" r="161" stroke="#64133438" strokeWidth="10" fill="none"/>
   <circle className="pw-progress" cx="243" cy="282" r="161" pathLength="100" strokeDasharray="100 100" strokeWidth="10" strokeLinecap="round" fill="none" transform="rotate(-90 243 282)"/>
  </svg>
  <output role="timer" aria-live="off" aria-label="Seconds remaining"/>
  <i aria-hidden="true"/>
 </div>
}
