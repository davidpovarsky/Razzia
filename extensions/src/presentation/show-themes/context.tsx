import { elementStyleCss } from "./element-style"
import {
  createContext,
  createElement,
  useContext,
  useMemo,
  useId,
  type ComponentType,
  type CSSProperties,
  type PropsWithChildren,
} from "react"
import {
  resolveShowTheme,
  type ResolvedShowTheme,
  type ShowThemeRole,
  type ShowThemeSlotId,
  createShowThemeRegistry,
  showThemeRegistry,
  showThemeSelectionSchema,
} from "../../core/show-themes/index"

import { TADAZZ_PRODUCT_LOGO_URL } from "../../core/product-branding"
import { applicationAppearanceSchema } from "../../core/show-library/application-preview-schema"
import {
  applicationCardThemeScope,
  applicationCardScopeId,
} from "../../core/show-library/application-composition-pin"

const ShowThemeContext = createContext<ResolvedShowTheme | null>(null)
const ThemeVisualSlotContext = createContext<ShowThemeSlotId | null>(null)

export const ThemeVisualSlotProvider = ThemeVisualSlotContext.Provider

export const useThemeVisualSlot = () => useContext(ThemeVisualSlotContext)

export const useOptionalShowTheme = () => useContext(ShowThemeContext)

export function useThemeEditableElement(id: string) {
  const theme = useOptionalShowTheme()
  const declaration = (
    theme?.editableElements ?? theme?.definition.editableElements
  )?.find((item) => item.id === id)
  const style = declaration ? theme?.elements?.[id] : undefined

  return {
    declaration,
    style,
    attributes: declaration
      ? {
          "data-theme-element": id,
          "data-studio-element": declaration.locked ? undefined : id,
          "data-theme-element-effect": style?.effect,
        }
      : {},
  }
}

export function useShowTheme(
  role: ShowThemeRole = "manager",
): ResolvedShowTheme {
  const active = useOptionalShowTheme()

  return useMemo(() => active ?? resolveShowTheme({ role }), [active, role])
}

interface ThemeEnvelope {
  extras: Record<string, unknown>
  phase?: string
  questionId?: string | null
}

/** A room-scoped value, shared by cinematic and native Razzia surfaces. */
export function useResolvedShowTheme(
  envelope: ThemeEnvelope | null,
  role: ShowThemeRole,
) {
  const defaults = envelope?.extras.defaults as
    { showTheme?: unknown; showCompositionScopeAliases?: unknown } | undefined
  const scene = envelope?.extras.currentScene as
    { id?: string; themeOverrides?: unknown } | undefined
  const authoredScope = scene?.themeOverrides ?? envelope?.extras.themeOverrides
  const compositionJson = envelope?.extras.applicationCompositionJson
  const composition = useMemo(() => {
    try {
      return typeof compositionJson === "string" &&
        compositionJson.length <= 500_000
        ? applicationAppearanceSchema.parse(JSON.parse(compositionJson))
        : undefined
    } catch {
      return undefined
    }
  }, [compositionJson])
  const scopeId = applicationCardScopeId(
    envelope?.phase === "scene"
      ? scene?.id
      : (envelope?.questionId ?? undefined),
    defaults?.showCompositionScopeAliases,
  )
  const scope = useMemo(
    () =>
      composition
        ? applicationCardThemeScope(composition, scopeId, authoredScope)
        : authoredScope,
    [composition, scopeId, authoredScope],
  )
  // A value-stable immutable manifest avoids reparsing/freezing on each clock snapshot.
  const installedDefinition = envelope?.extras.themeDefinitionJson
  const registry = useMemo(() => {
    try {
      return createShowThemeRegistry(
        typeof installedDefinition === "string"
          ? [JSON.parse(installedDefinition)]
          : [],
      )
    } catch {
      // Preserve the requested identity and display the existing manager warning.
      return showThemeRegistry
    }
  }, [installedDefinition])
  const selected = showThemeSelectionSchema.safeParse(defaults?.showTheme)
  const policy =
    selected.success &&
    composition?.document.selection.id === selected.data.id &&
    composition.document.selection.version === selected.data.version
      ? composition.document.editableElements
      : undefined
  const theme = useMemo(
    () =>
      resolveShowTheme({
        selection: defaults?.showTheme,
        scope,
        role,
        registry,
        editableElements: policy,
      }),
    [defaults?.showTheme, scope, role, registry, policy],
  )

  return theme
}

export function ShowThemeScope({
  theme,
  children,
}: PropsWithChildren<{ theme: ResolvedShowTheme }>) {
  const scope = useId().replace(/[^a-zA-Z0-9_-]/gu, "")
  const css = useMemo(
    () =>
      elementStyleCss(
        scope,
        theme.elements,
        theme.editableElements ?? theme.definition.editableElements,
      ),
    [
      scope,
      theme.elements,
      theme.editableElements,
      theme.definition.editableElements,
    ],
  )

  return (
    <ShowThemeContext.Provider value={theme}>
      {css ? (
        <div data-studio-theme-scope={scope} style={{ display: "contents" }}>
          <style>{css}</style>
          {children}
        </div>
      ) : (
        children
      )}
    </ShowThemeContext.Provider>
  )
}

/** A renderer seam, not a game controller. It adds no DOM or transports. */
export function ShowThemeRenderer<Props extends object>({
  envelope,
  role,
  renderers,
  viewProps,
  rendererId,
}: {
  envelope: ThemeEnvelope | null
  role: ShowThemeRole
  renderers: Readonly<
    Record<ResolvedShowTheme["definition"]["rendererId"], ComponentType<Props>>
  >
  viewProps: Props
  rendererId?: ResolvedShowTheme["definition"]["rendererId"]
}) {
  const theme = useResolvedShowTheme(envelope, role)
  const Renderer = renderers[rendererId ?? theme.definition.rendererId]

  return (
    <ShowThemeScope theme={theme}>
      {createElement(Renderer, viewProps)}
    </ShowThemeScope>
  )
}

export function showThemeStyle(theme: ResolvedShowTheme): CSSProperties {
  return {
    background: theme.definition.tokens.background,
    "--show-theme-background": theme.definition.tokens.background,
    "--show-theme-foreground": theme.definition.tokens.foreground,
    "--show-theme-accent": theme.definition.tokens.accent,
    "--show-theme-font":
      theme.definition.tokens.fontId === "rubik"
        ? '"Rubik Variable", sans-serif'
        : 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
    ...Object.fromEntries(
      Object.entries(theme.definition.tokens.palette).map(([key, value]) => [
        `--show-theme-${key}`,
        value,
      ]),
    ),
  } as CSSProperties
}

export function themeAdapterAsset(
  theme: ResolvedShowTheme | null,
  key: "questionBackdrop" | "showBackdrop" | "brandLogo",
): string | undefined {
  if (key === "brandLogo") {
    return TADAZZ_PRODUCT_LOGO_URL
  }

  return theme?.definition.assets.find(
    (asset) => asset.id === theme.definition.adapterAssets[key],
  )?.url
}
