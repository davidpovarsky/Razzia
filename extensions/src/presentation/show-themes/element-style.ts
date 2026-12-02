import {
  themeElementStyleSchema,
  type ThemeElementStyle,
} from "../../core/show-themes/selection"

/** Values are reparsed at this rendering boundary; persisted data is never raw CSS. */
export function elementStyleCss(
  scope: string,
  elements: Record<string, ThemeElementStyle> = {},
): string {
  if (!/^[a-zA-Z0-9_-]+$/u.test(scope)) return ""
  return Object.entries(elements)
    .map(([id, candidate]) => {
      if (!/^[a-zA-Z0-9:_-]+$/u.test(id)) return ""
      const parsed = themeElementStyleSchema.safeParse(candidate)
      if (!parsed.success) return ""
      const v = parsed.data
      const selector = `[data-studio-theme-scope="${scope}"] [data-studio-element="${id}"]`
      const geometry = [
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
      const text = [
        v.color ? `color:${v.color}` : "",
        v.fontSize !== undefined ? `font-size:${v.fontSize}px` : "",
        v.fontWeight ? `font-weight:${v.fontWeight}` : "",
        v.textAlign ? `text-align:${v.textAlign}` : "",
      ]
        .filter(Boolean)
        .map((rule) => `${rule}!important`)
        .join(";")
      return `${selector}{${geometry};${text}}${text ? `${selector} :where(h1,h2,h3,p,span){${text}}` : ""}`
    })
    .join("\n")
}
