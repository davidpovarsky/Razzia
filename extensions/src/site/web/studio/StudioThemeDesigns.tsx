import { useTranslation } from "react-i18next"
import { showThemeRegistry, showThemeText } from "@razzia/extensions/core"
import {
  InstalledThemeCatalogProvider,
  useThemeCatalogStatus,
} from "@razzia/web/features/quizz/components/studio/installed-theme-catalog"
import { authoredDemoCatalogue } from "../../../core/show-library/public-demo-catalogue"
import { useSiteText } from "../../locales"
import { gamePreviewCover } from "../marketing/game-preview-covers"
import { SiteButton } from "../shared/SiteButton"

function ThemeDesignCards() {
  const { t, i18n } = useTranslation()
  const siteT = useSiteText()
  const { available, failed, retry } = useThemeCatalogStatus()

  return (
    <>
      {failed && (
        <div role="alert" className="empty">
          <p>{t("extensions:themes.catalogUnavailable")}</p>
          <SiteButton className="btn ghost" onClick={retry}>
            {t("extensions:conflict.reload")}
          </SiteButton>
        </div>
      )}
      <div className="theme-design-list" style={{ marginBlockStart: 16 }}>
        {available.map((definition) => {
          const bundled = Boolean(
            showThemeRegistry.get(definition.id, definition.version),
          )
          const demo = bundled
            ? (authoredDemoCatalogue.find(
                (game) => game.id === definition.id,
              ) ??
              authoredDemoCatalogue.find(
                (game) => game.themeId === definition.id,
              ))
            : undefined
          const poster = definition.assets.find(
            (asset) => asset.id === definition.posterAssetId,
          )?.url
          const name = showThemeText(
            definition,
            definition.nameKey,
            i18n.language,
            t,
          )

          return (
            <article
              className="theme-design"
              key={`${definition.id}@${definition.version}`}
              data-theme-preview={definition.id}
              data-theme-version={definition.version}
              data-theme-source={bundled ? "bundled" : "installed"}
            >
              <img
                src={(demo && gamePreviewCover(demo.id)) || poster}
                alt={siteT("Preview of {{name}}", { name })}
                loading="lazy"
              />
              <h3>{name}</h3>
              <p>
                {showThemeText(
                  definition,
                  definition.descriptionKey,
                  i18n.language,
                  t,
                )}
              </p>
              <small>
                {t("extensions:themes.version")}:{" "}
                <bdi>{definition.version}</bdi>
              </small>
            </article>
          )
        })}
      </div>
    </>
  )
}

/** The catalogue follows the signed-in account and preserves exact installed versions. */
export function StudioThemeDesigns({ accountId }: { accountId: string }) {
  const siteT = useSiteText()

  return (
    <section
      className="theme-design-section"
      data-testid="studio-theme-designs"
      aria-label={siteT("Available designs")}
    >
      <h2>{siteT("Available designs")}</h2>
      <p>
        {siteT(
          "Preview the designs below. Choose one of your games to change its theme in the editor.",
        )}
      </p>
      <InstalledThemeCatalogProvider key={accountId}>
        <ThemeDesignCards />
      </InstalledThemeCatalogProvider>
    </section>
  )
}
