import "@fontsource-variable/rubik/wght.css"
import "@qa/source/packages/web/src/index.css"
import { createRoot } from "react-dom/client"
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
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router}/></QueryClientProvider>)
