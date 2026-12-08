import { parse } from "@babel/parser"
import { runInNewContext } from "node:vm"
import { describe, expect, it } from "vitest"
import { injectPackageHeavyWorkload } from "./package-heavy-workload"
import { packageThemeSource } from "./package-theme-source"

function firstStageExpression(source: string): string {
  const stage = parse(source, {
    sourceType: "module",
    plugins: ["typescript", "jsx"],
  }).program.body.find(
    (node) =>
      node.type === "ExportDefaultDeclaration" &&
      node.declaration.type === "FunctionDeclaration" &&
      node.declaration.id?.name === "Stage",
  )

  if (
    stage?.type !== "ExportDefaultDeclaration" ||
    stage.declaration.type !== "FunctionDeclaration"
  ) {
    throw new Error("Missing generated Stage function")
  }

  const first = stage.declaration.body.body.at(0)

  if (
    first?.type !== "ExpressionStatement" ||
    first.start === null ||
    first.start === undefined ||
    first.end === null ||
    first.end === undefined
  ) {
    throw new Error("Heavy workload must be the first Stage expression")
  }

  return source.slice(first.start, first.end)
}

describe("generated package heavy workload", () => {
  it("instruments the actual ThemeStage fixture without changing other source", () => {
    const original = packageThemeSource("chromium-heavy-1796741284275")
    expect(original).toContain("return <ThemeStage")
    expect(original).not.toContain("return <main")
    const instrumented = injectPackageHeavyWorkload(original)
    expect(instrumented).not.toBe(original)
    const effect = firstStageExpression(instrumented)
    expect(effect).toMatch(/^React\.useEffect\(/u)
    expect(instrumented.split(effect)).toHaveLength(2)
    expect(instrumented.replace(`  ${effect}\n`, "")).toBe(original)
  })

  it("rejects a missing generated Stage entry before producing source", () => {
    const renamed = packageThemeSource("webkit-heavy-missing").replace(
      "export default function Stage(",
      "export default function RenamedStage(",
    )

    expect(() => injectPackageHeavyWorkload(renamed)).toThrow(
      /^Expected one generated Stage entry for heavy workload; found 0$/u,
    )
  })

  it("rejects an ambiguous generated Stage entry before producing source", () => {
    const duplicate = `${packageThemeSource("webkit-heavy-duplicate")}\nexport default function Stage(sdk: ThemeSDK) {\n}\n`

    expect(() => injectPackageHeavyWorkload(duplicate)).toThrow(
      /^Expected one generated Stage entry for heavy workload; found 2$/u,
    )
  })

  it("rejects reinstrumentation instead of doubling the workload", () => {
    const instrumented = injectPackageHeavyWorkload(
      packageThemeSource("chromium-heavy-existing"),
    )

    expect(() => injectPackageHeavyWorkload(instrumented)).toThrow(
      /^Generated Stage already contains the heavy workload$/u,
    )
  })

  it("schedules the original 60ms work every 500ms and clears it on unmount", () => {
    const expression = firstStageExpression(
      injectPackageHeavyWorkload(packageThemeSource("webkit-heavy-timing")),
    )
    const intervals: Array<{ callback: () => void; delay: number }> = []
    const dependencies: unknown[] = []
    const readings: number[] = []
    const cleared: number[] = []
    let nextReading = 100
    const lifecycle: { cleanup?: () => void } = {}
    runInNewContext(
      expression,
      {
        React: {
          useEffect(effect: () => () => void, values: unknown[]) {
            dependencies.push(values)
            lifecycle.cleanup = effect()
          },
        },
        setInterval(callback: () => void, delay: number) {
          intervals.push({ callback, delay })

          return 17
        },
        clearInterval(id: number) {
          cleared.push(id)
        },
        performance: {
          now() {
            const value = nextReading
            nextReading += 1
            readings.push(value)

            return value
          },
        },
      },
      { timeout: 100 },
    )
    expect(dependencies).toEqual([[]])
    expect(intervals).toHaveLength(1)
    const interval = intervals.at(0)

    if (!interval) {
      throw new Error("Missing heavy workload interval")
    }

    expect(interval.delay).toBe(500)
    expect(readings).toEqual([])
    runInNewContext("tick()", { tick: interval.callback }, { timeout: 100 })
    expect(readings).toEqual(Array.from({ length: 61 }, (_, i) => 100 + i))
    readings.length = 0
    nextReading = 1000
    runInNewContext("tick()", { tick: interval.callback }, { timeout: 100 })
    expect(readings).toEqual(Array.from({ length: 61 }, (_, i) => 1000 + i))
    expect(cleared).toEqual([])
    expect(lifecycle.cleanup).toBeTypeOf("function")

    if (!lifecycle.cleanup) {
      throw new Error("Missing heavy workload cleanup")
    }

    lifecycle.cleanup()
    expect(cleared).toEqual([17])
  })
})
