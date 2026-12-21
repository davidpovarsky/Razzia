/** Read-only paint admission for the original full-card component checkpoints. */
export const FULL_CARD_PAINT_SCHEMA = "tadazz.full-card-result-paint.v1"

export const OPACITY_FLOOR = 0.01

export interface PaintObservation {
  connected: boolean
  documentVisibility: DocumentVisibilityState
  bounds: { x: number; y: number; width: number; height: number }
  viewportIntersection: { width: number; height: number }
  ancestry: Array<{
    tag: string
    display: string
    visibility: string
    opacity: number
    shadowHostBoundary: boolean
  }>
  opacityProduct: number
  chainComplete: boolean
  presented: boolean
}

export interface FullCardPaintSample {
  stagePaint: PaintObservation | null
  cards: Array<{
    width: number
    height: number
    containerWidth: number
    containerHeight: number
    paint?: {
      card: PaintObservation | null
      container: PaintObservation | null
      layer: PaintObservation | null
      label: PaintObservation | null
    }
  }>
}

/** Mirrors the reviewed public-preview composed ancestry rules, without its question-specific selectors. */
export function observeComposedPaint(
  element: Element | null,
): PaintObservation | null {
  if (!element) {
    return null
  }

  const document = element.ownerDocument
  const view = document.defaultView

  if (!view) {
    throw new Error("Original full-card document has no defaultView")
  }

  const bounds = element.getBoundingClientRect()
  const viewportIntersection = {
    width: Math.max(
      0,
      Math.min(bounds.right, view.innerWidth) - Math.max(bounds.left, 0),
    ),
    height: Math.max(
      0,
      Math.min(bounds.bottom, view.innerHeight) - Math.max(bounds.top, 0),
    ),
  }
  const ancestry: PaintObservation["ancestry"] = []
  let node: Element | null = element
  let opacityProduct = 1
  let chainComplete = false
  let presented =
    element.isConnected &&
    document.visibilityState === "visible" &&
    [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) &&
    bounds.width > 0 &&
    bounds.height > 0 &&
    Number.isFinite(viewportIntersection.width) &&
    Number.isFinite(viewportIntersection.height) &&
    viewportIntersection.width > 0 &&
    viewportIntersection.height > 0

  while (node) {
    if (ancestry.length >= 64) {
      throw new Error("Full-card composed paint ancestry exceeded64")
    }

    const style = view.getComputedStyle(node)
    const opacity = Number(style.opacity)
    opacityProduct *= opacity
    const parentRoot = node.getRootNode()
    const shadowHostBoundary: boolean =
      !node.parentElement && parentRoot.nodeType === 11 && "host" in parentRoot
    ancestry.push({
      tag: node.tagName,
      display: style.display,
      visibility: style.visibility,
      opacity,
      shadowHostBoundary,
    })

    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      !Number.isFinite(opacity) ||
      opacity <= OPACITY_FLOOR
    ) {
      presented = false
    }

    chainComplete = node === document.documentElement
    node =
      node.parentElement ??
      (shadowHostBoundary ? (parentRoot as ShadowRoot).host : null)
  }

  presented =
    presented &&
    chainComplete &&
    Number.isFinite(opacityProduct) &&
    opacityProduct > OPACITY_FLOOR

  return {
    connected: element.isConnected,
    documentVisibility: document.visibilityState,
    bounds: {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    },
    viewportIntersection,
    ancestry,
    opacityProduct,
    chainComplete,
    presented,
  }
}

/** A zero-percent INNER fill is valid; this inspects the full wrapper and card. */
export function fullCardPaintIsPresented(
  sample: FullCardPaintSample,
  requireLabels = true,
): boolean {
  return (
    sample.stagePaint?.presented === true &&
    Array.isArray(sample.cards) &&
    sample.cards.length > 0 &&
    sample.cards.every(
      (card) =>
        [
          card.width,
          card.height,
          card.containerWidth,
          card.containerHeight,
        ].every((size) => Number.isFinite(size) && size > 0) &&
        card.paint?.card?.presented === true &&
        card.paint.container?.presented === true &&
        card.paint.layer?.presented === true &&
        (!requireLabels || card.paint.label?.presented === true),
    )
  )
}
