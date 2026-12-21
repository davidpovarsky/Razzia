import {
  createContext,
  destroyContext,
  domToBlob,
  type Context,
  type Options,
} from "modern-screenshot"

/** Copy actual computed styles without constructing a helper iframe. */
class FullComputedStyles extends Map<string, Map<string, string>> {
  override has(key: string) {
    if (!super.has(key)) {
      this.set(key, new Map<string, string>())
    }

    return true
  }
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException("Capture cancelled", "AbortError")
}

export function untilAborted<T>(
  pending: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) {
    void pending.catch(() => undefined)

    return Promise.reject(abortError(signal))
  }

  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(abortError(signal))
    signal.addEventListener("abort", cancel, { once: true })
    void pending
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", cancel))
  })
}

export function captureBlobDataUrl(
  blob: Blob,
  signal: AbortSignal,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const cancel = () => reader.abort()
    const cleanup = () => signal.removeEventListener("abort", cancel)
    reader.onload = () => {
      cleanup()

      if (typeof reader.result === "string") {
        resolve(reader.result)
      } else {
        reject(new Error("Capture asset unavailable"))
      }
    }
    reader.onerror = () => {
      cleanup()
      reject(new Error("Capture asset unavailable"))
    }
    reader.onabort = () => {
      cleanup()
      reject(abortError(signal))
    }

    if (signal.aborted) {
      reject(abortError(signal))

      return
    }

    signal.addEventListener("abort", cancel, { once: true })
    reader.readAsDataURL(blob)
  })
}

function fontRules(element: HTMLElement) {
  const sheets = new Set<CSSStyleSheet>(element.ownerDocument.styleSheets)
  const addRoot = (root: Document | ShadowRoot) => {
    for (const sheet of root.adoptedStyleSheets) {
      sheets.add(sheet)
    }
    for (const node of root.querySelectorAll<
      HTMLStyleElement | HTMLLinkElement
    >("style,link[rel=stylesheet]")) {
      if (node.sheet) {
        sheets.add(node.sheet)
      }
    }
  }
  addRoot(element.ownerDocument)
  const containingRoot = element.getRootNode()

  if (containingRoot instanceof ShadowRoot) {
    addRoot(containingRoot)
  }

  const roots: Element[] = [element]
  for (let index = 0; index < roots.length; index += 1) {
    const node = roots.at(index)

    if (!node) {
      continue
    }

    if (node.shadowRoot) {
      addRoot(node.shadowRoot)
      roots.push(...node.shadowRoot.children)
    }

    roots.push(...node.children)

    if (roots.length > 10_000) {
      throw new Error("Capture node budget exceeded")
    }
  }
  const result: Array<{ text: string; base: string }> = []
  const visit = (rules: CSSRuleList, base: string) => {
    for (const rule of rules) {
      if (rule.constructor.name === "CSSFontFaceRule") {
        result.push({ text: rule.cssText, base })
      } else if (rule.constructor.name === "CSSImportRule") {
        const imported = (rule as CSSImportRule).styleSheet

        if (imported) {
          visit(imported.cssRules, imported.href ?? base)
        }
      } else if ("cssRules" in rule) {
        visit((rule as CSSGroupingRule).cssRules, base)
      }
    }
  }
  for (const sheet of sheets) {
    visit(sheet.cssRules, sheet.href ?? element.ownerDocument.baseURI)
  }

  if (result.length > 256) {
    throw new Error("Capture font budget exceeded")
  }

  return result
}

async function embeddedFontCss(
  element: HTMLElement,
  options: Options,
  signal: AbortSignal,
): Promise<string> {
  const rules =
    options.font && options.font.cssText
      ? [{ text: options.font.cssText, base: element.ownerDocument.baseURI }]
      : fontRules(element)
  const assets = new Map<string, string>()
  let size = 0
  const output: string[] = []
  for (const rule of rules) {
    let css = rule.text
    const matches = Array.from(
      css.matchAll(/url\(\s*(?:(["'])(.*?)\1|([^)]*))\s*\)/gu),
    )
    for (const match of matches) {
      const raw = (match.at(2) ?? match.at(3) ?? "").trim()

      if (!raw || raw.startsWith("data:")) {
        continue
      }

      const url = new URL(raw, rule.base).href
      let data = assets.get(url)

      if (data === undefined) {
        signal.throwIfAborted()

        if (assets.size >= 128) {
          throw new Error("Capture font asset budget exceeded")
        }

        // Font assets are read sequentially to bound capture memory.
        // oxlint-disable-next-line no-await-in-loop
        const provided = await options.fetchFn?.(url)

        if (typeof provided === "string") {
          data = provided
        } else {
          // oxlint-disable-next-line no-await-in-loop -- Each admitted font is bounded before the next is fetched.
          const response = await fetch(url, {
            ...options.fetch?.requestInit,
            signal,
          })

          if (!response.ok) {
            throw new Error("Capture font unavailable")
          }

          // oxlint-disable-next-line no-await-in-loop -- Bound the current asset before advancing the queue.
          const blob = await response.blob()

          if (blob.size > 5_000_000) {
            throw new Error("Capture font asset budget exceeded")
          }

          // oxlint-disable-next-line no-await-in-loop -- Conversion retains only the current asset and admitted data URL.
          data = await captureBlobDataUrl(blob, signal)
        }

        if (!data.startsWith("data:")) {
          throw new Error("Capture font is not embedded")
        }

        assets.set(url, data)
      }

      css = css.replaceAll(match[0], `url("${data}")`)
    }
    size += css.length

    if (size > 4_000_000) {
      throw new Error("Capture font budget exceeded")
    }

    output.push(css)
  }

  return output.join("\n") || "/* System fonts */"
}

/** Rasterize only this document; admitted iframe pixels must be substituted by its owner. */
export async function rasterizePreview(
  element: HTMLElement,
  options: Options,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()
  const contexts = new Set<Context<HTMLElement>>()
  const filter = (node: Node) => {
    signal.throwIfAborted()

    if (options.filter && !options.filter(node)) {
      return false
    }

    if (node.nodeType === 1 && (node as Element).tagName === "IFRAME") {
      throw new Error("Capture requires an admitted frame raster")
    }

    return true
  }
  await untilAborted(element.ownerDocument.fonts.ready, signal)
  const font =
    options.font === false
      ? false
      : {
          ...options.font,
          cssText: await untilAborted(
            embeddedFontCss(element, options, signal),
            signal,
          ),
        }
  const prepared = createContext(element, {
    ...options,
    font,
    filter,
    maximumCanvasSize: 1920 * 1080,
    timeout: Math.min(options.timeout ?? 5000, 5000),
    features:
      options.features === false
        ? false
        : {
            copyScrollbar: false,
            ...(typeof options.features === "object" ? options.features : {}),
          },
  }).then((value) => {
    if (signal.aborted) {
      destroyContext(value)
      throw abortError(signal)
    }

    contexts.add(value)
    value.defaultComputedStyles = new FullComputedStyles()

    return value
  })

  try {
    const ready = await untilAborted(prepared, signal)
    const blob = await untilAborted(domToBlob(ready), signal)
    signal.throwIfAborted()

    return blob
  } finally {
    for (const context of contexts) {
      destroyContext(context)
    }
  }
}
