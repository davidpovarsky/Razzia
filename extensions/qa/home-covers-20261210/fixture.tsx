import { createRoot } from "react-dom/client"
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Outlet,
} from "@tanstack/react-router"
import i18n from "../../../packages/web/src/i18n"
import { ReferenceCanvas } from "../../src/site/web/shared/ReferenceCanvas"
import { OccasionCards } from "../../src/site/web/marketing/OccasionCards"
import marketing from "../../site-assets/marketing.css?inline"
import { corrections } from "../../src/site/themes/corrections"
import { sitePlatformStyle } from "../../src/site/themes/platform"
import catalogueStyles from "../../src/site/web/marketing/catalogue.css?inline"
import marketingLayoutStyles from "../../src/site/web/marketing/marketing-layout.css?inline"

function OccasionFixture() {
  return (
    <ReferenceCanvas variant="marketing" styles={marketing}>
      <style>{corrections}</style>
      <style>{sitePlatformStyle}</style>
      <style>{catalogueStyles}</style>
      <style>{marketingLayoutStyles}</style>
      <OccasionCards />
    </ReferenceCanvas>
  )
}
const rootRoute = createRootRoute({ component: Outlet })
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: OccasionFixture,
})
const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute]) })
await i18n.changeLanguage(
  new URLSearchParams(location.search).get("lng") || "en",
)
createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} />,
)
