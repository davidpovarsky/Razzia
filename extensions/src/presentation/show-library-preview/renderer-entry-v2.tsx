import { restoreNativeCspConfiguration } from "./renderer-csp-admission"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { builtDefinitions } from "virtual:tadazz-native-v2-definitions"
import {
  nativePreviewRendererInputV2Schema,
  type NativePreviewCandidateMountV2,
  type NativePreviewRendererInputV2,
} from "../../core/show-library/native-preview-renderer-v2-schema"
import { resolveBundledPreviewThemeV2 } from "./native-theme-admission-v2"
import { NativePreviewStage } from "./NativePreviewStage"
import { NativeRazziaPreviewV2 } from "./NativeRazziaPreviewV2"
import { ShowThemeScope } from "../show-themes/context"
import type { TadazzStageHandle } from "../tadazz-show/TadazzStage"
import { isOriginalThemeId } from "../../core/show-themes/original-theme-families"

restoreNativeCspConfiguration()
const identities = new WeakMap<object, number>()
let nextIdentity = 0

/** Separate V2 ABI. It cannot register a pin, load a module or admit a V1 input. */
export const mountCompositionPreviewCandidateV2: NativePreviewCandidateMountV2 =
  (element, onUnavailable) => {
    if (!(element.getRootNode() instanceof ShadowRoot)) {
      throw new Error("show-preview:isolated-root-required")
    }

    const root = createRoot(element)
    let disposed = false
    let fitRevision = 0
    let current: NativePreviewRendererInputV2 | null = null
    let theme: ReturnType<typeof resolveBundledPreviewThemeV2> | null = null
    let handleId: number | null = null
    const lifecycle: Array<{
      event: "mounted" | "disposed"
      handleId: number
    }> = []
    const observe = (value: TadazzStageHandle | HTMLDivElement | null) => {
      const next =
        value === null ? null : (identities.get(value) ?? (nextIdentity += 1))

      if (value !== null && next !== null) {
        identities.set(value, next)
      }

      if (handleId === next) {
        return
      }

      if (handleId !== null) {
        lifecycle.push({ event: "disposed", handleId })
      }

      handleId = next

      if (next !== null) {
        lifecycle.push({ event: "mounted", handleId: next })
      }

      if (lifecycle.length > 64) {
        lifecycle.splice(0, lifecycle.length - 64)
      }
    }
    let lastSize = ""
    let resizeFrame = 0
    const render = () => {
      if (disposed || !current || !theme) {
        return
      }

      lastSize = `${element.clientWidth}x${element.clientHeight}`
      const input = current
      const resolvedTheme = theme
      const { definition } = resolvedTheme
      const key = `${input.frame.role}:${input.frame.revision}:${input.frame.epoch}:${input.themeBinding.theme.id}:${input.themeBinding.compositionDocumentSha256}`
      // This is the imperative host boundary. Commit the admitted snapshot before
      // returning so a deferred React task cannot leave a previous card visible.
      flushSync(() =>
        root.render(
          definition.rendererId === "tadazz-classic-stage" ||
            (definition.rendererId === "tadazz-original-stage" &&
              isOriginalThemeId(definition.id)) ? (
            <NativePreviewStage
              key={key}
              frame={input.frame}
              locale={input.locale}
              reducedMotion={input.reducedMotion}
              fitRevision={fitRevision}
              onUnavailable={onUnavailable}
              onStageHandle={observe}
              resolvedTheme={resolvedTheme}
            />
          ) : (
            <ShowThemeScope key={key} theme={resolvedTheme}>
              <NativeRazziaPreviewV2
                input={input}
                theme={resolvedTheme}
                rootRef={observe}
              />
            </ShowThemeScope>
          ),
        ),
      )
    }
    const resize = new ResizeObserver(() => {
      if (disposed) {
        return
      }

      const nextSize = `${element.clientWidth}x${element.clientHeight}`

      if (nextSize === lastSize || resizeFrame !== 0) {
        return
      }

      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0

        if (!disposed) {
          fitRevision += 1
          render()
        }
      })
    })
    resize.observe(element)

    return {
      update(input) {
        if (disposed) {
          throw new Error("show-preview:disposed")
        }

        const parsed = nativePreviewRendererInputV2Schema.parse(input)
        const resolved = resolveBundledPreviewThemeV2(
          parsed.themeBinding,
          builtDefinitions,
        )

        // Native choreography has not adopted these optional CSS
        // presets. Never accept settings that this concrete adapter would ignore.
        if (
          ["tadazz-classic-stage", "tadazz-original-stage"].includes(
            resolved.definition.rendererId,
          ) &&
          (Object.values(parsed.themeBinding.settings.stageAnimations).some(
            (slot) => slot.preset !== "none",
          ) ||
            parsed.themeBinding.settings.questionDecoration.enabled)
        ) {
          throw new Error("show-preview:classic-visual-settings-unavailable")
        }

        current = parsed
        theme = resolved
        render()
      },
      dispose() {
        if (disposed) {
          return
        }

        disposed = true

        if (resizeFrame !== 0) {
          cancelAnimationFrame(resizeFrame)
          resizeFrame = 0
        }

        resize.disconnect()
        root.unmount()
        current = null
        theme = null
      },
      diagnostics() {
        return {
          disposed,
          handleId,
          lifecycle: lifecycle.map((entry) => ({ ...entry })),
        }
      },
    }
  }
