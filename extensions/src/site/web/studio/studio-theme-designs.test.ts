import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  showThemeDefinitionSchema,
  showThemeRegistry,
  showThemeText,
  type ShowThemeDefinition,
} from "@razzia/extensions/core"
import { StudioThemeDesigns } from "./StudioThemeDesigns"

const catalog = vi.hoisted(() => ({
  owner: "owner-a",
  available: new Map<string, readonly unknown[]>(),
  failed: false,
  retry: vi.fn(),
}))
vi.mock(
  "@razzia/web/features/quizz/components/studio/installed-theme-catalog",
  () => ({
    InstalledThemeCatalogProvider: ({ children }: { children: ReactNode }) =>
      children,
    useThemeCatalogStatus: () => ({
      available: catalog.available.get(catalog.owner) ?? [],
      registry: showThemeRegistry,
      failed: catalog.failed,
      retry: catalog.retry,
    }),
  }),
)
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "en" },
    t: (key: string) => key,
  }),
}))
vi.mock("../../locales", () => ({
  useSiteText:
    () =>
    (key: string, values: Record<string, string> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.replaceAll(`{{${name}}}`, value),
        key,
      ),
}))
vi.mock("../shared/SiteButton", () => ({
  SiteButton: (props: Record<string, unknown>) =>
    createElement("button", props),
}))

const bundled = showThemeRegistry.listLatest()
const source = showThemeRegistry.classic()
const installed = (id: string, version: string, name: string) =>
  showThemeDefinitionSchema.parse({
    ...JSON.parse(
      JSON.stringify(source).replaceAll(/tadazz-classic(?!-stage)/gu, id),
    ),
    id,
    version,
    nameKey: `${id}.name`,
    descriptionKey: `${id}.description`,
    localizations: Object.fromEntries(
      ["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"].map((locale) => [
        locale,
        {
          [`${id}.name`]: name,
          [`${id}.description`]: "Private account design",
          "extensions:themes.default": "Default",
          "extensions:themes.silent": "Silent",
        },
      ]),
    ),
    assets: source.assets.map((asset) => ({
      ...asset,
      id: asset.id.replaceAll(/tadazz-classic(?!-stage)/gu, id),
      url:
        asset.id === source.posterAssetId
          ? `/media/${id.replaceAll("-", "_")}_${version.replaceAll(".", "_")}.png`
          : asset.url,
    })),
  })
const external = installed("account-gallery", "2.3.0", "My account design")
const render = () =>
  renderToStaticMarkup(
    createElement(StudioThemeDesigns, { accountId: catalog.owner }),
  )
const visibleRefs = (html: string) =>
  [
    ...html.matchAll(
      /data-theme-preview="([^"]+)" data-theme-version="([^"]+)"/gu,
    ),
  ].map((match) => `${match[1]}@${match[2]}`)
const ref = (definition: ShowThemeDefinition) =>
  `${definition.id}@${definition.version}`

beforeEach(() => {
  catalog.owner = "owner-a"
  catalog.failed = false
  catalog.retry.mockReset()
  catalog.available.clear()
  catalog.available.set("owner-a", [...bundled, external])
  catalog.available.set("owner-b", bundled)
})

describe("Studio account theme gallery", () => {
  it("shows exact account designs with preview/use actions and no borrowed game covers", () => {
    const html = render()

    expect(html).toContain('data-testid="studio-theme-designs"')
    expect(visibleRefs(html)).toEqual([...bundled, external].map(ref))
    expect(html).toContain('data-theme-source="installed"')
    expect(html).toContain("<h3>My account design</h3>")
    expect(html).toContain("<bdi>2.3.0</bdi>")
    expect(html).toContain("Use this theme")
    expect(html).toContain('class="studio-theme-thumbnail"')
    expect(html).not.toContain("<img")
    for (const definition of bundled) {
      expect(html).toContain(
        renderToStaticMarkup(
          createElement(
            "h3",
            null,
            showThemeText(definition, definition.nameKey, "en", (key) => key),
          ),
        ),
      )
    }

    catalog.owner = "owner-b"
    const otherAccount = render()

    expect(visibleRefs(otherAccount)).toEqual(bundled.map(ref))
    expect(otherAccount).not.toContain("My account design")
    expect(otherAccount).not.toContain("/media/account_gallery_2_3_0.png")
    expect(showThemeRegistry.get(external.id, external.version)).toBeUndefined()
  })

  it("keeps an installed version of a bundled family distinct from its built-in preview", () => {
    const updated = installed(source.id, "19.0.0", "My classic edition")
    catalog.available.set("owner-a", [...bundled, updated])

    const html = render()

    expect(visibleRefs(html)).toContain(ref(source))
    expect(visibleRefs(html)).toContain(ref(updated))
    expect(html).toContain(
      'data-theme-version="19.0.0" data-theme-source="installed"',
    )
    expect(html).toContain("<h3>My classic edition</h3>")
  })

  it("searches the design name while customer game titles remain only selection inputs", () => {
    const html = renderToStaticMarkup(
      createElement(StudioThemeDesigns, {
        accountId: catalog.owner,
        search: "My account design",
        games: [{ id: "customer-game", subject: "Unrelated game name" }],
      }),
    )
    expect(visibleRefs(html)).toEqual([ref(external)])
    expect(html).not.toContain("Unrelated game name")
  })

  it("keeps the current account designs visible when a refresh fails and offers retry", () => {
    catalog.failed = true

    const html = render()

    expect(html).toContain('role="alert"')
    expect(html).toContain("extensions:themes.catalogUnavailable")
    expect(html).toContain("extensions:conflict.reload")
    expect(visibleRefs(html)).toContain(ref(external))
  })
})
