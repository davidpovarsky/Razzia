import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"
import { resolveRoomJoin, type RoomJoin } from "../room-join/contract"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { ShowThemeScope } from "../show-themes/context"
import { NativeClassicLobbyPanel } from "../show-library-preview/native-room-panel"
import { FamilyMixupLobby } from "./FamilyMixupLobby"
import { FamilyShowTitleProvider } from "./FamilyMixupScene"

const showTitle = "בדיקת משפחה פרטית"
const room = {
  origin: "https://show.example.invalid",
  inviteCode: "246810",
  role: "spectator" as const,
  locked: false,
}
const phone = {
  joinMode: "phone-only",
  dialNumber: "+972795550000",
  pinRequired: true,
}

function renderLobby(language: "en" | "he", join: RoomJoin) {
  const { i18n } = previewNativeLabels(language)

  return renderToString(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        FamilyShowTitleProvider,
        { value: showTitle },
        createElement(FamilyMixupLobby, {
          join,
          players: [],
          isManager: false,
          text: "game:waitingForPlayers",
        }),
      ),
    ),
  )
}

describe("Family lobby approved native join hierarchy", () => {
  it.each([
    {
      language: "en",
      heading: "Get the family together!",
      call: "CALL TO JOIN",
      pin: "GAME PIN",
    },
    {
      language: "he",
      heading: "כל המשפחה מתכנסת!",
      call: "חייגו להצטרפות",
      pin: "קוד המשחק",
    },
  ] as const)(
    "shows the approved editable $language labels without a raw waiting key",
    ({ language, heading, call, pin }) => {
      const html = renderLobby(
        language,
        resolveRoomJoin({ ...room, directory: phone }),
      )
      expect(html).toContain(heading)
      expect(html).toContain(call)
      expect(html).toContain(pin)
      expect(html).toContain(showTitle)
      expect(html).not.toContain("game:waitingForPlayers")
      expect(html).not.toContain("Choose a name.")
    },
  )

  it("uses the authoritative Israel-only number and current room PIN", () => {
    const html = renderLobby(
      "he",
      resolveRoomJoin({ ...room, directory: phone }),
    )
    expect(html).toContain("079-555-0000")
    expect(html).toContain("246810")
    expect(html).not.toContain("0330 613 1984")
    expect(html).not.toContain("902435")
    expect(html).not.toContain("data-qr-url")
    expect(html).not.toContain("tadazz-lobby-url")
    expect(html).toContain("family-emblem-jewish-20261203.webp")
  })

  it("retains both configured regions for the shared English template", () => {
    const html = renderLobby(
      "en",
      resolveRoomJoin({
        ...room,
        directory: {
          ...phone,
          dialNumbers: { il: "+972795550000", uk: "+442079460000" },
        },
      }),
    )
    expect(html).toContain("+972 79 555 0000")
    expect(html).toContain("+44 20 7946 0000")
    expect(html).toContain('dir="ltr"')
  })

  it.each([true, undefined])(
    "masks the actual PIN when authoritative lock state is %s",
    (locked) => {
      const html = renderLobby(
        "he",
        resolveRoomJoin({ ...room, locked, directory: phone }),
      )
      expect(html).not.toContain("246810")
      expect(html).not.toContain("data-qr-url")
      expect(html).toContain(locked ? "######" : "—")
    },
  )

  it("retains the native web-only join and encoded QR", () => {
    const html = renderLobby(
      "en",
      resolveRoomJoin({
        ...room,
        directory: { joinMode: "web-only", showQr: true },
      }),
    )
    expect(html).not.toContain("tadazz-lobby-phone")
    expect(html).toContain("show.example.invalid/game")
    expect(html).toContain(
      'data-qr-url="https://show.example.invalid/game?pin=246810"',
    )
    expect(html).toContain("246810")
  })

  it("honours both channels with QR explicitly disabled", () => {
    const html = renderLobby(
      "he",
      resolveRoomJoin({
        ...room,
        directory: { ...phone, joinMode: "both", showQr: false },
      }),
    )
    expect(html).toContain("079-555-0000")
    expect(html).toContain("show.example.invalid/game")
    expect(html).toContain("246810")
    expect(html).not.toContain("data-qr-url")
  })

  it("does not manufacture a number or expose participant contacts", () => {
    const html = renderLobby(
      "he",
      resolveRoomJoin({
        ...room,
        directory: {
          joinMode: "phone-only",
          participants: [{ phoneRaw: "PRIVATE-CONTACT" }],
        },
      }),
    )
    expect(html).not.toContain("PRIVATE-CONTACT")
    expect(html).not.toContain("079-555-0000")
    expect(html).toContain("לא הוגדר מספר טלפון")
  })
})

describe("Family public lobby visibility contract", () => {
  it("respects explicit hidden roster mode even when legacy players are supplied", () => {
    const { i18n } = previewNativeLabels("he")
    const theme = resolveShowTheme({
      selection: { id: "family-mixup", version: "1.1.0" },
      role: "spectator",
    })
    const html = renderToString(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          ShowThemeScope,
          { theme },
          createElement(NativeClassicLobbyPanel, {
            join: resolveRoomJoin({ ...room, directory: phone }),
            isManager: false,
            players: [
              {
                id: "synthetic-hidden",
                username: "Synthetic Hidden Player",
                connected: true,
              },
            ],
            fullShowData: {
              playerDisplay: "hidden",
              roster: [
                {
                  id: "synthetic-hidden",
                  label: "Synthetic Hidden Player",
                  connected: true,
                },
              ],
            },
            tx: (_key, fallback) => fallback,
          }),
        ),
      ),
    )
    expect(html).not.toContain("Synthetic Hidden Player")
    expect(html).not.toContain('data-testid="tadazz-lobby-players"')
    expect(html).not.toContain("fm-lobby-has-details")
  })

  it("retains legacy public player names when no visibility mode was configured", () => {
    const { i18n } = previewNativeLabels("en")
    const theme = resolveShowTheme({
      selection: { id: "family-mixup", version: "1.1.0" },
      role: "spectator",
    })
    const html = renderToString(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          ShowThemeScope,
          { theme },
          createElement(NativeClassicLobbyPanel, {
            join: resolveRoomJoin({ ...room, directory: phone }),
            isManager: false,
            players: [
              {
                id: "synthetic-visible",
                username: "Synthetic Visible Player",
                connected: true,
              },
            ],
            tx: (_key, fallback) => fallback,
          }),
        ),
      ),
    )
    expect(html).toContain("Synthetic Visible Player")
    expect(html).toContain('data-testid="tadazz-lobby-players"')
  })
})
