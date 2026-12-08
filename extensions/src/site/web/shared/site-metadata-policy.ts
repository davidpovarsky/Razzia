import {
  isLegalPolicyKind,
  resolveLegalPolicy,
  type LegalPolicyBundle,
} from "../marketing/legal-policies"
import { publishedLegalPolicies } from "../marketing/legal-policies.public"

export interface MetadataProduct {
  id: string
  title: string
}

export function resolveSiteMetadata({
  pathname,
  search,
  origin,
  products,
  tenantName,
  legalPolicies = publishedLegalPolicies,
}: {
  pathname: string
  search: string
  origin: string
  products: readonly MetadataProduct[]
  tenantName?: string
  legalPolicies?: LegalPolicyBundle | null
}) {
  const path = pathname.replace(/\/$/u, "") || "/"
  const params = new URLSearchParams(search)
  const requestedView = params.get("view")
  const legalView = resolveLegalPolicy(requestedView, legalPolicies)
  let view =
    legalView ??
    (requestedView &&
    [
      "store",
      "how",
      "pricing",
      "custom",
      "demo",
      "product",
      "preview",
      "integrations",
      "support",
    ].includes(requestedView)
      ? requestedView
      : "home")
  const native = /^\/(?:manager|party|display|game)(?:\/|$)/u.test(path)
  const brand =
    native && tenantName?.trim() && !/^tadazz$/iu.test(tenantName.trim())
      ? tenantName.trim()
      : "Tadazz"
  const labels: Record<string, string> = {
    home: "Home",
    store: "Games",
    how: "How it works",
    pricing: "Pricing",
    custom: "Custom shows",
    integrations: "AI integrations",
    support: "Support",
    demo: "Try a round",
    preview: "Preview",
    login: "Log in",
    signup: "Create account",
    verify: "Email verified",
    forgot: "Forgot password?",
    reset: "Reset password",
    studio: "Dashboard",
    games: "My Games",
    account: "Account & licences",
    prepare: "Prepare show",
    clients: "Clients",
    client: "Client access",
  }
  const gameId = params.get("game")
  const productId = gameId === "guessoff" ? "great-guessoff" : gameId
  const product =
    products.find((game) => game.id === productId) ?? products.at(0)

  if (
    ["product", "preview", "demo"].includes(view) &&
    gameId &&
    !products.some((game) => game.id === productId)
  ) {
    view = "store"
  }

  const segment = path.split("/").filter(Boolean).at(-1) ?? "home"
  let label = path === "/" || path === "/site" ? view : segment

  if (native) {
    if (/^\/manager\/quizz(?:\/|$)/u.test(path)) {
      label = "Editor"
    } else if (/^\/party\/manager(?:\/|$)/u.test(path)) {
      label = "Host"
    } else if (/^\/party(?:\/|$)/u.test(path)) {
      label = "Player"
    } else if (/^\/display(?:\/|$)/u.test(path)) {
      label = "Display"
    } else if (/^\/game(?:\/|$)/u.test(path)) {
      label = "Join game"
    } else {
      label = "Manager"
    }
  }

  let titleKey = native ? label : (labels[label] ?? "Home")

  if (legalPolicies && isLegalPolicyKind(label)) {
    titleKey = legalPolicies.documents[label].title
  }

  if (label === "product") {
    titleKey = product?.title ?? "Home"
  }

  const canonical = new URL(path, origin)

  if ((path === "/" || path === "/site") && view !== "home") {
    canonical.searchParams.set("view", view)

    if ((view === "product" || view === "preview") && product) {
      canonical.searchParams.set("game", product.id)
    }
  }

  let clientTitleKey: "entryTitle" | "ownerTitle" | null = null

  if (path === "/client") {
    clientTitleKey = "entryTitle"
  } else if (path === "/studio/clients") {
    clientTitleKey = "ownerTitle"
  }

  return {
    native,
    brand,
    titleKey,
    clientTitleKey,
    previewGameTitle: label === "preview" ? product?.title : undefined,
    isHome: !native && label === "home",
    canonical: canonical.href,
  }
}
