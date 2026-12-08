import {
  createLocalizedStageLabels,
  createLocalizedV4Labels,
  type TadazzStageLabels,
} from "@razzia/extensions/presentation/tadazz-show/labels"
import type { TadazzV4Labels } from "@razzia/extensions/presentation/tadazz-v4/types"
import { useOptionalShowTheme } from "@razzia/extensions/presentation/show-themes/context"
import {
  resolvePresentationLocale,
  type ShowThemeDefinition,
} from "@razzia/extensions/core"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

const K = "extensions:tadazzShow"

/** One translator and key map for the live show and native previews. */
export function useTadazzStageLabels(): TadazzStageLabels {
  const { t, i18n } = useTranslation()
  const theme = useOptionalShowTheme()?.definition
  const locale = resolvePresentationLocale(
    undefined,
    i18n.resolvedLanguage ?? i18n.language,
  )

  return useMemo(
    () =>
      createLocalizedStageLabels(
        locale,
        (key, fallback, vars) => t(key, { defaultValue: fallback, ...vars }),
        theme,
      ),
    [t, locale, theme],
  )
}

/** Shell strings (lobby, waiting, player pad…). */
export function useTadazzShellText() {
  const { t } = useTranslation()

  return (key: string, fallback: string, vars?: Record<string, unknown>) =>
    t(`${K}.${key}`, { defaultValue: fallback, ...vars })
}

/** Use the exact same semantic keys as the preview, scoped to the theme. */
export function useTadazzV4Labels(
  definition?: ShowThemeDefinition,
): TadazzV4Labels {
  const { t, i18n } = useTranslation()
  const scopedTheme = useOptionalShowTheme()?.definition
  const theme = definition ?? scopedTheme
  const locale = resolvePresentationLocale(
    undefined,
    i18n.resolvedLanguage ?? i18n.language,
  )

  return useMemo(
    () =>
      createLocalizedV4Labels(
        locale,
        (key, fallback, vars) => t(key, { defaultValue: fallback, ...vars }),
        theme,
      ),
    [t, locale, theme],
  )
}
