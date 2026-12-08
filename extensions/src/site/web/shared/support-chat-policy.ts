/** An explicit allowlist: never inject a support widget into a game surface. */
const studioSections = new Set([
  "dashboard",
  "games",
  "themes",
  "explore",
  "events",
  "clients",
  "account",
  "create",
  "prepare",
  "legacy",
])

export function allowSupportChat({
  pathname,
  search = "",
  embedded = false,
  managedClient = false,
  fullscreen = false,
}: {
  pathname: string
  search?: string
  embedded?: boolean
  managedClient?: boolean
  fullscreen?: boolean
}): boolean {
  if (embedded || managedClient || fullscreen) {
    return false
  }

  const params = new URLSearchParams(search)

  if (
    ["pin", "client", "embed", "embedded", "preview", "token", "returnTo"].some(
      (key) => params.has(key),
    )
  ) {
    return false
  }

  const path = pathname.replace(/\/$/u, "") || "/"

  if (path === "/" || path === "/site") {
    const view = params.get("view")

    return (
      view === null ||
      [
        "home",
        "store",
        "how",
        "pricing",
        "custom",
        "product",
        "integrations",
        "support",
      ].includes(view)
    )
  }

  if (path === "/studio" || path === "/site/studio") {
    return true
  }

  const studio = /^\/studio\/([^/]+)$/u.exec(path)

  if (studio) {
    return studioSections.has(studio[1])
  }

  return (
    /^\/manager\/quizz(?:\/[^/]+)?$/u.test(path) ||
    /^\/party\/manager\/[^/]+$/u.test(path)
  )
}

export function crispChatUrl(
  websiteId: string | undefined,
  language = "en",
): string | null {
  if (
    !websiteId ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(websiteId.trim())
  ) {
    return null
  }

  const locale = /^[a-z]{2}$/u.test(language.toLowerCase().split(/[-_]/u)[0])
    ? language.toLowerCase().split(/[-_]/u)[0]
    : "en"
  const url = new URL("https://go.crisp.chat/chat/embed/")
  url.searchParams.set("website_id", websiteId.trim())
  url.searchParams.set("locale", locale)

  return url.href
}
