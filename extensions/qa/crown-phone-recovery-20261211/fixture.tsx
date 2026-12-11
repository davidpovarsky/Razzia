import "@fontsource-variable/rubik/wght.css"
import "@qa/source/packages/web/src/index.css"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { ApplicationPreviewStage } from "@qa/source/extensions/src/presentation/show-library-preview/application-preview-stage"
import { getPublicDemo } from "@qa/source/extensions/src/core/show-library/public-demo-catalogue"
import { compileFullShowPreviewTimeline } from "@qa/source/extensions/src/core/show-library/full-show-preview-timeline"
import { applicationPreviewFrameSchema } from "@qa/source/extensions/src/core/show-library/application-preview-schema"
import "@qa/source/extensions/src/presentation/tadazz-show/tadazz-show-adaptations.css"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createRootRoute, createRoute, createRouter, RouterProvider, Outlet } from "@tanstack/react-router"
import i18n from "@qa/source/packages/web/src/i18n"
import { MarketingSite } from "@qa/source/extensions/src/site/web/marketing/MarketingSite"
import { ActivityPrivacy } from "@qa/source/extensions/src/site/web/activity/ActivityPrivacy"
if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) throw Error("Local QA origin only")
const rootRoute = createRootRoute({component: () => <><Outlet/><ActivityPrivacy/></>})
const indexRoute = createRoute({getParentRoute: () => rootRoute, path: "/", component: MarketingSite})
const router = createRouter({routeTree:rootRoute.addChildren([indexRoute])})
await i18n.changeLanguage(new URLSearchParams(location.search).get("lng") || "en")
const element = document.getElementById("root")!
const renderRoot = createRoot(element)
if (new URLSearchParams(location.search).get("qa") === "native-crown") {
  let serial = 0
  let route: any = {}
  let errors: string[] = []
  let committed = 0
  const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  Object.assign(window, { crownQA: {
    async load(config: any) {
      flushSync(() => renderRoot.render(null))
      errors = []; committed = 0; serial++
      document.documentElement.lang = config.locale
      document.documentElement.dir = config.locale === "he" ? "rtl" : "ltr"
      element.style.position = "relative"
      element.style.width = config.fixed ? "376px" : "100vw"
      element.style.height = config.fixed ? "211.5px" : "100vh"
      if (config.fixed) element.dataset.nativeLayoutHost = "fixed"
      else delete element.dataset.nativeLayoutHost
      const demo = getPublicDemo("royal-quiz")
      if (!demo) throw new Error("Original public Crown show unavailable")
      const show = structuredClone(demo.show)
      if (config.geometry) show.defaults.showTheme.overrides = {elements:{title:{offsetX:20}}}
      const chapters = compileFullShowPreviewTimeline(show)
      const index = chapters.length - 1
      const card = show.cards[chapters[index].cardIndex]
      if (card.kind !== "closing") throw new Error("Expected original closing card")
      const frame = applicationPreviewFrameSchema.parse({show, chapterIndex:index,
        clock:{epoch:serial,sequence:1,elapsedMs:5000,deadlineMs:null,paused:true},
        role:"spectator",locale:config.locale,reducedMotion:true,soundEnabled:false,appearanceRevision:0})
      const activeSceneData = config.empty ? {leaderboard:{isFinal:true,entries:[]}}
        : {leaderboard:{isFinal:true,entries:[{rank:1,displayName:config.locale === "he"
          ? "משפחת ישראלי והחברים הטובים של כל המשפחה"
          : "Alexandra and the extraordinary neighbourhood champions",points:123456789}]}}
      route = {kind:"actual-ApplicationPreviewStage",family:"royal-quiz",chapter:index+1,
        chapters:chapters.length,cardKey:card.key,cardKind:card.kind,authoredTitle:card.title,
        locale:config.locale,syntheticLongWinner:!config.empty,fixedEmbedded:Boolean(config.fixed),
        authoredGeometry:Boolean(config.geometry),emptyWinner:Boolean(config.empty),
        sourceFactory:"getPublicDemo",publicDigestLoader:false,publicModal:false}
      flushSync(() => renderRoot.render(<ApplicationPreviewStage key={serial} frame={frame}
        activeSceneData={activeSceneData as any} onCommitted={() => committed++}
        onUnavailable={() => errors.push("Native preview unavailable")} />))
      await frames(); return route
    },
    sample(){return {route,errors,committed}},
    async unmount(){flushSync(() => renderRoot.render(null));await frames()}
  }})
} else {
  renderRoot.render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router}/></QueryClientProvider>)
}
