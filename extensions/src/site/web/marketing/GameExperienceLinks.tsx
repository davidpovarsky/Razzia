import experienceStyles from "./game-experience.css?inline"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { gameExperienceFilters, gameExperienceLabels } from "./game-experience"

export function GameExperienceLinks({
  destination,
}: {
  destination: "public" | "studio"
}) {
  const t = useSiteText()
  const href = destination === "public" ? "/?view=store" : "/studio/explore"
  const separator = destination === "public" ? "&" : "?"
  const links =
    destination === "public" ? gameExperienceFilters : gameExperienceFilters.slice(1)

  return (
    <nav className="catalogue-experience-options" aria-label={t("Game type")}>
      <style>{experienceStyles}</style>
      {links.map((experience) => (
        <SiteLink
          key={experience}
          className="btn btn-outline catalogue-experience-chip"
          href={
            experience === "all"
              ? href
              : `${href}${separator}experience=${experience}`
          }
        >
          {t(gameExperienceLabels[experience])}
        </SiteLink>
      ))}
    </nav>
  )
}
