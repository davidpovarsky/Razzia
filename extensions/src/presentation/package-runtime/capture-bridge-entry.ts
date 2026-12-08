import { installPackageCaptureBridge } from "./capture-bridge"

const raw = document.querySelector<HTMLMetaElement>(
  'meta[name="tadazz-capture-parents"]',
)?.content

if (raw) {
  try {
    const parents: unknown = JSON.parse(decodeURIComponent(raw))

    if (
      Array.isArray(parents) &&
      parents.every((origin) => typeof origin === "string")
    ) {
      installPackageCaptureBridge(parents)
    }
  } catch {
    // An absent or invalid trusted document configuration grants no capture channel.
  }
}
