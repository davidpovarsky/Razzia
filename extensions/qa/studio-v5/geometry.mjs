import assert from "node:assert/strict"

// Real measured bounds. Offscreen vertical content is permitted when reachable.
// Hidden/inert controls never count toward expected fields. Native text input
// scrollWidth is intentionally excluded: scrolling a long value is legitimate.
//
export function measureGeometry(
  page,
  {
    mode: requestedMode,
    kind: requestedKind,
    requireFields: verifyInputs = true,
  } = {},
) {
  return page.evaluate(
    ({ mode, kind, requireFields }) => {
      const visible = (n) => {
        if (!(n instanceof HTMLElement) || n.closest("[hidden],[inert]")) {
          return false
        }

        if (n.closest("details:not([open])") && !n.closest("summary")) {
          return false
        }

        const s = getComputedStyle(n),
          r = n.getBoundingClientRect()

        return (
          s.display !== "none" &&
          s.visibility !== "hidden" &&
          r.width > 0 &&
          r.height > 0 &&
          !n.classList.contains("sr-only")
        )
      }
      const rect = (n) => {
        const r = n.getBoundingClientRect()

        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        }
      }
      const selector =
        mode === "simple"
          ? '[data-testid="simple-card-fields"]'
          : '[data-testid="editor-panel-edit"]'
      const root = document.querySelector(selector)
      const problems = [],
        fields = [],
        r = root ? rect(root) : null

      if (!root || !visible(root)) {
        problems.push({ code: "missing-visible-edit-fields", selector })
      }

      const candidates = root
        ? [
            ...root.querySelectorAll(
              'input:not([type="hidden"]),textarea,select,button,label,summary,h1,h2,h3,h4,legend,[role="tab"],[role="combobox"]',
            ),
          ].filter(visible)
        : []
      for (const node of candidates) {
        const b = rect(node),
          style = getComputedStyle(node)
        const info = {
          tag: node.tagName,
          id:
            node.getAttribute("data-testid") ||
            node.getAttribute("name") ||
            null,
          label: (node.getAttribute("aria-label") || node.textContent || "")
            .trim()
            .slice(0, 90),
          ...b,
        }
        fields.push(info)
        const insetLeft =
            r.left + parseFloat(getComputedStyle(root).borderLeftWidth || 0),
          insetRight =
            r.right - parseFloat(getComputedStyle(root).borderRightWidth || 0)

        if (b.left < insetLeft - 1.5 || b.right > insetRight + 1.5) {
          problems.push({ code: "field-outside-panel", ...info, panel: r })
        }

        let ancestor = node.parentElement

        while (ancestor && ancestor !== root.parentElement) {
          const a = getComputedStyle(ancestor),
            ar = rect(ancestor)

          if (
            ["hidden", "clip", "auto", "scroll"].includes(a.overflowX) &&
            (b.left < ar.left - 1.5 || b.right > ar.right + 1.5)
          ) {
            problems.push({
              code: "horizontal-ancestor-clipping",
              ...info,
              ancestor: ancestor.className,
              ancestorRect: ar,
            })
          }

          ancestor = ancestor.parentElement
        }

        if (
          !["INPUT", "TEXTAREA", "SELECT"].includes(node.tagName) &&
          node.clientWidth &&
          node.scrollWidth > node.clientWidth + 2
        ) {
          problems.push({
            code: "control-text-overflow",
            ...info,
            clientWidth: node.clientWidth,
            scrollWidth: node.scrollWidth,
          })
        }

        if (
          (["TEXTAREA", "SELECT"].includes(node.tagName) ||
            (node.tagName === "INPUT" &&
              ![
                "checkbox",
                "radio",
                "range",
                "color",
                "file",
                "button",
                "submit",
              ].includes(node.type))) &&
          innerWidth <= 600 &&
          parseFloat(style.fontSize) < 15.99
        ) {
          problems.push({
            code: "small-mobile-input-text",
            ...info,
            fontSize: style.fontSize,
          })
        }
      }
      const textFields = candidates.filter((n) =>
        ["INPUT", "TEXTAREA", "SELECT"].includes(n.tagName),
      )

      if (requireFields && !textFields.length) {
        problems.push({ code: "no-visible-input-fields", kind })
      }

      if (document.documentElement.scrollWidth > innerWidth + 1.5) {
        problems.push({
          code: "page-horizontal-overflow",
          scrollWidth: document.documentElement.scrollWidth,
          width: innerWidth,
        })
      }

      if (root && root.clientWidth && root.scrollWidth > root.clientWidth + 2) {
        problems.push({
          code: "panel-horizontal-overflow",
          clientWidth: root.clientWidth,
          scrollWidth: root.scrollWidth,
        })
      }

      const controls = {}
      for (const id of [
        "editor-save-btn",
        "editor-exit-btn",
        "studio-mode-simple",
        "studio-mode-advanced",
        "studio-tab-participants",
        "studio-tab-launch",
      ]) {
        const n = document.querySelector(`[data-testid="${id}"]`)
        controls[id] = n && visible(n) ? rect(n) : null

        if (
          [
            "editor-save-btn",
            "editor-exit-btn",
            "studio-mode-simple",
            "studio-mode-advanced",
          ].includes(id) &&
          !controls[id]
        ) {
          problems.push({ code: "primary-control-hidden", id })
        }

        if (
          controls[id] &&
          (controls[id].left < -1 || controls[id].right > innerWidth + 1)
        ) {
          problems.push({
            code: "primary-control-outside-viewport",
            id,
            ...controls[id],
          })
        }
      }
      let center = null

      if (mode === "advanced") {
        const frame = document.querySelector(
          '[data-testid="studio-stage-frame"]',
        )
        const parent = document.querySelector(
          '[data-testid="editor-workspace-canvas"]',
        )

        if (frame && parent && visible(frame) && visible(parent)) {
          const f = rect(frame),
            p = rect(parent)
          center = {
            delta: Math.abs((f.left + f.right - p.left - p.right) / 2),
            frame: f,
            parent: p,
          }

          if (innerWidth >= 1280 && center.delta > 3) {
            problems.push({ code: "stage-not-centered", ...center })
          }
        }
      }

      return {
        mode,
        kind,
        viewport: { width: innerWidth, height: innerHeight },
        direction: document.documentElement.dir,
        panel: r,
        fieldCount: fields.length,
        inputCount: textFields.length,
        controls,
        center,
        problems,
        fields,
      }
    },
    { mode: requestedMode, kind: requestedKind, requireFields: verifyInputs },
  )
}

export function assertGeometry(result) {
  assert.equal(
    result.problems.length,
    0,
    JSON.stringify(result.problems.slice(0, 18)),
  )
  assert(result.inputCount > 0, "A real visible form was inspected")
}

export async function scrollAllFields(page, rootSelector) {
  const root = page.locator(rootSelector)
  const targets = root.locator(
    'input:not([type="hidden"]),textarea,select,button,summary',
  )
  const checked = []
  for (let i = 0; i < (await targets.count()); i += 1) {
    const n = targets.nth(i)

    if (
      !(await n.isVisible()) ||
      (await n.evaluate(
        (el) =>
          Boolean(el.closest("[inert],details:not([open])")) &&
          !el.closest("summary"),
      ))
    ) {
      continue
    }

    await n.scrollIntoViewIfNeeded()
    const ok = await n.evaluate((el) => {
      const r = el.getBoundingClientRect()

      if (r.width < 1 || r.height < 1) {
        return false
      }

      const x = Math.max(0, Math.min(innerWidth - 1, (r.left + r.right) / 2)),
        y = Math.max(0, Math.min(innerHeight - 1, (r.top + r.bottom) / 2))
      const hit = document.elementFromPoint(x, y)

      return (
        r.left >= -1 &&
        r.right <= innerWidth + 1 &&
        r.top >= -1 &&
        r.bottom <= innerHeight + 1 &&
        (hit === el || el.contains(hit) || hit?.contains(el))
      )
    })
    assert(
      ok,
      `Field is not scrollable into usable viewport: ${await n.evaluate(
        (el) =>
          el.getAttribute("data-testid") ||
          el.getAttribute("name") ||
          el.textContent?.slice(0, 80),
      )}`,
    )
    checked.push(i)
  }
  assert(checked.length > 0, "No fields checked")

  return checked.length
}
