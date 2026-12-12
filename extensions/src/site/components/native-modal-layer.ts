/** Register native modal order explicitly, including viewers inside shadow roots. */
export interface NativeModalLayer {
  dialog: HTMLDialogElement
  host: HTMLDivElement
}

const layers: NativeModalLayer[] = []
const listeners = new Set<() => void>()
let current: NativeModalLayer | null = null

const publish = () => {
  let next: NativeModalLayer | null = null

  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index]
    const { dialog, host } = layer

    if (dialog.isConnected && host.isConnected && dialog.matches(":modal")) {
      next = layer

      break
    }
  }

  if (next === current) {
    return
  }

  current = next
  for (const listener of listeners) {
    listener()
  }
}

export const nativeModalLayerSnapshot = () => current

export const nativeModalLayerServerSnapshot = () => null

export const subscribeNativeModalLayer = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/** The returned cleanup owns only this registration, never a newer modal. */
export function registerNativeModalLayer(
  dialog: HTMLDialogElement,
  host: HTMLDivElement,
) {
  if (!dialog.open || !dialog.matches(":modal")) {
    return () => undefined
  }

  const layer = { dialog, host }
  layers.push(layer)
  const release = () => {
    const index = layers.indexOf(layer)

    if (index !== -1) {
      layers.splice(index, 1)
    }

    dialog.removeEventListener("close", closed)
    publish()
  }
  const closed = () => {
    // A queued close from a close/reopen must not retire the new modal layer.
    if (!dialog.open || !dialog.matches(":modal")) {
      release()
    }
  }
  dialog.addEventListener("close", closed)
  publish()

  return release
}
