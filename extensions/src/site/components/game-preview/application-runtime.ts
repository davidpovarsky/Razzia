import build from "../../../core/show-library/application-preview-build.json" with { type: "json" }
import type { ApplicationPreviewFrame } from "../../../core/show-library/application-preview-schema"
import { managedClientHeaders } from "@razzia/web/lib/managed-client-session"
import { getToken } from "@razzia/web/lib/session"
import { readRuntimeArtifact } from "./runtime-artifact"

export interface ApplicationPreviewMount {
  update(frame: ApplicationPreviewFrame): Promise<void>
  mediaElement(foreground?: boolean): HTMLMediaElement | null
  capturePoster?: (signal: AbortSignal) => Promise<Blob>
  dispose(): void
}

interface NativeModule {
  mount: (
    element: HTMLElement,
    css: string,
    unavailable: () => void,
  ) => ApplicationPreviewMount
}
// Only immutable public application code is reused. Sources, grants, frames,
// stages and callbacks remain per activation and are never stored here.
let loaded: { key: string; module: NativeModule; css: string } | undefined =
  undefined

export async function loadApplicationPreviewRuntime(
  signal: AbortSignal,
  publicExample: boolean | "managed-client" = false,
) {
  if (!build.available) {
    throw new Error("Unbuilt preview runtime")
  }

  const files = build.files as Array<{
    name: string
    bytes: number
    sha256: string
  }>
  const key = files.map((file) => `${file.name}:${file.sha256}`).join("|")
  const lease = (value: NonNullable<typeof loaded>) => ({
    mount: (element: HTMLElement, unavailable: () => void) =>
      value.module.mount(element, value.css, unavailable),
    dispose() {
      /* The activation disposes its root. The self-contained module URL is already revoked. */
    },
  })
  signal.throwIfAborted()

  if (loaded?.key === key) {
    return lease(loaded)
  }

  const read = async (name: string) => {
    const file = files.find((entry) => entry.name === name)
    const token = publicExample ? undefined : getToken()

    if (!file || (!token && !publicExample)) {
      throw new Error("Preview unavailable")
    }

    return readRuntimeArtifact(file, signal, {
      publicExample,
      token,
      request: fetch,
      managedHeaders:
        publicExample === "managed-client" ? managedClientHeaders() : {},
    })
  }
  const [module, cssBytes] = await Promise.all([
    read("renderer.mjs"),
    read("renderer.css"),
  ])
  signal.throwIfAborted()

  if (loaded?.key === key) {
    return lease(loaded)
  }

  const url = URL.createObjectURL(
    new Blob([module], { type: "text/javascript" }),
  )

  try {
    // Only bytes matching the source-controlled SHA above reach the module loader.
    // oxlint-disable-next-line eslint/no-inline-comments -- Vite requires this pragma inside the dynamic import.
    const runtime = (await import(/* @vite-ignore */ url)) as NativeModule
    signal.throwIfAborted()

    if (typeof runtime.mount !== "function") {
      throw new Error("Preview unavailable")
    }

    loaded = { key, module: runtime, css: new TextDecoder().decode(cssBytes) }

    return lease(loaded)
  } finally {
    URL.revokeObjectURL(url)
  }
}
