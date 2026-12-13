import { ArrowRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useSiteText } from "../../locales"
import { HoverDevTiltCard } from "../../components/HoverDevTiltCard"
import { SiteLink } from "../shared/SiteLink"
import { Cover, catalogueCountLabel } from "./Catalogue"
import { staffPartyTemplate } from "./staff-party-template"
import { staffTemplateCopy } from "./staff-party-template-copy"
import styles from "./staff-party-template.css?inline"

export function StaffPartyTemplateCard({
  onOpen,
  busy = false,
}: {
  onOpen?: () => void
  busy?: boolean
}) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const copy = staffTemplateCopy(i18n.resolvedLanguage ?? i18n.language)

  return (
    <HoverDevTiltCard suspended={busy}>
      <div
        className="catalogue-card-layout staff-template-card"
        data-template-card={staffPartyTemplate.id}
      >
        <style>{styles}</style>
        <SiteLink
          href={staffPartyTemplate.href}
          className="staff-template-art-link"
          aria-label={copy.action}
          aria-disabled={busy || undefined}
          tabIndex={busy ? -1 : undefined}
          onClick={(event) => {
            if (busy) {
              event.preventDefault()
            } else {
              onOpen?.()
            }
          }}
        >
          <Cover game={staffPartyTemplate} />
        </SiteLink>
        <div className="game-card-body">
          <div className="catalogue-card-intro">
            <p className="staff-template-badge">{copy.badge}</p>
            <h3 dir="auto">{t(staffPartyTemplate.title)}</h3>
            <p className="catalogue-card-description" dir="auto">
              {copy.summary}
            </p>
            <p className="staff-template-details">{copy.details}</p>
          </div>
          <div className="game-meta">
            <span>{catalogueCountLabel(staffPartyTemplate)}</span>
            <span>{copy.timing}</span>
          </div>
          <div className="game-actions">
            <SiteLink
              href={staffPartyTemplate.href}
              className="link catalogue-use-action"
              aria-disabled={busy || undefined}
              tabIndex={busy ? -1 : undefined}
              onClick={(event) => {
                if (busy) {
                  event.preventDefault()
                } else {
                  onOpen?.()
                }
              }}
            >
              {copy.action}
              <ArrowRight
                className="site-directional-icon"
                size={15}
                aria-hidden="true"
              />
            </SiteLink>
          </div>
        </div>
      </div>
    </HoverDevTiltCard>
  )
}
