import {
  showThemeSelectionSchema,
  type ShowThemeSelection,
} from "@razzia/extensions/core"

export type ThemeCatalogPin = Pick<ShowThemeSelection, "id" | "version">

/** A gallery handoff contains an exact pin, never overrides or a write command. */
export function readThemeCatalogRequest(
  search: string,
): ThemeCatalogPin | null {
  const params = new URLSearchParams(search)
  const id = params.get("themeId")
  const version = params.get("themeVersion")

  if (
    !id ||
    !version ||
    params.getAll("themeId").length !== 1 ||
    params.getAll("themeVersion").length !== 1
  ) {
    return null
  }

  const parsed = showThemeSelectionSchema.safeParse({
    id,
    version,
    overrides: {},
  })

  return parsed.success
    ? { id: parsed.data.id, version: parsed.data.version }
    : null
}

/** A URL alone cannot admit a stale, hidden, or another account's theme. */
export function offeredThemeCatalogRequest(
  request: ThemeCatalogPin | null,
  available: readonly ThemeCatalogPin[],
): ShowThemeSelection | undefined {
  if (
    !request ||
    !available.some(
      (definition) =>
        definition.id === request.id && definition.version === request.version,
    )
  ) {
    return undefined
  }

  return { ...request, overrides: {} }
}

export function themeCatalogEditorHref(
  pin: ThemeCatalogPin,
  quizId?: string,
): string {
  const parsed = showThemeSelectionSchema.parse({
    id: pin.id,
    version: pin.version,
    overrides: {},
  })
  const params = new URLSearchParams({
    themeId: parsed.id,
    themeVersion: parsed.version,
  })

  return `/manager/quizz${quizId ? `/${encodeURIComponent(quizId)}` : ""}?${params}#themes`
}

/** Preserve every unrelated query and the existing native editor history entry. */
export function withoutThemeCatalogRequest(href: string): string {
  const url = new URL(href)
  url.searchParams.delete("themeId")
  url.searchParams.delete("themeVersion")

  return `${url.pathname}${url.search}${url.hash}`
}
