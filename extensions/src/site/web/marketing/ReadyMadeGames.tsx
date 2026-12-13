import { useEffect, useId, useRef, useState } from "react"
import { SlidersHorizontal } from "lucide-react"
import {
  audienceChoices,
  defaultExtraFilters,
  formatChoices,
  matchesExtraFilters,
  type ExtraFilters,
} from "./catalogue-filters"
import { useTranslation } from "react-i18next"
import { siteLanguages, useSiteText } from "../../locales"
import { galleryCatalogue, GameCard, type Game } from "./Catalogue"
import { matchesCatalogueSearch } from "./catalogue-search"
import { prioritiseCatalogue } from "./occasion-cover"
import { SiteButton } from "../shared/SiteButton"
import { gameOccasions, getOccasion, matchesOccasion } from "./game-occasions"
import { StaffPartyTemplateCard } from "./StaffPartyTemplateCard"
import {
  matchesStaffTemplateFilters,
  staffPartyTemplate,
} from "./staff-party-template"
import { staffTemplateCopy } from "./staff-party-template-copy"

export interface ReadyMadeFilters extends ExtraFilters {
  occasion: string
  query: string
}

const key = "tadazz-gallery-filters-v1"

/** Public and account galleries share the real catalogue, filters and cards. */
export function ReadyMadeGames({
  search = "",
  occasion,
  open,
  preview,
  useGame,
  initialFilters,
  rememberFilters,
  installing,
}: {
  search?: string
  occasion?: string | null
  open: (game: Game) => void
  preview: (game: Game) => void
  useGame: (game: Game) => void
  initialFilters?: ReadyMadeFilters
  rememberFilters?: (filters: ReadyMadeFilters) => void
  installing?: string | null
}) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const locale =
    siteLanguages.find(
      (l) => l === (i18n.resolvedLanguage ?? i18n.language).split("-")[0],
    ) ?? "en"
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filterPanelId = useId()
  const filterTrigger = useRef<HTMLButtonElement>(null)
  // Without an explicit return snapshot, a new visit starts fresh.
  const [filters, setFilters] = useState<ReadyMadeFilters>(
    () =>
      initialFilters ?? {
        ...defaultExtraFilters,
        occasion: getOccasion(occasion)?.id ?? "",
        query: "",
      },
  )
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
  const rememberScroll = () => {
    try {
      sessionStorage.setItem(`${key}-scroll`, String(window.scrollY))
    } catch {
      /* Optional. */
    }
  }
  const leave = (
    action: (game: Game) => void,
    game: Game,
    remember = false,
  ) => {
    rememberScroll()
    if (remember) {
      rememberFilters?.(filters)
    }
    action(game)
  }
  const games = prioritiseCatalogue(
    galleryCatalogue.filter(
      (game) =>
        (!filters.occasion || matchesOccasion(game.id, filters.occasion)) &&
        matchesExtraFilters(game, filters) &&
        matchesCatalogueSearch(
          [
            t(game.title),
            t(game.desc),
            t(game.category),
            t(game.themeName),
            ...(game.id === "classroom" ? ["Class Files"] : []),
            ...game.audience.map((a) => t(a)),
          ].join(" "),
          `${filters.query} ${search}`.trim(),
          locale,
        ),
    ),
    filters.occasion,
  )
  const staffCopy = staffTemplateCopy(i18n.resolvedLanguage ?? i18n.language)
  const includeStaffTemplate =
    matchesStaffTemplateFilters(filters) &&
    matchesCatalogueSearch(
      [
        staffPartyTemplate.title,
        staffCopy.summary,
        staffCopy.badge,
        t("Staff Parties"),
      ].join(" "),
      `${filters.query} ${search}`.trim(),
      locale,
    )
  type GalleryEntry =
    { id: string; game: Game } | { id: string; template: true }
  const entries = prioritiseCatalogue<GalleryEntry>(
    [
      ...games.map((game) => ({ id: game.id, game })),
      ...(includeStaffTemplate
        ? [{ id: staffPartyTemplate.id, template: true as const }]
        : []),
    ],
    filters.occasion,
  )
  const activeExtraCount = [
    filters.duration,
    filters.audience,
    filters.format,
  ].filter(Boolean).length

  return (
    <section
      className="ready-made-gallery"
      aria-label={t("Ready-made games")}
      dir={i18n.dir()}
    >
      <div
        className="store-tools"
        onKeyDown={(event) => {
          if (filtersOpen && event.key === "Escape") {
            event.stopPropagation()
            event.preventDefault()
            setFiltersOpen(false)
            filterTrigger.current?.focus()
          }
        }}
      >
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

        <label className="occasion-filter">
          <span>{t("Occasion")}</span>
          <select
            value={filters.occasion}
            onChange={(event) =>
              setFilters((value) => ({
                ...value,
                occasion: event.target.value,
              }))
            }
          >
            <option value="">{t("All games")}</option>
            {gameOccasions
              .filter(
                (entryOccasion) =>
                  Boolean(entryOccasion.templates?.length) ||
                  galleryCatalogue.some((entry) =>
                    matchesOccasion(entry.id, entryOccasion.id),
                  ),
              )
              .map(({ id, title }) => (
                <option key={id} value={id}>
                  {t(title)}
                </option>
              ))}
          </select>
        </label>

        <SiteButton
          ref={filterTrigger}
          className="catalogue-filter-trigger"
          variant="secondary"
          aria-expanded={filtersOpen}
          aria-controls={filtersOpen ? filterPanelId : undefined}
          onClick={() => setFiltersOpen((isOpen) => !isOpen)}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t("Filters")}
          {activeExtraCount > 0 && (
            <span className="filter-count">{activeExtraCount}</span>
          )}
        </SiteButton>
        {filtersOpen && (
          <div
            className="catalogue-filter-fields"
            id={filterPanelId}
            role="group"
            aria-label={t("Filters")}
          >
            <label>
              {t("Duration")}
              <select
                value={filters.duration}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    duration: e.target.value as ExtraFilters["duration"],
                  }))
                }
              >
                <option value="">{t("Any duration")}</option>
                <option value="short">{t("Up to 15 minutes")}</option>
                <option value="medium">{t("16–30 minutes")}</option>
                <option value="long">{t("Over 30 minutes")}</option>
              </select>
            </label>
            <label>
              {t("Who is playing?")}
              <select
                value={filters.audience}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    audience: e.target.value as ExtraFilters["audience"],
                  }))
                }
              >
                {audienceChoices.map((item) => (
                  <option key={item} value={item}>
                    {t(item || "Everyone")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Game format")}
              <select
                value={filters.format}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    format: e.target.value as ExtraFilters["format"],
                  }))
                }
              >
                {formatChoices.map((item) => (
                  <option key={item} value={item}>
                    {t(item || "All formats")}
                  </option>
                ))}
              </select>
            </label>
            <SiteButton
              className="catalogue-clear-filters"
              variant="secondary"
              onClick={() =>
                setFilters((f) => ({ ...f, ...defaultExtraFilters }))
              }
            >
              {t("Clear filters")}
            </SiteButton>
          </div>
        )}
      </div>
      <div className="store-grid">
        {entries.map((entry) =>
          "game" in entry ? (
            <GameCard
              key={entry.id}
              game={entry.game}
              open={() => leave(open, entry.game, true)}
              preview={() => leave(preview, entry.game, true)}
              useGame={() => leave(useGame, entry.game)}
              busy={installing !== null && installing !== undefined}
            />
          ) : (
            <StaffPartyTemplateCard
              key={entry.id}
              onOpen={rememberScroll}
              busy={installing !== null && installing !== undefined}
            />
          ),
        )}
      </div>
      {!entries.length && (
        <div className="empty-results">
          <p>{t("No games found")}</p>
          <SiteButton
            className="btn ghost"
            onClick={() =>
              setFilters({ ...defaultExtraFilters, occasion: "", query: "" })
            }
          >
            {t("Clear filters")}
          </SiteButton>
        </div>
      )}
    </section>
  )
}
