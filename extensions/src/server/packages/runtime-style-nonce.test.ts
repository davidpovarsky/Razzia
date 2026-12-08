import { describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { sandboxDocument } from "./runtime-access"

describe("isolated renderer style nonce", () => {
  it("permits generated style elements while retaining exact script hashes and blocked network", () => {
    const js = "document.body.dataset.ready='yes'",
      css = "body{margin:0}"
    const result = sandboxDocument(js, css, "https://tadazz.example")
    const nonce =
      /name="tadazz-style-nonce" content="([A-Za-z0-9_-]{24})"/u.exec(
        result.html,
      )?.[1]
    expect(nonce).toBeTruthy()
    expect(result.csp).toContain(
      "style-src 'sha256-" +
        createHash("sha256").update(css).digest("base64") +
        "' 'nonce-" +
        nonce +
        "';",
    )
    expect(result.csp).toContain(
      "script-src 'sha256-" +
        createHash("sha256").update(js).digest("base64") +
        "';",
    )
    expect(result.csp).toContain("connect-src 'none'")
    expect(result.csp).toContain("media-src 'none'")
    expect(result.csp).toContain("frame-src 'none'")
    expect(result.csp).toContain("frame-ancestors https://tadazz.example;")
    expect(result.csp).not.toMatch(/script-src[^;]*nonce/u)
    expect(result.csp).not.toMatch(/style-src [^;]*unsafe-inline/u)
  })
  it("generates a different nonce for every delivered document", () => {
    const first = sandboxDocument("void 0", "", "https://tadazz.example")
    const second = sandboxDocument("void 0", "", "https://tadazz.example")
    expect(first.html).not.toBe(second.html)
    expect(first.csp).not.toBe(second.csp)
  })
})
