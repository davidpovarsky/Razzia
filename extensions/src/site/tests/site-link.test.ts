import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SiteLink } from "../web/shared/SiteLink"

const origin = "https://tadazz.example"

async function renderedHref(href: string, download?: boolean) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => createElement(SiteLink, { href, download }, "Continue"),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await router.load()
  const html = renderToStaticMarkup(createElement(RouterProvider, { router }))
  const rendered = /<a\b[^>]*\bhref="([^"]*)"/u.exec(html)?.[1]
  expect(rendered, html).toBeDefined()

  if (rendered === undefined) {
    throw new Error("SiteLink did not render an anchor href")
  }

  return new URL(rendered.replaceAll("&amp;", "&"), origin)
}

describe("managed site link destinations", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { origin } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ["/?view=how&faq=1", "faq", "1"],
    ["/studio/create?import=1", "import", "1"],
    ["/studio/prepare?gameId=2026&resume=false", "resume", "false"],
    ["/?view=store&occasion=staff", "occasion", "staff"],
    ["/?view=store&selection=%5B1%2C2%5D", "selection", "[1,2]"],
    ["/?view=store&selection=%221%22", "selection", '"1"'],
    [
      "/signup?returnTo=%2Fstudio%2Fcreate%3Fimport%3D1",
      "returnTo",
      "/studio/create?import=1",
    ],
  ])("preserves the destination value in %s", async (href, key, expected) => {
    const rendered = await renderedHref(href)
    const destination = new URL(href, origin)
    expect(rendered.pathname).toBe(destination.pathname)
    expect(rendered.searchParams.get(key)).toBe(expected)
    expect([...rendered.searchParams]).toEqual([...destination.searchParams])
  })

  it("preserves a policy fragment", async () => {
    const rendered = await renderedHref(
      "/?view=privacy#legal-privacy-activity-measurement",
    )
    expect(rendered.hash).toBe("#legal-privacy-activity-measurement")
  })

  it.each([
    ["https://example.org/?value=1", false],
    ["/manager/quizz?value=1", false],
    ["/?value=1", true],
  ])(
    "keeps unmanaged and download hrefs native: %s",
    async (href, download) => {
      expect((await renderedHref(href, download)).href).toBe(
        new URL(href, origin).href,
      )
    },
  )
})
