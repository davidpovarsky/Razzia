import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { siteLanguages, useSiteText } from "../../locales"
import { galleryCatalogue, GameCard, type Game } from "./Catalogue"
import { matchesCatalogueSearch } from "./catalogue-search"
import { SiteButton } from "../shared/SiteButton"
import { gameOccasions, getOccasion, matchesOccasion } from "./game-occasions"

const key = "tadazz-gallery-filters-v1"
function readFilters() {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "{}")
    return {
      occasion: getOccasion(value.occasion)?.id ?? "",

      query: typeof value.query === "string" ? value.query : "",
    }
  } catch {
    return { occasion: "", query: "" }
  }
}

/** Public and account galleries share the real catalogue, filters and cards. */
export function ReadyMadeGames({
  search = "",
  occasion,
  open,
  preview,
  useGame,
  installing,
}: {
  search?: string
  occasion?: string | null
  open: (game: Game) => void
  preview: (game: Game) => void
  useGame: (game: Game) => void
  installing?: string | null
}) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const locale =
    siteLanguages.find(
      (l) => l === (i18n.resolvedLanguage ?? i18n.language).split("-")[0],
    ) ?? "en"
  const [filters, setFilters] = useState(() => ({
    ...readFilters(),
    ...(occasion !== undefined
      ? { occasion: getOccasion(occasion)?.id ?? "" }
      : {}),
  }))
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(filters))
    } catch {
      /* Storage is optional. */
    }
  }, [filters])
  useEffect(() => {
    try {
      const scroll = Number(sessionStorage.getItem(`${key}-scroll`) ?? 0)
      sessionStorage.removeItem(`${key}-scroll`)
      const frame = requestAnimationFrame(() => window.scrollTo(0, scroll))
      return () => cancelAnimationFrame(frame)
    } catch {
      /* A blocked store does not prevent browsing. */
    }
  }, [])
  const leave = (action: (game: Game) => void, game: Game) => {
    try {
      sessionStorage.setItem(`${key}-scroll`, String(window.scrollY))
    } catch {
      /* Optional. */
    }
    action(game)
  }
  const games = galleryCatalogue.filter(
    (game) =>
      (!filters.occasion || matchesOccasion(game.id, filters.occasion)) &&
      matchesCatalogueSearch(
        [
          t(game.title),
          t(game.desc),
          t(game.category),
          t(game.themeName),
          ...game.audience.map((a) => t(a)),
        ].join(" "),
        `${filters.query} ${search}`.trim(),
        locale,
      ),
  )
  return (
    <section className="ready-made-gallery" aria-label={t("Ready-made games")}>
      <div className="store-tools">
        <label className="searchbox">
          <input
            type="search"
            aria-label={t("Search games")}
            placeholder={t("Search games")}
            value={filters.query}
            onChange={(e) =>
              setFilters((f) => ({ ...f, query: e.target.value }))
            }
          />
        </label>
      </div>
      <label className="occasion-filter">
        <span>{t("Occasion")}</span>
        <select
          value={filters.occasion}
          onChange={(event) =>
            setFilters((value) => ({ ...value, occasion: event.target.value }))
          }
        >
          <option value="">{t("All games")}</option>
          {gameOccasions
            .filter((occasion) =>
              galleryCatalogue.some((entry) =>
                matchesOccasion(entry.id, occasion.id),
              ),
            )
            .map(({ id, title }) => (
              <option key={id} value={id}>
                {t(title)}
              </option>
            ))}
        </select>
      </label>
      <div className="store-grid">
        {games.map((game) => (
          <GameCard
            key={game.id}
            game={game}
            open={() => leave(open, game)}
            preview={() => leave(preview, game)}
            useGame={() => leave(useGame, game)}
            busy={installing != null}
          />
        ))}
      </div>
      {!games.length && (
        <div className="empty-results">
          <p>{t("No games found")}</p>
          <SiteButton
            className="btn ghost"
            onClick={() => setFilters({ occasion: "", query: "" })}
          >
            {t("Clear filters")}
          </SiteButton>
        </div>
      )}
    </section>
  )
}
