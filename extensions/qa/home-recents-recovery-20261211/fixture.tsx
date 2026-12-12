import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Outlet,
} from "@tanstack/react-router"
import i18n from "@qa/source/packages/web/src/i18n"
import { MarketingSite } from "@qa/source/extensions/src/site/web/marketing/MarketingSite"
import { gamePreviewCover } from "@qa/source/extensions/src/site/web/marketing/game-preview-covers"
import { FIXTURE_ACCOUNT_ID, fixtureState } from "./session-fixture"

if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) {
  throw new Error("The recent-games fixture runs only on a local QA origin")
}

const nativeFetch = window.fetch.bind(window)
const state = fixtureState()
const language = new URLSearchParams(location.search).get("lng") || "en"
const titles =
  language === "he"
    ? [
        "חידון משפחתי — שם ארוך לבדיקת קריאות וגלישת טקסט בכרטיס המשחק",
        "אתגר הכתר — משחק לדוגמה בבדיקת התצוגה",
        "תעלומה משפחתית — בדיקת כרטיס שלישי",
        "משחק ישן שלא אמור להופיע בין שלושת האחרונים",
      ]
    : [
        "Family quiz — a deliberately long title to check readable wrapping in a game card",
        "Crown Challenge — native card layout fixture",
        "Mystery Noir — third recent game",
        "An older game excluded from the three recent cards",
      ]
const games = [
  {
    id: "qa-home-recents-old",
    subject: titles[3],
    updatedAt: "2026-12-01T10:00:00.000Z",
    posterUrl: gamePreviewCover("family-mixup"),
  },
  {
    id: "qa-home-recents-family",
    subject: titles[0],
    updatedAt: "2026-12-11T09:00:00.000Z",
    posterUrl:
      state === "missing-poster" ? undefined : gamePreviewCover("family-mixup"),
  },
  {
    id: "qa-home-recents-crown",
    subject: titles[1],
    updatedAt: "2026-12-10T10:00:00.000Z",
    posterUrl: gamePreviewCover("royal-quiz"),
  },
  {
    id: "qa-home-recents-mystery",
    subject: titles[2],
    updatedAt: "2026-12-09T10:00:00.000Z",
    posterUrl: gamePreviewCover("mystery-noir"),
  },
]
const observations: Array<{ path: string; method: string; response: string }> =
  []

// The actual components and API client run unchanged. Only this local QA
// entry supplies deterministic read responses; no request reaches an account.
window.fetch = async (input, init) => {
  const requestUrl =
    typeof input === "string" || input instanceof URL
      ? String(input)
      : input.url
  const url = new URL(requestUrl, location.href)
  const method = (
    init?.method || (input instanceof Request ? input.method : "GET")
  ).toUpperCase()

  if (url.origin !== location.origin || method !== "GET") {
    observations.push({ path: url.pathname, method, response: "blocked" })
    throw new Error(
      "The local recent-games fixture permits no remote or write requests",
    )
  }

  if (!url.pathname.startsWith("/api/")) {
    return nativeFetch(input, init)
  }

  const json = (value: unknown, status = 200) => {
    observations.push({
      path: url.pathname,
      method,
      response: String(status),
    })

    return new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    })
  }

  if (url.pathname === "/api/accounts/me") {
    return json({
      id: FIXTURE_ACCOUNT_ID,
      email: "native-layout@example.invalid",
      verified: true,
    })
  }

  if (url.pathname === "/api/quizz") {
    if (state === "error") {
      return json({ error: "qa-read-error" }, 503)
    }

    if (state === "loading") {
      observations.push({ path: url.pathname, method, response: "pending" })
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : null)

      return new Promise<Response>((_resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("Fixture request aborted", "AbortError"))

          return
        }

        signal?.addEventListener(
          "abort",
          () =>
            reject(new DOMException("Fixture request aborted", "AbortError")),
          { once: true },
        )
      })
    }

    if (state === "empty") {
      return json({ quizz: [] })
    }

    if (state === "single") {
      return json({ quizz: [games[1]] })
    }

    return json({ quizz: games })
  }

  if (url.pathname === "/api/billing/config") {
    return json({ enabled: false })
  }

  return json({ error: "qa-endpoint-not-supplied" }, 404)
}

Object.defineProperty(window, "__tadazzRecentFixture", {
  value: Object.freeze({
    scope: "actual-marketing-site-renderer-with-deterministic-qa-reads",
    state,
    language,
    observations,
    customerData: false,
    accountAuthentication: false,
  }),
})

const queryClient = new QueryClient()
const rootRoute = createRootRoute({ component: Outlet })
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: MarketingSite,
})
const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute]) })

await i18n.changeLanguage(language)
const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error("The recent-games fixture requires a #root element")
}

createRoot(rootElement).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)
