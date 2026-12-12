import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import i18n from "i18next"
import { I18nextProvider } from "react-i18next"
import { PlatformScope } from "@razzia/extensions/platform-ui"
import billing from "../../../../extensions/src/locales/billing.json"
import { LicenceUpgradeControl } from "../../src/features/manager/billing/LicenceUpgradeControl"
import { setToken } from "../../src/lib/session"
function requireFixtureValue<T>(
  value: T | null | undefined,
  message: string,
): T {
  if (value === null || value === undefined) {
    throw new TypeError(message)
  }

  return value
}

const params = new URLSearchParams(location.search)
const language = params.get("language") === "he" ? "he" : "en"
const host = params.get("surface") !== "account"
const fixtureClaims = {
  sub: "fixture-owner",
  role: "manager",
  exp: Math.floor(Date.now() / 1000) + 3600,
}
setToken(`fixture.${btoa(JSON.stringify(fixtureClaims))}.fixture`)
await i18n.init({
  lng: language,
  fallbackLng: "en",
  resources: Object.fromEntries(
    Object.entries(billing).map(([key, value]) => [
      key,
      { extensions: { billing: value } },
    ]),
  ),
  interpolation: { escapeValue: false },
})
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})
createRoot(
  requireFixtureValue(
    document.getElementById("root"),
    "Missing licence upgrade fixture root",
  ),
).render(
  <I18nextProvider i18n={i18n}>
    <QueryClientProvider client={queryClient}>
      <PlatformScope
        context={host ? "platform.host" : "platform.studio"}
        appearance={host ? "dark" : "light"}
        dir={language === "he" ? "rtl" : "ltr"}
        style={{ padding: 24, minHeight: "100vh" }}
      >
        <div data-testid="fixture-live-room">
          Room 123456 · Question 4 · Score 850
        </div>
        <LicenceUpgradeControl
          {...(host
            ? { gameId: "fixture-room" }
            : { grantId: "fixture-grant", accountId: "fixture-owner" })}
        />
      </PlatformScope>
    </QueryClientProvider>
  </I18nextProvider>,
)
