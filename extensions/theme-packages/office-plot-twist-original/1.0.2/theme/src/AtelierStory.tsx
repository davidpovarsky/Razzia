import React, { useLayoutEffect, useRef } from "react";
import type { ThemeSDK } from "@tadazz/theme-sdk";
import { MixerMarkup } from "./mixer-markup";
import { RevealMarkup } from "./reveal-markup";
import { createMixerRenderer } from "./mixer-renderer";
import { createRevealRenderer } from "./reveal-renderer";
import "./reference-stages.css";


// The reference renderer paints from public authoritative elapsed time, including
// pause/reconnect snapshots. It never owns audio or advances the show.
export function AtelierStory({snapshot:s, asset, mixer, presenters,roles}:{presenters:string[],roles:string[],snapshot:ThemeSDK["snapshot"],asset:ThemeSDK["asset"],mixer:boolean}) {
 const root=useRef<HTMLDivElement>(null);
 // Animation cards are capped at 60 seconds. The continuation carries
 // the remaining 5.6 seconds of reading and the four-second close.
 const offset=!mixer && s.scene?.durationMs===9600 ? 60000 : 0;
 const clock=useRef({elapsed:offset+(s.phaseElapsedMs || 0), at:performance.now(), paused:s.paused});
 useLayoutEffect(()=>{clock.current={elapsed:offset+(s.phaseElapsedMs || 0),at:performance.now(),paused:s.paused}},[offset,s.phaseElapsedMs,s.paused,s.sequence]);
 useLayoutEffect(()=>{
  const el=root.current;if(!el)return;
  const render=mixer?createMixerRenderer(el):createRevealRenderer(el);
  let frame=0;
  const paint=()=>{const c=clock.current;const left=render((c.elapsed+(c.paused?0:performance.now()-c.at))/1000,s.reducedMotion);const seconds=Math.max(0,Math.min(60,Math.ceil(left)));
   const digits=el.querySelector<HTMLElement>(".story-readout")!;
   const text=seconds===60?"1:00":"0:"+String(seconds).padStart(2,"0");
   if(digits.textContent!==text)digits.textContent=text;
   const track=el.querySelector<HTMLElement>(".story-ink")!;
   track.style.clipPath="inset(0 "+(100-Math.max(0,Math.min(1,left/(mixer?30:60)))*100).toFixed(3)+"% 0 0)";
   track.style.opacity=left<=0?"0":"1";
   track.style.setProperty("--urgency",String(Math.min(1,Math.max(0,(10-left)/5))));
   const beat=left>0&&left<=5&&!s.reducedMotion?Math.max(0,1-(Math.ceil(left)-left)*2.6):0;digits.style.transform="scale("+(1+beat*.045)+")";digits.style.color=left<=5?"#ad002c":"#491038";
  frame=requestAnimationFrame(paint)};
  paint();return()=>cancelAnimationFrame(frame);
 },[mixer,s.reducedMotion]);
 useLayoutEffect(()=>{
  const el=root.current;if(!el)return;
  const size=()=>{el.style.setProperty("--story-scale",String(el.clientWidth/1600))};
  size();const observer=new ResizeObserver(size);observer.observe(el);return()=>observer.disconnect();
 },[]);
 useLayoutEffect(()=>{
  const rootNode=root.current;if(!rootNode)return;
  const fit=()=>{for(const item of rootNode.querySelectorAll<HTMLElement>(".card-caption,.card-title")){
   let size=20;
   item.style.fontSize=size+"px";
   while(size>11&&(item.scrollHeight>item.clientHeight+1||item.scrollWidth>item.clientWidth+1))item.style.fontSize=(--size)+"px";
  }};
  fit();document.fonts.ready.then(()=>{if(rootNode.isConnected)fit()})
 },[mixer,s.answerRecap]);
 const round=s.scene?.round||s.fullShow?.round||1;
 const items=s.answerRecap?.items||[];
 const winners=Array.from({length:5},(_,i)=>{
  const item=items.find(x=>x.questionNumber===(round-1)*5+i+1);
  const choices=(item?.winningOptions||[]).filter(o=>o.count>0);
  return {title:choices.map(o=>o.label).join(" / ")||"No votes",choices};
 });
 const photo=(i:number,cls?:string)=><div className={"gilded-choice "+(cls||"")} style={{backgroundImage:"url("+asset("shared/portrait-frame.webp")+")"}}><div className="shared-choice">{winners[i].choices.map(o=>o.imageUrl?<img style={{filter:"url(#atelier-detail)"}} key={o.answerIndex} src={o.imageUrl} alt={o.alt||o.label} draggable={false}/>:<span key={o.answerIndex}>{o.label}</span>)}</div></div>;
 const tag=(i:number)=><div className="slt-paint">{roles[i]}</div>;
 const cards=winners.map((winner,i)=>mixer?<div className="card-col" key={i}>{tag(i)}<div className="card-shell"><div className="card-photo-wrap">{photo(i,"card-photo")}<div className="photo-flash"/></div><div className="card-caption" style={{fontSize:winner.title.length>65?16:winner.title.length>40?18:20}}>{winner?.title||"No votes"}</div></div></div>:<div className="story-card" key={i}>{tag(i)}<div className="card-body"><div className="card-image-wrap">{photo(i,"card-image")}</div><div className="card-title" style={{fontSize:winner.title.length>44?16:winner.title.length>32?18:20}}>{winner?.title||"No votes"}</div></div></div>);
 const flyers=winners.map((_,i)=><div key={i} className={mixer?"flyer":"fly-picture"}>{tag(i)}{photo(i)}</div>);
 const labels={begin:"Let's create",storytime:"Story time",time:"Time",unfolds:"The story unfolds",andNow:"And now",story:"Our story",round:`Round ${String(round).padStart(2,"0")}`};
 const props={presenter:presenters[round-1],watch:null,cards,flyers,labels,stageArt:asset("shared/gallery-wall.webp")};
 return <div ref={root} className={`atelier-reference tadazz-reference-${mixer?"mixer":"reveal"}`} data-testid={mixer?"tadazz-story-mixer":"tadazz-story-reveal"}>{mixer?<MixerMarkup {...props}/>:<RevealMarkup {...props}/>}</div>;
}
