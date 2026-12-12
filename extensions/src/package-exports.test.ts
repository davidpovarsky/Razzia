import { parse } from "@babel/parser"
import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

const root = resolve(import.meta.dirname, "../..")
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const path = resolve(directory, item.name)

    if (item.isDirectory()) {
      return sourceFiles(path)
    }

    return /\.[cm]?[jt]sx?$/.test(item.name) &&
      !/\.(test|spec|fixture)\./.test(item.name)
      ? [path]
      : []
  })
}

describe("published extension package boundary", () => {
  it("resolves every production workspace import without Vite test aliases", () => {
    const unresolved: string[] = []
    let checked = 0
    for (const directory of ["packages/web/src", "packages/socket/src"]) {
      for (const file of sourceFiles(resolve(root, directory))) {
        const { body } = parse(readFileSync(file, "utf8"), {
          sourceType: "unambiguous",
          plugins: ["typescript", "jsx"],
        }).program
        for (const node of body) {
          if (
            node.type !== "ImportDeclaration" &&
            node.type !== "ExportNamedDeclaration" &&
            node.type !== "ExportAllDeclaration"
          ) {
            continue
          }

          const specifier = node.source?.value

          if (!specifier?.startsWith("@razzia/extensions/")) {
            continue
          }

          if (node.type === "ImportDeclaration") {
            if (node.importKind === "type") {
              continue
            }

            if (
              node.specifiers.length > 0 &&
              node.specifiers.every(
                (item) =>
                  item.type === "ImportSpecifier" && item.importKind === "type",
              )
            ) {
              continue
            }
          } else if (node.exportKind === "type") {
            continue
          }

          checked += 1

          try {
            createRequire(file).resolve(specifier)
          } catch {
            unresolved.push(`${relative(root, file)} -> ${specifier}`)
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100)
    expect(unresolved).toEqual([])
  })
})
