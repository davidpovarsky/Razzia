import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { StudioThemeDesigns } from "./StudioThemeDesigns"
import { SiteLink } from "../shared/SiteLink"
import { siteRequest } from "../../adapters/client"
import { themeCatalogText } from "@razzia/web/features/quizz/components/studio/theme-catalog-copy"
import type { QuizMeta } from "./MyGames"
import chooserStyle from "./studio-theme-chooser.css?inline"

/** Explore designs first; the native editor owns every game change. */
export function StudioThemes({
  accountId,
  games,
  pending,
  failed,
  search,
  retry,
}: {
  accountId: string
  games: QuizMeta[]
  pending: boolean
  failed: boolean
  search: string
  retry: () => unknown
}) {
  const { t, i18n } = useTranslation()
  const [canAuthor, setCanAuthor] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setCanAuthor(false)
    void siteRequest<{ workspaces: Record<string, string[]> }>(
      "/api/themes/workspaces",
      {
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10_000),
        ]),
      },
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          setCanAuthor(
            Object.values(result.workspaces).some((roles) =>
              roles.includes("author"),
            ),
          )
        }
      })
      .catch(() => undefined)

    return () => controller.abort()
  }, [accountId])

  return (
    <section data-testid="studio-themes" className="studio-theme-library">
      <style>{chooserStyle}</style>
      <header className="studio-theme-library-heading">
        <div>
          <h1>{t("extensions:themes.libraryTitle", "Game themes")}</h1>
          <p>{themeCatalogText(i18n.language, "description")}</p>
        </div>
        {canAuthor && (
          <SiteLink className="btn ghost" href="/studio/theme-builder">
            {t("extensions:themes.advancedBuilder", "Advanced theme authoring")}
          </SiteLink>
        )}
      </header>
      <StudioThemeDesigns
        accountId={accountId}
        search={search}
        games={games}
        gamesPending={pending}
        gamesFailed={failed}
        retryGames={retry}
      />
    </section>
  )
}
