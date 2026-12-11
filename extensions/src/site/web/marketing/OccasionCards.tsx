import { ArrowRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { galleryCatalogue, Cover } from "./Catalogue"
import { occasionHref } from "./game-occasions"
import { featuredOccasions, occasionCover } from "./occasion-cover"
import { staffPartyTemplate } from "./staff-party-template"
import { staffTemplateCopy } from "./staff-party-template-copy"
import staffTemplateStyles from "./staff-party-template.css?inline"

export function OccasionCards() {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const staffCopy = staffTemplateCopy(i18n.resolvedLanguage ?? i18n.language)

  return (
    <section className="section">
      <style>{staffTemplateStyles}</style>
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
            const staff = occasion.templates?.includes(staffPartyTemplate.id)
            const game = occasionCover(occasion, galleryCatalogue)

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
                    <p>
                      {staff
                        ? staffCopy.summary
                        : t(occasion.description ?? "")}
                    </p>
                    {staff && (
                      <p className="staff-template-badge">{staffCopy.badge}</p>
                    )}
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
