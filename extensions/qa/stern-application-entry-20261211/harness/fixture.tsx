// Entry qualification only. Original Stern art/text is deterministic authored QA input.
// Real ApplicationPreviewStage and TadazzShowView execute their own director/adapter.
import "@fontsource-variable/rubik/wght.css"
import "@qa/source/packages/web/src/index.css"
import "@qa/source/extensions/src/presentation/tadazz-show/tadazz-show-adaptations.css"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { I18nextProvider } from "react-i18next"
import i18n from "@qa/source/packages/web/src/i18n"
import { ApplicationPreviewStage } from "@qa/source/extensions/src/presentation/show-library-preview/application-preview-stage"
import { TadazzShowView } from "@qa/source/packages/web/src/features/game/components/tadazz-show/TadazzShowView"
import { useResolvedShowTheme, ShowThemeScope } from "@qa/source/extensions/src/presentation/show-themes/context"
import { socketClient } from "@qa/source/packages/web/src/features/game/contexts/socket-context"
import { getPublicDemo } from "@qa/source/extensions/src/core/show-library/public-demo-catalogue"
import { tadaShowV1Schema } from "@qa/source/extensions/src/core/show-authoring-schema"
import { authoredShowToNativeBundleDraft } from "@qa/source/extensions/src/core/show-authoring-convert"
import { compileFullShowPreviewTimeline } from "@qa/source/extensions/src/core/show-library/full-show-preview-timeline"
import { applicationPreviewFrameSchema } from "@qa/source/extensions/src/core/show-library/application-preview-schema"
import { extensionStateEnvelopeSchema } from "@qa/source/extensions/src/core/state"

const copies = [
  ["הכוכבים של שטרן", "כמה טוב אתם מכירים את המשפחה?"],
  ["חוזרים לשורשים", "סבא, סבתא והסיפור המשפחתי"],
  ["רגעים שלא שוכחים", "פותחים את אלבום המשפחה"],
  ["אתגר המוחות", "חידות, היגיון וחשיבה מהירה"],
]
const rootElement = document.getElementById("root")!
const root = createRoot(rootElement)
let serial=0, sequence=0, current:any={}, route:any={}, show:any, scene:any, chapters:any[], activeIndex=0
let errors:string[]=[], committed=0, envelope:any=null, startedAt=0
const transportEvents:string[]=[]
socketClient.onAnyOutgoing(event=>transportEvents.push(event))
const frames=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))

function LiveEntry({state}:{state:any}) {
  const theme=useResolvedShowTheme(state,"spectator")
  route.liveTheme={id:theme.definition.id,version:theme.definition.version,diagnostics:theme.diagnostics}
  return <ShowThemeScope theme={theme}>
    <TadazzShowView manager={false} role="spectator" statusName={undefined}
      extensionState={state} countdown={null} totalPlayers={null} roomMediaReady={true}
      hasCompetingMediaAudio={false} activeCardKey={scene.id}
      isHostPresenting={false} onPresent={()=>{}} onExitPresentation={()=>{}}
      presentationRootRef={()=>{}} />
  </ShowThemeScope>
}

function render() {
  sequence++
  const elapsedMs=current.elapsedMs??5000
  const paused=Boolean(current.paused)
  if(current.entry==="live") {
    envelope=extensionStateEnvelopeSchema.parse({
      v:1,gameId:"stern-read-only-entry-fixture",seq:sequence,epoch:serial,
      phase:"scene",startedAt,
      pause:{paused,remainingMs:null,deadline:null,phase:"scene",epoch:serial},
      extras:{
        defaults:show.defaults,currentScene:scene,
        activeTimelineStep:{kind:"transition",sceneId:scene.id,stepIndex:activeIndex},
        sceneElapsedMs:elapsedMs,
      },
    })
  }
  const frame=current.entry==="preview"?applicationPreviewFrameSchema.parse({
    show,chapterIndex:activeIndex,
    clock:{epoch:serial,sequence,elapsedMs,deadlineMs:null,paused},
    role:"spectator",locale:"he",reducedMotion:Boolean(current.reduced),
    soundEnabled:false,appearanceRevision:0,
  }):null
  flushSync(()=>root.render(<I18nextProvider i18n={i18n}>
    {frame ? <ApplicationPreviewStage key={serial} frame={frame}
      onCommitted={()=>committed++} onUnavailable={()=>errors.push("Native preview unavailable")} />
      : <LiveEntry key={serial} state={envelope}/>}
  </I18nextProvider>))
}

Object.assign(window,{sternEntryQA:{
  async load(config:any) {
    flushSync(()=>root.render(null))
    serial++;sequence=0;errors=[];committed=0;transportEvents.length=0
    current={entry:"preview",round:1,reduced:true,paused:true,...config}
    startedAt=Date.now()-(current.elapsedMs??5000)
    if(!["preview","live"].includes(current.entry)||![1,2,3,4].includes(current.round))
      throw new Error("Bounded Stern entry/round required")
    await i18n.changeLanguage("he")
    document.documentElement.lang="he";document.documentElement.dir="rtl"
    rootElement.style.cssText="position:relative;width:100vw;height:100vh"
    const reference=getPublicDemo("family-mixup")
    const question=reference?.show.cards.find(card=>card.kind==="quiz"||card.kind==="survey")
    if(!reference||!question)throw new Error("Existing real Family question required for a valid authored show")
    const cards=copies.map((copy,index)=>{
      const number=String(index+1).padStart(2,"0")
      const imageBase="/tadazz-show/stern-interims/round-"+number
      const ink=index<2?"#080477":"#fff5db"
      return {
        key:"53000000-0000-4000-8000-00000000000"+(index+1),kind:"transition",
        title:"סיבוב "+(index+1)+" | "+copy[0],description:copy[1],
        durationMs:5000,advance:"manual",
        background:{url:imageBase+"-backplate.png",fit:"contain",position:"center",overlayOpacity:0,
          treatment:{brightness:1,blurPx:0,autoContrast:false}},
        themeOverrides:{themeId:"family-mixup",themeVersion:"1.1.0",overrides:{
          elements:{"theme:interim-layer":{imageUrl:imageBase+"-foreground.png",effect:"float",effectDurationMs:5000},
            title:{color:ink},subtitle:{color:ink}},
          slots:{interlude:{inheritance:"independent",treatment:{brightness:1,blurPx:0,autoContrast:false}}}
        }}
      }
    })
    show=tadaShowV1Schema.parse({
      ...reference.show,title:"Stern entry qualification — controlled read-only authored state",
      defaults:{...reference.show.defaults,showTheme:{id:"family-mixup",version:"1.1.0"},
        motionKit:"tadazz-v4",presentationLocale:"he"},
      cards:[...cards,question],settings:[],
    })
    chapters=compileFullShowPreviewTimeline(show)
    activeIndex=chapters.findIndex(chapter=>chapter.authoredKey===cards[current.round-1].key)
    if(activeIndex<0)throw new Error("Actual authored timeline did not retain transition")
    const converted=authoredShowToNativeBundleDraft(show,"preview")
    const bundle=converted.bundleDraft
    const step=bundle?.extras.timeline[current.round-1]
    if(!bundle||!step||step.kind==="question")throw new Error("Actual authored-to-native conversion unavailable")
    scene=bundle.extras.scenes[step.sceneId]
    if(!scene||scene.kind!=="transition")throw new Error("Expected actual converted transition scene")
    route={
      entry:current.entry==="preview"?"ApplicationPreviewStage":"TadazzShowView",
      round:current.round,locale:"he",family:"family-mixup",version:"1.1.0",
      chapterIndex:activeIndex,chapterKind:chapters[activeIndex].phase,cardKey:cards[current.round-1].key,
      sceneId:scene.id,sceneKind:scene.kind,title:scene.title,subtitle:scene.description,
      background:scene.background,foreground:cards[current.round-1].themeOverrides.overrides.elements["theme:interim-layer"],
      titleProvenance:"Exact Hebrew authored copy of preserved approved four-round references",
      converter:"authoredShowToNativeBundleDraft",timeline:"compileFullShowPreviewTimeline",
      syntheticAuthoredState:true,renderedQuestion:false,
      unscreenedQuestionSource:"Existing family-mixup public demo only to satisfy native authored schema",
      authenticatedRoomTransport:false,showPreparation:false,persistence:false,
      publicDigestLoader:false,customerDataWrites:false,
      socketMode:"Actual default context; autoConnect:false; no SocketProvider and no socket connect call",
    }
    render();await frames();return route
  },
  async pause(){current={...current,paused:true};render();await frames();return this.sample()},
  async resume(){current={...current,paused:false};render();await frames();return this.sample()},
  sample(){return {route,current,committed,errors:[...errors],transport:{
    connected:socketClient.connected,outgoingEvents:[...transportEvents],
    bufferedEvents:socketClient.sendBuffer.map(item=>item.data?.[0]??"unknown"),
  }}},
  async unmount(){flushSync(()=>root.render(null));await frames()}
}})
