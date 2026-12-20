import { describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { sandboxDocument } from "./runtime-access"
import { sandboxAnswerTypography } from "./sandbox-answer-typography"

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
      `style-src 'sha256-${createHash("sha256")
        .update(css)
        .digest("base64")}' 'nonce-${nonce}';`,
    )
    const scriptPolicy = result.csp
      .split(";")
      .find((entry) => entry.trim().startsWith("script-src"))
    const digest = (source: string) =>
      `'sha256-${createHash("sha256").update(source).digest("base64")}'`
    expect(scriptPolicy).toBe(
      ` script-src ${digest(js)} ${digest(sandboxAnswerTypography)}`,
    )
    expect(result.html).toContain(`<script>${sandboxAnswerTypography}</script>`)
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

  it("hashes the trusted capture bridge separately without widening sandbox access", () => {
    const js = "window.themeLoaded = true"
    const capture = "window.captureLoaded = true"
    const parents = ["https://tadazz.example", "https://chatgpt.com"]
    const result = sandboxDocument(js, "", parents[0], parents, capture)
    const scriptPolicy = result.csp
      .split(";")
      .find((entry) => entry.trim().startsWith("script-src"))
    expect(scriptPolicy).toContain(
      createHash("sha256").update(js).digest("base64"),
    )
    expect(scriptPolicy).toContain(
      createHash("sha256").update(capture).digest("base64"),
    )
    expect(scriptPolicy).not.toMatch(/unsafe-inline|unsafe-eval|nonce/u)
    const configured = /name="tadazz-capture-parents" content="([^"]+)"/u.exec(
      result.html,
    )?.[1]
    expect(JSON.parse(decodeURIComponent(configured ?? ""))).toEqual(parents)
    expect(result.html.indexOf(`<script>${capture}`)).toBeLessThan(
      result.html.indexOf(`<script>${js}`),
    )
    expect(result.csp).toContain("sandbox allow-scripts")
    expect(result.csp).not.toContain("allow-same-origin")
    expect(result.csp).toContain("connect-src 'none'")
    expect(result.csp).toContain("frame-src 'none'")
  })
})
