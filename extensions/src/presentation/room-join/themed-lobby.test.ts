import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { previewCaller } from "../show-library-preview/preview-room"
import { resolveRoomJoin } from "./contract"
import { ThemedLobby } from "./themed-lobby"
import { lobbyBoardDensity, lobbyBoardTitle } from "./live-players"
import {
  hasPaintedShowName,
  lobbyArtwork,
  lobbySkin,
} from "./themed-lobby-skin"

const THEMES = [
  ["staff-party", "1.2.0"],
  ["family-mixup", "1.1.0"],
  ["perfect-pair", "1.2.0"],
] as const

const resolve = (id: string, version: string) =>
  resolveShowTheme({
    selection: { id, version, overrides: {} },
    role: "manager",
  })

describe("themed join screen", () => {
  it("gives each theme its own artwork, colours and board title", () => {
    const themes = THEMES.map(([id, version]) => resolve(id, version))
    expect(new Set(themes.map((theme) => lobbyArtwork(theme))).size).toBe(3)
    expect(new Set(themes.map((theme) => lobbySkin(theme).accent)).size).toBe(3)
    expect(lobbyBoardTitle("staff-party")[1]).toBe("Staffroom register")
    expect(lobbyBoardTitle("unknown")[1]).toBe("Audience board")
  })

  it("keeps a background the host chose instead of the theme picture", () => {
    const theme = resolve("perfect-pair", "1.2.0")
    const custom = {
      ...theme,
      slots: {
        ...theme.slots,
        lobby: { ...theme.slots.lobby, mediaUrl: "/uploads/own.png" },
      },
    }
    expect(lobbyArtwork(theme)).toBeTruthy()
    expect(lobbyArtwork(custom)).toBeUndefined()
  })

  it("crops only pictures with another show name painted on them", () => {
    expect(hasPaintedShowName("/x/originals/royal-quiz/1.1.0/b.webp")).toBe(
      true,
    )
    expect(hasPaintedShowName("/x/celebrations/perfect-pair/a.webp")).toBe(
      false,
    )
  })

  it("uses larger plates for a small audience and 30 to a page for a large one", () => {
    expect([1, 12, 30, 100].map(lobbyBoardDensity)).toEqual([
      "few",
      "some",
      "full",
      "full",
    ])
  })

  // Goldy: the phone number is the largest item, the PIN the second.
  it("derives the PIN size from the phone size so it can never be larger", () => {
    const css = readFileSync(
      new URL("./themed-lobby.css", import.meta.url),
      "utf8",
    )
    const ratio =
      /--join-pin-size: calc\(var\(--join-phone-size\) \* ([\d.]+)\)/u.exec(css)
    expect(Number(ratio?.[1])).toBeLessThan(1)
    expect(css).toContain("prefers-reduced-motion: reduce")
  })

  it("previews a realistic audience with unique callers", () => {
    const names = Array.from({ length: 100 }, (_, index) =>
      previewCaller(index, false),
    )
    expect(new Set(names).size).toBe(100)
    expect(names.some((name) => name.startsWith("••••"))).toBe(true)
    expect(names.some((name) => name.length > 30)).toBe(true)
  })

  it("says in words that a locked room is closed", () => {
    const render = (locked: boolean) =>
      renderToStaticMarkup(
        createElement(ThemedLobby, {
          join: resolveRoomJoin({
            origin: "https://example.test",
            inviteCode: "123456",
            role: "spectator",
            directory: {
              joinMode: "phone-only",
              showPin: true,
              dialNumber: "+442079460000",
            },
            connectedCount: 0,
            locked,
          }),
          instructions: [],
          waiting: "",
          tx: (_key: string, fallback: string) => fallback,
        }),
      )
    expect(render(false)).toContain("Stay on the line.")
    expect(render(false)).not.toContain("tdz-lobby__locked")
    expect(render(true)).toContain("tdz-lobby__locked")
    expect(render(true)).not.toContain("Stay on the line.")
  })
})
