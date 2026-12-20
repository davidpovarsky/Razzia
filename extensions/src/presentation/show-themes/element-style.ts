import { readableTextColor } from "./text-contrast"
import {
  themeElementStyleSchema,
  customThemeEffectSchema,
  type ThemeElementStyle,
  type ThemeEditableElement,
  type CustomThemeEffect,
} from "../../core/show-themes/selection"

// Reuse actual keyframes from legacy-effects.css, rather than inventing replacements.
const nativeMotion: Record<string, string> = {
  "slide-up": "tadaEntranceSlideUp",
  "slide-side": "tadaEntranceSlideSide",
  "zoom-soft": "tadaEntranceZoomSoft",
  spotlight: "tadaEntranceSpotlight",
  curtain: "tadaEntranceCurtain",
  "pop-bounce": "tadaEntrancePopBounce",
  "wobble-settle": "tadaEntranceWobbleSettle",
  cascade: "tadaEntranceCascade",
  "fan-flip": "tadaEntranceFanFlip",
  "wipe-ripple": "tadaEntranceWipeRipple",
}
function customFrame(frame: CustomThemeEffect["from"]) {
  return `opacity:${frame.opacity};transform:translate(${frame.x}%,${frame.y}%) rotate(${frame.rotation}deg) scale(${frame.scale})`
}

/** Values are reparsed at this rendering boundary; persisted data is never raw CSS. */
export function elementStyleCss(
  scope: string,
  elements: Record<string, ThemeElementStyle> = {},
  declarations: readonly ThemeEditableElement[] = [],
): string {
  if (!/^[a-zA-Z0-9_-]+$/u.test(scope)) {
    return ""
  }

  return Object.entries(elements)
    .map(([id, candidate], index) => {
      if (!/^[a-zA-Z0-9:_-]+$/u.test(id)) {
        return ""
      }

      const parsed = themeElementStyleSchema.safeParse(candidate)

      if (!parsed.success) {
        return ""
      }

      const v = parsed.data
      const marker = id.startsWith("theme:")
        ? `:is([data-theme-element="${id}"],[data-studio-element="${id}"])`
        : `[data-studio-element="${id}"]`
      const root = `[data-studio-theme-scope="${scope}"]`
      const selector = `${root} ${marker}`
      const geometry = [
        v.hidden ? "visibility:hidden" : "",
        v.rotation !== undefined ? `rotate:${v.rotation}deg` : "",
        v.backgroundColor ? `background-color:${v.backgroundColor}` : "",
        v.borderRadius !== undefined ? `border-radius:${v.borderRadius}px` : "",
        v.opacity !== undefined ? `opacity:${v.opacity}` : "",
        v.width !== undefined ? `width:${v.width}%;max-width:100%` : "",
        v.offsetX !== undefined || v.offsetY !== undefined
          ? `translate:${v.offsetX ?? 0}% ${v.offsetY ?? 0}%`
          : "",
      ]
        .filter(Boolean)
        .map((rule) =>
          rule
            .split(";")
            .map((part) => `${part}!important`)
            .join(";"),
        )
        .join(";")
      const ink =
        v.backgroundColor && v.color
          ? readableTextColor(v.color, v.backgroundColor)
          : v.color
      const text = [
        ink ? `color:${ink}` : "",
        v.fontSize !== undefined ? `font-size:${v.fontSize}px` : "",
        v.fontWeight ? `font-weight:${v.fontWeight}` : "",
        v.textAlign ? `text-align:${v.textAlign}` : "",
      ]
        .filter(Boolean)
        .map((rule) => `${rule}!important`)
        .join(";")
      const target = `${selector} > :is(img, .fm-gold-trophy, [data-theme-motion-target])`
      const parsedCustom = customThemeEffectSchema.safeParse(
        declarations
          .find((item) => item.id === id)
          ?.customEffects?.find((item) => item.id === v.effect),
      )
      const custom = parsedCustom.success ? parsedCustom.data : undefined
      const customName = `tadazz-editable-${scope}-${index}`
      const name = (() => {
        if (v.effect === "fade") {
          return "tadazz-editable-fade"
        }

        if (v.effect === "scale") {
          return "tadazz-editable-scale"
        }

        if (v.effect === "float") {
          return "tadazz-editable-float"
        }

        if (custom) {
          return customName
        }

        return v.effect ? nativeMotion[v.effect] : undefined
      })()
      const duration =
        v.effectDurationMs ??
        custom?.durationMs ??
        (v.effect === "float" ? 4000 : 900)
      const animation = (() => {
        if (v.effect === "none") {
          return "none"
        }

        if (name) {
          return `${name} ${duration}ms ${custom?.easing ?? (v.effect === "float" ? "ease-in-out" : "ease-out")} ${custom?.loop || v.effect === "float" ? "infinite alternate" : "both"}`
        }

        return undefined
      })()
      const motion = animation
        ? `
        ${target}{animation:${animation}!important}
        ${selector}[data-scene-paused="true"] > :is(img,.fm-gold-trophy,[data-theme-motion-target]), ${root} [data-scene-paused="true"] ${marker} > :is(img,.fm-gold-trophy,[data-theme-motion-target]), ${selector}[data-winner-paused="true"] > :is(img,.fm-gold-trophy,[data-theme-motion-target]){animation-play-state:paused!important}
        ${root} [data-reduced-motion="true"] ${marker} > :is(img,.fm-gold-trophy,[data-theme-motion-target]){animation:none!important}
        @media(prefers-reduced-motion:reduce){${target}{animation:none!important}}
        @keyframes tadazz-editable-fade{from{opacity:0}to{opacity:1}}
        @keyframes tadazz-editable-scale{from{scale:.6;opacity:0}to{scale:1;opacity:1}}
        @keyframes tadazz-editable-float{0%,100%{translate:0 0}50%{translate:0 -18px}}
        ${custom ? `@keyframes ${customName}{from{${customFrame(custom.from)}}to{${customFrame(custom.to)}}}` : ""}
      `
        : ""

      return `${selector}{${geometry};${text}}${text ? `${selector} :where(h1,h2,h3,p,span){${text}}` : ""}${motion}`
    })
    .join("\n")
}
