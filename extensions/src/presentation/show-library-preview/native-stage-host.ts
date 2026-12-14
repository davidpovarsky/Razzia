/**
 * Surface the renderer's own layout capability across its ShadowRoot boundary.
 * The viewer may size an admitted native stage; this bridge never admits a theme.
 */
export function bridgeNativeStageHost(
  host: HTMLElement,
  target: HTMLElement,
): () => void {
  const owner = host.ownerDocument.defaultView

  if (!owner) {
    return () => undefined
  }

  const previousCapability = host.getAttribute("data-native-responsive")
  const boundary = host.closest<HTMLElement>("[data-native-layout-host]")
  const syncBoundary = () => {
    if (boundary?.getAttribute("data-native-layout-host") === "fixed") {
      target.setAttribute("data-native-layout-host", "fixed")
    } else {
      target.removeAttribute("data-native-layout-host")
    }
  }
  const syncCapability = () => {
    if (target.querySelector('[data-native-responsive="portrait"]')) {
      host.setAttribute("data-native-responsive", "portrait")
    } else {
      host.removeAttribute("data-native-responsive")
    }
  }
  const capabilityObserver = new owner.MutationObserver(syncCapability)
  capabilityObserver.observe(target, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-native-responsive"],
  })
  const boundaryObserver = new owner.MutationObserver(syncBoundary)

  if (boundary) {
    boundaryObserver.observe(boundary, {
      attributes: true,
      attributeFilter: ["data-native-layout-host"],
    })
  }

  syncBoundary()
  syncCapability()

  return () => {
    capabilityObserver.disconnect()
    boundaryObserver.disconnect()

    if (previousCapability === null) {
      host.removeAttribute("data-native-responsive")
    } else {
      host.setAttribute("data-native-responsive", previousCapability)
    }

    target.removeAttribute("data-native-layout-host")
  }
}
