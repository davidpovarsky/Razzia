import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import LobbyPresentationSettings from "./LobbyPresentationSettings"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const checkbox = (props: Parameters<typeof LobbyPresentationSettings>[0]) =>
  renderToStaticMarkup(createElement(LobbyPresentationSettings, props)).match(
    /<input[^>]*type="checkbox"[^>]*>/u,
  )?.[0] ?? ""

describe("lobby PIN settings", () => {
  it.each(["phone-only", "web-only", "both"] as const)(
    "defaults to checked with no saved preference in %s",
    (joinMode) =>
      expect(checkbox({ value: { joinMode }, onChange: () => {} })).toContain(
        'checked=""',
      ),
  )
  it("keeps a live shared line checked and disabled despite a legacy false value", () => {
    const input = checkbox({
      value: { joinMode: "phone-only", phoneRegion: "uk", showPin: false },
      onChange: () => {},
      pinRequired: true,
    })
    expect(input).toContain('checked=""')
    expect(input).toContain('disabled=""')
  })
  it("keeps the Studio verified shared-line selection checked and disabled", () => {
    const input = checkbox({
      value: { joinMode: "phone-only", phoneRegion: "uk", showPin: false },
      onChange: () => {},
      verifiedLinesOnly: true,
    })
    expect(input).toContain('checked=""')
    expect(input).toContain('disabled=""')
  })
  it("preserves a chosen nonshared-line or web-only hidden preference", () => {
    for (const value of [
      {
        joinMode: "phone-only" as const,
        dialNumber: "+442079460099",
        showPin: false,
      },
      { joinMode: "web-only" as const, showPin: false },
    ]) {
      const input = checkbox({
        value,
        onChange: () => {},
        verifiedLinesOnly: true,
      })
      expect(input).not.toContain('checked=""')
      expect(input).not.toContain('disabled=""')
    }
  })
})
