import { ArrowRight } from "lucide-react"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { galleryCatalogue } from "./Catalogue"
import { gameOccasions, matchesOccasion, occasionHref } from "./game-occasions"

export function OccasionCards() {
  const t = useSiteText()
  return (
    <section className="section">
      <div className="wrap">
        <div className="section-top occasion-heading">
          <div>
            <h2 className="section-title">
              {t("Find the perfect game for your occasion")}
            </h2>
            <p>{t("Choose an occasion, pick a game and make it your own.")}</p>
          </div>
          <SiteLink className="link" href={occasionHref()}>
            {t("Explore all occasions")}
            <ArrowRight
              className="site-directional-icon"
              size={15}
              aria-hidden="true"
            />
          </SiteLink>
        </div>
        <div className="featured-grid occasion-cards">
          {gameOccasions
            .filter((occasion) => occasion.featured)
            .map((occasion) => {
              const game = galleryCatalogue.find((entry) =>
                matchesOccasion(entry.id, occasion.id),
              )
              if (!game) return null

              return (
                <article key={occasion.id} className="catalogue-card-layout">
                  <SiteLink
                    href={occasionHref(occasion.id)}
                    className="occasion-card-link"
                  >
                    <div
                      className="game-cover occasion-card-cover"
                      style={{ background: game.gradient }}
                    >
                      <img src={game.coverUrl} loading="lazy" alt="" />
                    </div>
                    <div className="game-card-body">
                      <h3>{t(occasion.title)}</h3>
                      <p>{t(occasion.description ?? "")}</p>
                    </div>
                  </SiteLink>
                </article>
              )
            })}
        </div>
      </div>
    </section>
  )
}
