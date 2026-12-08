import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Plus } from "lucide-react"
import { showThemeRegistry, showThemeText } from "@razzia/extensions/core"
import { standardDesigns } from "@razzia/web/features/quizz/components/studio/installed-theme-catalog"
import { authoredDemoCatalogue } from "../../../core/show-library/public-demo-catalogue"
import { GamePoster } from "./GamePoster"
import { useSiteText } from "../../locales"
import { gamePreviewCover } from "../marketing/game-preview-covers"
import { SiteLink } from "../shared/SiteLink"
import { SiteButton } from "../shared/SiteButton"
import { siteRequest } from "../../adapters/client"
import type { QuizMeta } from "./MyGames"

/** Theme selection belongs to a game draft, never to a detached builder document. */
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
  const siteT = useSiteText()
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
  const filtered = games.filter((game) =>
    game.subject
      .toLocaleLowerCase()
      .includes(search.toLocaleLowerCase().trim()),
  )

  return (
    <section data-testid="studio-themes" className="studio-theme-library">
      <style>{`
        .studio-theme-library {display:grid;gap:24px;min-width:0}
        .studio-theme-library h1,.studio-theme-library p {margin:0}
        .studio-theme-library > header {display:grid;gap:12px}
        .studio-theme-library .theme-game-list {display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
        .studio-theme-library .theme-game {display:flex;flex-direction:column;align-items:flex-start;gap:20px;padding:24px;min-width:0;background:var(--tds-surface);border:1px solid var(--tds-border);border-radius:var(--tds-radius-card,20px)}
        .studio-theme-library .theme-game img {width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;display:block}
        .studio-theme-library .theme-design-list {display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,235px),1fr))}
        .studio-theme-library .theme-design {display:grid;align-content:start;gap:12px;min-width:0;border:1px solid var(--tds-border);background:var(--tds-surface);border-radius:16px;padding:14px}
        .studio-theme-library .theme-design img {display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:9px;background:#25123e}
        .studio-theme-library .theme-design h3 {font-size:1rem;margin:0}
        .studio-theme-library .theme-design p {font-size:.875rem;line-height:1.5;color:var(--tds-muted-text)}
        .studio-theme-library .theme-game h2 {font-size:1.2rem;margin:0;overflow-wrap:anywhere}
        .studio-theme-library .theme-game .btn {margin-top:auto;max-width:100%;white-space:normal}
        .studio-theme-library .theme-library-actions {display:flex;flex-wrap:wrap;align-items:center;gap:16px}
      `}</style>
      <header>
        <h1>{t("extensions:themes.libraryTitle", "Game themes")}</h1>
      </header>
      <h2>{siteT("Choose a game to change its design")}</h2>
      {pending && <p role="status">{t("common:loading")}</p>}
      {!pending && failed && (
        <div className="empty" role="alert">
          <p>{t("extensions:errors.loadQuizFailed")}</p>
          <SiteButton className="btn ghost" onClick={() => void retry()}>
            {t("extensions:conflict.reload")}
          </SiteButton>
        </div>
      )}
      {!pending && !failed && (
        <div className="theme-game-list">
          {filtered.map((game) => (
            <article className="theme-game" key={game.id}>
              <GamePoster game={game} />
              <h2>{game.subject}</h2>
              <SiteLink
                className="btn primary"
                href={`/manager/quizz/${encodeURIComponent(game.id)}#themes`}
              >
                {t("extensions:themes.openEditor", "Choose theme in editor")}
              </SiteLink>
            </article>
          ))}
          {!filtered.length && (
            <p>
              {t(
                "extensions:themes.noGames",
                "No games to display. Create a game to choose its theme.",
              )}
            </p>
          )}
        </div>
      )}
      <section
        className="theme-design-section"
        aria-label={siteT("Available designs")}
      >
        <h2>{siteT("Available designs")}</h2>
        <p>
          {siteT(
            "Preview the designs below. Choose one of your games to change its theme in the editor.",
          )}
        </p>
        <div className="theme-design-list" style={{ marginBlockStart: 16 }}>
          {standardDesigns.flatMap((id) => {
            const definition = showThemeRegistry
              .listLatest()
              .find((theme) => theme.id === id)

            if (!definition) {
              return []
            }

            const demo =
              authoredDemoCatalogue.find((game) => game.id === id) ??
              authoredDemoCatalogue.find((game) => game.themeId === id)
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
                key={id}
                data-theme-preview={id}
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
              </article>
            )
          })}
        </div>
      </section>
      <div className="theme-library-actions">
        <SiteLink className="btn ghost" href="/manager/quizz#themes">
          <Plus size={18} />
          {t("extensions:themes.newGame", "Create a game")}
        </SiteLink>
        {canAuthor && (
          <SiteLink className="btn ghost" href="/studio/theme-builder">
            {t("extensions:themes.advancedBuilder", "Advanced theme authoring")}
          </SiteLink>
        )}
      </div>
    </section>
  )
}
