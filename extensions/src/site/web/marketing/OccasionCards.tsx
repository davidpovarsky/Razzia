import { ArrowRight } from "lucide-react"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { galleryCatalogue, Cover } from "./Catalogue"
import { occasionHref } from "./game-occasions"
import { featuredOccasions, occasionCoverGame } from "./occasion-cover"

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
        </div>
        <div className="featured-grid occasion-cards">
          {featuredOccasions.map((occasion) => {
            const game = occasionCoverGame(occasion, galleryCatalogue)

            if (!game) {
              return null
            }

            return (
              <article key={occasion.id} className="catalogue-card-layout">
                <SiteLink
                  href={occasionHref(occasion.id)}
                  className="occasion-card-link"
                >
                  <Cover game={game} />
                  <div className="game-card-body">
                    <h3>{t(occasion.title)}</h3>
                    <p>{t(occasion.description ?? "")}</p>
                  </div>
                </SiteLink>
              </article>
            )
          })}
        </div>
        <div className="occasion-more">
          <SiteLink className="btn btn-outline" href={occasionHref()}>
            {t("View all occasions")}
            <ArrowRight
              className="site-directional-icon"
              size={16}
              aria-hidden="true"
            />
          </SiteLink>
        </div>
      </div>
    </section>
  )
}
