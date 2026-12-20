import experienceStyles from "./game-experience.css?inline"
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
import { staffGame } from "../../../core/show-library/public-demo-catalogue"
import {
  matchesStaffTemplateFilters,
  staffPartyTemplate,
} from "./staff-party-template"
import { staffTemplateCopy } from "./staff-party-template-copy"
import {
  gameExperience,
  gameExperienceFilters,
  gameExperienceLabels,
  matchesGameExperience,
  type GameExperienceFilter,
} from "./game-experience"

export interface ReadyMadeFilters extends ExtraFilters {
  occasion: string
  query: string
  experience: GameExperienceFilter
}

const key = "tadazz-gallery-filters-v1"

/** Public and account galleries share the real catalogue, filters and cards. */
export function ReadyMadeGames({
  search = "",
  occasion,
  initialExperience = "all",
  open,
  preview,
  useGame,
  initialFilters,
  rememberFilters,
  installing,
}: {
  search?: string
  occasion?: string | null
  initialExperience?: GameExperienceFilter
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
        experience: initialExperience,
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
        matchesGameExperience(game, filters.experience) &&
        (!filters.occasion || matchesOccasion(game.id, filters.occasion)) &&
        matchesExtraFilters(game, filters) &&
        matchesCatalogueSearch(
          [
            t(game.title),
            t(game.desc),
            t(game.category),
            t(gameExperienceLabels[gameExperience(game)]),
            t(game.themeName),
            ...gameOccasions
              .filter((collection) => collection.games.includes(game.id))
              .map((collection) => t(collection.title)),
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
    matchesGameExperience(staffGame, filters.experience) &&
    matchesStaffTemplateFilters(filters) &&
    matchesCatalogueSearch(
      [
        staffPartyTemplate.title,
        t(staffGame.desc),
        t(gameExperienceLabels[gameExperience(staffGame)]),
        staffCopy.summary,
        staffCopy.badge,
        t("Staff Parties"),
      ].join(" "),
      `${filters.query} ${search}`.trim(),
      locale,
    )
  const entries = prioritiseCatalogue(
    includeStaffTemplate ? [...games, staffGame] : games,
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
      <style>{experienceStyles}</style>
      <div
        className="catalogue-experience-options"
        role="group"
        aria-label={t("Game type")}
      >
        {gameExperienceFilters.map((experience) => (
          <SiteButton
            key={experience}
            type="button"
            className="catalogue-experience-chip"
            variant={filters.experience === experience ? "primary" : "secondary"}
            aria-pressed={filters.experience === experience}
            data-gallery-experience={experience}
            onClick={() => setFilters((current) => ({ ...current, experience }))}
          >
            {t(gameExperienceLabels[experience])}
          </SiteButton>
        ))}
      </div>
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
            <option value="">{t("All occasions")}</option>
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
                aria-label={t("Duration")}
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
                aria-label={t("Who is playing?")}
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
                aria-label={t("Game format")}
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
        {entries.map((game) => (
          <GameCard
            key={game.id}
            game={game}
            open={() => leave(open, game, true)}
            preview={() => leave(preview, game, true)}
            useGame={() => leave(useGame, game)}
            busy={installing !== null && installing !== undefined}
          />
        ))}
      </div>
      {!entries.length && (
        <div className="empty-results" role="status">
          <p>{t("No games found")}</p>
          <SiteButton
            className="btn ghost"
            onClick={() =>
              setFilters({
                ...defaultExtraFilters,
                occasion: "",
                query: "",
                experience: "all",
              })
            }
          >
            {t("Clear filters")}
          </SiteButton>
        </div>
      )}
    </section>
  )
}
