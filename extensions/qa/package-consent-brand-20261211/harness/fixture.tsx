import { createRoot } from "react-dom/client"
import { createRootRoute, createRoute, createRouter, RouterProvider, Outlet } from "@tanstack/react-router"
import { ApplicationDirection } from "@qa/source/packages/web/src/components/ApplicationDirection"
import i18n from "@qa/source/packages/web/src/i18n"
import "@qa/source/extensions/src/site/locales"
import "@qa/source/packages/web/src/index.css"
import "@fontsource-variable/rubik/wght.css"
import { StudioPackageSaveConsent } from "@qa/source/extensions/src/site/web/studio/StudioPackagePreview"
const rootRoute=createRootRoute({component:()=> <ApplicationDirection><Outlet /></ApplicationDirection>})
const consentRoute=createRoute({getParentRoute:()=>rootRoute,path:"/studio/package-save-consent/$requestId",component:StudioPackageSaveConsent})
const gamesRoute=createRoute({getParentRoute:()=>rootRoute,path:"/studio/games",component:()=> <p>QA navigation destination</p>})
const studioRoute=createRoute({getParentRoute:()=>rootRoute,path:"/studio",component:()=> <p>QA navigation destination</p>})
const router=createRouter({routeTree:rootRoute.addChildren([consentRoute,gamesRoute,studioRoute])})
if(!i18n.isInitialized) await new Promise<void>(resolve=>i18n.on("initialized",()=>resolve()))
await i18n.changeLanguage(document.documentElement.dataset.qaLocale || "en")
createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />)
