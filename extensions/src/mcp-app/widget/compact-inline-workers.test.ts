import { describe, expect, it } from "vitest"
import { compactInlineWorkers } from "./compact-inline-workers.mjs"

const literal = (bytes: Uint8Array) =>
  `new Blob([new Uint8Array([${bytes.join(",")}])],{type:"text/javascript"})`

const blobBytes = async (source: string) => {
  // oxlint-disable-next-line no-new-func -- Evaluates the literal built above.
  const blob = new Function(`return ${source}`)() as Blob

  return new Uint8Array(await blob.arrayBuffer())
}

describe("inline worker source in the MCP widget", () => {
  it("keeps the exact worker bytes in far less space", async () => {
    const bytes = new TextEncoder().encode(
      '"use strict";\n(() => { const s = `a\\n${1}</script>é😀`; })();'.repeat(
        50,
      ),
    )
    const compact = compactInlineWorkers(literal(bytes))

    expect(compact).not.toContain("Uint8Array")
    expect(compact.length).toBeLessThan(literal(bytes).length / 2)
    expect(await blobBytes(compact)).toEqual(bytes)
  })

  it("leaves binary data untouched", () => {
    const source = literal(new Uint8Array([0, 97, 115, 109, 255, 254]))

    expect(compactInlineWorkers(source)).toBe(source)
  })
})
