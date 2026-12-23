import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import Wait from "./Wait"

describe("player waiting page", () => {
  // White text on the light Family and Big 12 pictures could not be read.
  it("keeps the text and the spinner on one dark plate", () => {
    const html = renderToStaticMarkup(
      createElement(Wait, { data: { text: "game:waitingForPlayers" } }),
    )
    const plate = html.slice(html.indexOf("bg-black/75"))
    expect(plate).toContain("text-white")
    expect(plate).toContain("<svg")
    expect(plate).toContain("game:waitingForPlayers")
  })
})
