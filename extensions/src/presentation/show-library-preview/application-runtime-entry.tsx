import { captureApplicationPoster } from "./capture-application-poster"
import { requireLibraryValue } from "../../core/show-library/required"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { assertBoundedJson } from "../../core/show-library/primitives"
import {
  applicationAppearanceSchema,
  applicationPreviewFrameSchema,
  type ApplicationPreviewFrame,
} from "../../core/show-library/application-preview-schema"
import { ApplicationPreviewStage } from "./application-preview-stage"
import { applicationThemePreviewContextSchema } from "../../core/show-library/application-package-preview"
import "../legacy-effects.css"
import "@fontsource-variable/rubik/wght.css"
import { acquireNativePreviewFonts } from "./native-fonts"
import { createApplicationFrameCommitOwner } from "./application-frame-commit"
import { bridgeNativeStageHost } from "./native-stage-host"

// Only immutable application CSS is shared. No frame, source, grant or root is retained.
const compiledStyles = new WeakMap<
  Document,
  { css: string; sheet: CSSStyleSheet }
>()

/** This exact self-contained first-party artifact is loaded by a digest-pinned host. */
export function mount(
  element: HTMLElement,
  css: string,
  onUnavailable: () => void,
) {
  const { ownerDocument } = element
  const owner = ownerDocument.defaultView
  const fonts = acquireNativePreviewFonts(ownerDocument, css)
  const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" })
  const previousSheets = shadow.adoptedStyleSheets
  let style: HTMLStyleElement | undefined = undefined

  if (
    typeof owner?.CSSStyleSheet === "function" &&
    typeof owner.CSSStyleSheet.prototype.replaceSync === "function" &&
    "adoptedStyleSheets" in shadow
  ) {
    let compiledStyle = compiledStyles.get(ownerDocument)

    if (compiledStyle?.css !== css) {
      const sheet = new owner.CSSStyleSheet()
      sheet.replaceSync(css)
      compiledStyle = { css, sheet }
      compiledStyles.set(ownerDocument, compiledStyle)
    }

    shadow.adoptedStyleSheets = [...previousSheets, compiledStyle.sheet]
  } else {
    style = ownerDocument.createElement("style")
    style.textContent = css
  }

  const target = ownerDocument.createElement("div")
  target.className = "font-display"
  target.style.cssText =
    "width:100%;height:100%;position:relative;overflow:hidden"

  if (style) {
    shadow.append(style)
  }

  shadow.append(target)
  const releaseNativeLayout = bridgeNativeStageHost(element, target)
  const commits = createApplicationFrameCommitOwner()
  const root = createRoot(target, {
    onUncaughtError: () =>
      queueMicrotask(() => {
        try {
          onUnavailable()
        } finally {
          commits.dispose()
        }
      }),
  })
  const lifetime = new AbortController()
  let disposed = false
  let previousShow: unknown = undefined,
    parsedShow:
      | ReturnType<typeof applicationPreviewFrameSchema.parse>["show"]
      | undefined = undefined
  let previousAppearance: unknown = undefined,
    parsedAppearance: ApplicationPreviewFrame["appearance"] = undefined
  let previousPackageContext: unknown = undefined,
    parsedPackageContext: ApplicationPreviewFrame["packageContext"] = undefined

  return {
    update(value: unknown) {
      if (disposed) {
        return Promise.reject(new Error("Preview disposed"))
      }

      assertBoundedJson(value)
      const raw = value as {
        show: unknown
        appearance?: unknown
        packageContext?: unknown
      }
      const core = applicationPreviewFrameSchema
        .omit({ show: true, appearance: true, packageContext: true })
        .parse(
          Object.fromEntries(
            Object.entries(raw).filter(
              ([key]) =>
                !["show", "appearance", "packageContext"].includes(key),
            ),
          ),
        )
      const frame: ApplicationPreviewFrame = {
        ...core,
        show:
          raw.show === previousShow && Object.isFrozen(raw.show)
            ? requireLibraryValue(parsedShow)
            : applicationPreviewFrameSchema.shape.show.parse(raw.show),
        ...(raw.appearance === undefined
          ? {}
          : {
              appearance:
                raw.appearance === previousAppearance &&
                Object.isFrozen(raw.appearance)
                  ? requireLibraryValue(parsedAppearance)
                  : applicationAppearanceSchema.parse(raw.appearance),
            }),
        ...(raw.packageContext === undefined
          ? {}
          : {
              packageContext:
                raw.packageContext === previousPackageContext &&
                Object.isFrozen(raw.packageContext)
                  ? requireLibraryValue(parsedPackageContext)
                  : applicationThemePreviewContextSchema.parse(
                      raw.packageContext,
                    ),
            }),
      }
      previousShow = raw.show
      parsedShow = frame.show
      previousAppearance = raw.appearance
      parsedAppearance = frame.appearance
      previousPackageContext = raw.packageContext
      parsedPackageContext = frame.packageContext
      const key = `${frame.clock.epoch}:${frame.chapterIndex}:${frame.appearanceRevision}`
      const commit = commits.request(key)
      const unavailable = () => {
        if (commit.isCurrent()) {
          try {
            // Notify the existing failure owner before resolving its waiters.
            onUnavailable()
          } finally {
            commit.unavailable()
          }
        }
      }
      void fonts.ready.then(() => {
        if (!commit.isCurrent()) {
          // A newer update of this same chapter inherits its pending visible
          // acknowledgement. Different chapters/disposal already settled it.
          return
        }

        try {
          flushSync(() =>
            root.render(
              <ApplicationPreviewStage
                frame={frame}
                onCommitted={() => commit.acknowledge()}
                onUnavailable={unavailable}
              />,
            ),
          )

          if (commit.isPresented()) {
            queueMicrotask(commit.settle)
          }
        } catch {
          unavailable()
        }
      }, unavailable)

      return commit.promise
    },
    mediaElement: (foreground = false) =>
      shadow.querySelector<HTMLMediaElement>(
        foreground
          ? 'video[data-testid="scene-video"], audio[data-testid="scene-audio"]'
          : "video, audio",
      ),
    capturePoster(signal: AbortSignal) {
      if (disposed) {
        return Promise.reject(new Error("Preview disposed"))
      }

      return captureApplicationPoster(
        target,
        AbortSignal.any([signal, lifetime.signal]),
      )
    },
    dispose() {
      if (disposed) {
        return
      }

      disposed = true
      lifetime.abort()
      commits.dispose()

      if ("adoptedStyleSheets" in shadow) {
        shadow.adoptedStyleSheets = previousSheets
      }

      releaseNativeLayout()
      root.unmount()
      fonts.dispose()
      shadow.replaceChildren()
    },
  }
}
