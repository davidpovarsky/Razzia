import assert from "node:assert/strict"
import test from "node:test"
import {
  observeComposedPaint,
  fullCardPaintIsPresented,
} from "./paint-observation.ts"

// Explicit synthetic DOM-shaped inputs. No browser, renderer, Game or Socket runs.
function fixture() {
  const document = {
    visibilityState: "visible",
    nodeType: 9,
    defaultView: {
      innerWidth: 1280,
      innerHeight: 720,
      getComputedStyle: (node) => node.style,
    },
  }
  function element(parent, bounds = {}) {
    const node = {
      tagName: "DIV",
      nodeType: 1,
      ownerDocument: document,
      parentElement: parent,
      isConnected: true,
      style: { display: "block", visibility: "visible", opacity: "1" },
      bounds: { x: 10, y: 10, width: 300, height: 160, ...bounds },
      getRootNode: () => document,
      getBoundingClientRect() {
        const { x, y, width, height } = this.bounds

        return {
          x,
          y,
          width,
          height,
          left: x,
          top: y,
          right: x + width,
          bottom: y + height,
        }
      },
    }

    return node
  }
  const html = element(null)
  html.tagName = "HTML"
  document.documentElement = html
  const stage = element(html)
  const card = element(stage)
  const container = element(card)
  const layer = element(container)
  const label = element(card, { width: 80, height: 40 })
  const innerFill = element(layer, { width: 0 })
  function sample() {
    return {
      stagePaint: observeComposedPaint(stage),
      cards: [
        {
          width: layer.bounds.width,
          height: layer.bounds.height,
          containerWidth: container.bounds.width,
          containerHeight: container.bounds.height,
          paint: {
            card: observeComposedPaint(card),
            container: observeComposedPaint(container),
            layer: observeComposedPaint(layer),
            label: observeComposedPaint(label),
          },
        },
      ],
    }
  }

  return {
    document,
    element,
    html,
    stage,
    card,
    container,
    layer,
    label,
    innerFill,
    sample,
  }
}

test("positive full-card surface and visible labels qualify", () => {
  const f = fixture()
  assert.equal(fullCardPaintIsPresented(f.sample()), true)
})

test("zero parent dimensions cannot qualify by a relative geometry comparison", () => {
  const f = fixture()
  f.container.bounds.width = 0
  f.layer.bounds.width = 0
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("zero-height card cannot qualify", () => {
  const f = fixture()
  f.card.bounds.height = 0
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("nonfinite geometry cannot qualify", () => {
  const f = fixture()
  f.layer.bounds.width = Number.NaN
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("opacity-zero ancestor cannot qualify with CSS-visible labels", () => {
  const f = fixture()
  f.stage.style.opacity = "0"
  assert.equal(f.label.style.visibility, "visible")
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("combined opacity below the floor cannot qualify", () => {
  const f = fixture()
  f.stage.style.opacity = "0.1"
  f.card.style.opacity = "0.1"
  f.container.style.opacity = "0.1"
  const observed = f.sample()
  assert(observed.cards[0].paint.layer.opacityProduct < 0.01)
  assert.equal(fullCardPaintIsPresented(observed), false)
})

test("composed ancestry crosses a visible ShadowRoot host", () => {
  const f = fixture()
  f.card.parentElement = null
  f.card.getRootNode = () => ({ nodeType: 11, host: f.stage })
  const observed = f.sample()
  assert.equal(
    observed.cards[0].paint.card.ancestry[0].shadowHostBoundary,
    true,
  )
  assert.equal(fullCardPaintIsPresented(observed), true)
})

test("opacity-zero ShadowRoot host cannot qualify", () => {
  const f = fixture()
  f.card.parentElement = null
  f.card.getRootNode = () => ({ nodeType: 11, host: f.stage })
  f.stage.style.opacity = "0"
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

for (const visibility of ["hidden", "collapse"]) {
  test(`${visibility} ancestor cannot qualify`, () => {
    const f = fixture()
    f.stage.style.visibility = visibility
    assert.equal(fullCardPaintIsPresented(f.sample()), false)
  })
}

test("display-none ancestor cannot qualify", () => {
  const f = fixture()
  f.stage.style.display = "none"
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("an off-viewport card cannot qualify", () => {
  const f = fixture()
  f.card.bounds.x = 1300
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("a disconnected card cannot qualify", () => {
  const f = fixture()
  f.card.isConnected = false
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("incomplete composed chain cannot qualify", () => {
  const f = fixture()
  f.card.parentElement = null
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("hidden document cannot qualify", () => {
  const f = fixture()
  f.document.visibilityState = "hidden"
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("missing layer and stage observations cannot qualify", () => {
  const f = fixture()
  const noLayer = f.sample()
  noLayer.cards[0].paint.layer = null
  assert.equal(fullCardPaintIsPresented(noLayer), false)
  const noStage = f.sample()
  noStage.stagePaint = null
  assert.equal(fullCardPaintIsPresented(noStage), false)
})

test("required percentage labels must paint", () => {
  const f = fixture()
  f.label.style.visibility = "hidden"
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("the existing hidden-percentages option does not require label paint", () => {
  const f = fixture()
  f.label.style.visibility = "hidden"
  assert.equal(fullCardPaintIsPresented(f.sample(), false), true)
})

test("a zero-percent inner fill is allowed inside the positive painted wrapper", () => {
  const f = fixture()
  assert.equal(observeComposedPaint(f.innerFill).presented, false)
  assert.equal(fullCardPaintIsPresented(f.sample()), true)
})

test("nonfinite ancestor opacity cannot qualify", () => {
  const f = fixture()
  f.stage.style.opacity = "NaN"
  assert.equal(fullCardPaintIsPresented(f.sample()), false)
})

test("ancestry traversal stays bounded", () => {
  const f = fixture()
  f.stage.parentElement = f.stage
  assert.throws(() => f.sample(), /ancestry exceeded64/u)
})

test("observation neither seeks animations nor writes DOM or styles", () => {
  const f = fixture()
  for (const node of [f.html, f.stage, f.card, f.container, f.layer, f.label]) {
    node.getAnimations = () => {
      throw new Error("Animation access is not read-only paint observation")
    }
    Object.freeze(node.style)
    Object.freeze(node.bounds)
    Object.freeze(node)
  }
  assert.equal(fullCardPaintIsPresented(f.sample()), true)
})
