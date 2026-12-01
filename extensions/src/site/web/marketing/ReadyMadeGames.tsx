import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { siteLanguages, useSiteText } from "../../locales"
import { galleryCatalogue, GameCard, type Game } from "./Catalogue"
import { matchesCatalogueSearch } from "./catalogue-search"
import { SiteButton } from "../shared/SiteButton"

const key = "tadazz-gallery-filters-v1"
function readFilters() {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "{}")
    return {
      audience: typeof value.audience === "string" ? value.audience : "All",

      query: typeof value.query === "string" ? value.query : "",
    }
  } catch {
    return { audience: "All", query: "" }
  }
}

/** Public and account galleries share the real catalogue, filters and cards. */
export function ReadyMadeGames({
  search = "",
  open,
  preview,
  useGame,
  installing,
}: {
  search?: string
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
  const [filters, setFilters] = useState(readFilters)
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
      (filters.audience === "All" ||
        game.audience.includes(filters.audience)) &&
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
      <div
        className="catalogue-audience-filter"
        role="group"
        aria-label={t("Filter by audience")}
      >
        {[
          "All",
          "Families",
          "Schools",
          "Children",
          "Adults",
          "Organisations",
        ].map((value) => (
          <SiteButton
            key={value}
            className={`filter-btn ${filters.audience === value ? "active" : ""}`}
            aria-pressed={filters.audience === value}
            onClick={() => setFilters((f) => ({ ...f, audience: value }))}
          >
            {t(value === "All" ? "All games" : value)}
          </SiteButton>
        ))}
      </div>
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
            onClick={() => setFilters({ audience: "All", query: "" })}
          >
            {t("Clear filters")}
          </SiteButton>
        </div>
      )}
    </section>
  )
}
