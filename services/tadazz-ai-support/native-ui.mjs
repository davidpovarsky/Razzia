// Admission for the existing OpenUI library, not an alternate renderer.
// A bounded declarative subset only: strings, arrays, references and known calls.
const componentNames = new Set([
  "SupportCard",
  "Text",
  "Steps",
  "Checklist",
  "Navigate",
  "LiveFact",
  "Choice",
  "Comparison",
])
const safeText = (value, max = 240) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  !/https?:|www\.|<\/?[a-z]/iu.test(value) &&
  !value.includes("\0")

export function validNativeUi(source, navigationIds = [], factIds = []) {
  return Boolean(parseNativeUi(source, navigationIds, factIds))
}

export function parseNativeUi(source, navigationIds = [], factIds = []) {
  if (typeof source !== "string" || source.length > 6000 || !source.trim()) {
    return false
  }

  try {
    const tokens = []
    // JSON.parse below rejects raw control characters in quoted tokens.
    const token =
      /\s+|"(?:\\["\\/bfnrt]|\\u[0-9a-fA-F]{4}|[^"\\])*"|[A-Za-z_][A-Za-z0-9_]*|[()[\],=]/gy
    let offset = 0

    while (offset < source.length) {
      token.lastIndex = offset
      const match = token.exec(source)

      if (!match || tokens.length > 768) {
        return false
      }

      offset = token.lastIndex

      if (!/^\s/u.test(match[0])) {
        tokens.push(match[0])
      }
    }

    let at = 0
    const take = (expected) => {
      const takenIndex = at
      at += 1

      if (tokens[takenIndex] !== expected) {
        throw Error("Invalid UI")
      }
    }
    const expression = (depth = 0) => {
      if (depth > 8) {
        throw Error("Deep UI")
      }

      const expressionIndex = at
      at += 1
      const next = tokens[expressionIndex]

      if (!next) {
        throw Error("Incomplete UI")
      }

      if (next.startsWith('"')) {
        return JSON.parse(next)
      }

      if (next === "[") {
        const values = []

        while (tokens[at] !== "]") {
          if (values.length >= 15) {
            throw Error("Large UI")
          }

          values.push(expression(depth + 1))

          if (tokens[at] !== "]") {
            take(",")
          }
        }

        take("]")

        return values
      }

      if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(next)) {
        throw Error("Invalid reference")
      }

      if (tokens[at] !== "(") {
        return { ref: next }
      }

      take("(")
      const args = []

      while (tokens[at] !== ")") {
        if (args.length >= 3) {
          throw Error("Invalid arguments")
        }

        args.push(expression(depth + 1))

        if (tokens[at] !== ")") {
          take(",")
        }
      }

      take(")")

      if (!componentNames.has(next)) {
        throw Error("Unknown component")
      }

      return { name: next, args }
    }
    const declarations = new Map()

    while (at < tokens.length) {
      const declarationIndex = at
      at += 1
      const name = tokens[declarationIndex]

      if (
        !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(name ?? "") ||
        declarations.has(name) ||
        declarations.size >= 32
      ) {
        return false
      }

      take("=")
      declarations.set(name, expression())
    }

    if (declarations.keys().next().value !== "root") {
      return false
    }

    const used = new Set()
    let nodes = 0
    const resolve = (value, stack = new Set()) => {
      nodes += 1

      if (nodes > 192) {
        throw Error("Large UI")
      }

      if (typeof value === "string") {
        return value
      }

      if (Array.isArray(value)) {
        return value.map((item) => resolve(item, stack))
      }

      if (value.ref) {
        if (!declarations.has(value.ref) || stack.has(value.ref)) {
          throw Error("Invalid reference")
        }

        used.add(value.ref)

        return resolve(
          declarations.get(value.ref),
          new Set([...stack, value.ref]),
        )
      }

      return {
        name: value.name,
        args: value.args.map((item) => resolve(item, stack)),
      }
    }
    used.add("root")
    const root = resolve(declarations.get("root"), new Set(["root"]))

    if (
      used.size !== declarations.size ||
      root?.name !== "SupportCard" ||
      root.args.length !== 2 ||
      !safeText(root.args[0]) ||
      !Array.isArray(root.args[1]) ||
      root.args[1].length > 15
    ) {
      return false
    }

    const textItems = (items, max = 12) =>
      Array.isArray(items) &&
      items.length > 0 &&
      items.length <= max &&
      items.every((item) => safeText(item))

    const valid = root.args[1].every((node) => {
      if (!node || typeof node !== "object" || !Array.isArray(node.args)) {
        return false
      }

      const { args } = node

      switch (node.name) {
        case "Text":
          return args.length === 1 && safeText(args[0], 2400)

        case "Steps":

        case "Checklist":
          return args.length === 2 && safeText(args[0]) && textItems(args[1])

        case "Choice":
          return args.length === 1 && safeText(args[0])

        case "Navigate":
          return args.length === 1 && navigationIds.includes(args[0])

        case "LiveFact":
          return args.length === 1 && factIds.includes(args[0])

        case "Comparison":
          return (
            args.length === 3 &&
            safeText(args[0]) &&
            textItems(args[1], 5) &&
            args[1].length >= 2 &&
            Array.isArray(args[2]) &&
            args[2].length <= 10 &&
            args[2].every(
              (row) => textItems(row, 5) && row.length === args[1].length,
            )
          )

        default:
          return false
      }
    })
    return valid ? root : false
  } catch {
    return false
  }
}

// These positional signatures are copied from the qualified library.prompt().
// The model still returns the ordinary grounded JSON answer, with optional UI.
export const nativeUiInstructions = [
  "Only native chat may add openUi, a nullable string containing OpenUI Lang, not HTML or JavaScript.",
  "Keep the plain text answer complete if UI cannot render. UI must use the same cited evidence.",
  "Use only useful components, short strings, at most 6 children, and only the supplied navigation IDs.",
  "No live facts are supplied: do not use LiveFact. No URL, tool, form submission or state-changing action.",
  'Syntax: root = SupportCard("title", [Text("answer"), Steps("steps", ["one", "two"]), Navigate("authorized.id")]).',
  "Each statement is identifier = Expression. Strings are JSON double quoted; arguments are positional.",
  "Expressions are strings, arrays, known component calls or references. Define root first; every reference must resolve.",
  "SupportCard(title: string, children: (Text|Steps|Checklist|Navigate|LiveFact|Choice|Comparison)[])",
  "Text(text: string); Steps(title: string, items: string[]); Checklist(title: string, items: string[])",
  "Navigate(targetId: string); LiveFact(factId: string); Choice(label: string)",
  "Comparison(title: string, headers: string[], rows: string[][])",
  "A Choice is only a follow-up chat message. Checklist state is local. Navigation waits for an explicit user click.",
].join(" ")
