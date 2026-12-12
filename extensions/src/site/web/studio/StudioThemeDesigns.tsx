import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
import { Play, Pause, Plus, ArrowUpRight } from "lucide-react"
import {
  showThemeText,
  type ShowThemeDefinition,
} from "@razzia/extensions/core"
import {
  InstalledThemeCatalogProvider,
  useThemeCatalogStatus,
} from "@razzia/web/features/quizz/components/studio/installed-theme-catalog"
import { themeCatalogText } from "@razzia/web/features/quizz/components/studio/theme-catalog-copy"
import { themeCatalogEditorHref } from "@razzia/web/features/quizz/components/studio/theme-catalog-request"
import { useSiteText } from "../../locales"
import { GameViewer } from "../../components/game-viewer/GameViewer"
import { SiteButton } from "../shared/SiteButton"
import { SiteLink } from "../shared/SiteLink"
import { SiteDialog } from "../shared/Dialog"
import type { QuizMeta } from "./MyGames"
import type { StudioThemeNativePreviewProps } from "./StudioThemeNativePreview"
import {
  filterThemeDesigns,
  isBundledTheme,
  THEME_PREVIEW_PHASES,
  type ThemePreviewPhase,
  type ThemeSourceFilter,
} from "./studio-theme-preview-model"

interface ThemeDesignsProps {
  accountId: string
  search?: string
  games?: QuizMeta[]
  gamesPending?: boolean
  gamesFailed?: boolean
  retryGames?: () => unknown
}

class PreviewBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** Load the existing renderer only for an on-screen card or an open preview. */
function NativePreview(props: StudioThemeNativePreviewProps) {
  const { t } = useTranslation()
  const [revision, setRevision] = useState(0)
  const Preview = useMemo(
    () =>
      lazy(() =>
        import("./StudioThemeNativePreview").then((module) => ({
          default: module.StudioThemeNativePreview,
        })),
      ),
    [revision],
  )
  const fallback = (
    <div className="studio-theme-preview-status" role="alert">
      <p>{t("extensions:themes.previewUnavailable")}</p>
      <SiteButton
        className="btn ghost"
        onClick={() => setRevision((value) => value + 1)}
      >
        {t("extensions:conflict.reload")}
      </SiteButton>
    </div>
  )

  return (
    <PreviewBoundary key={revision} fallback={fallback}>
      <Suspense
        fallback={
          <p className="studio-theme-preview-status" role="status">
            {t("common:loading")}
          </p>
        }
      >
        <Preview {...props} />
      </Suspense>
    </PreviewBoundary>
  )
}

function ThemeThumbnail(props: StudioThemeNativePreviewProps) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const element = root.current

    if (!element) {
      return
    }

    if (!("IntersectionObserver" in window)) {
      setVisible(true)

      return
    }

    const observer = new IntersectionObserver(
      (entries) => setVisible(Boolean(entries.at(0)?.isIntersecting)),
      { rootMargin: "160px" },
    )
    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={root}
      className="studio-theme-thumbnail"
      role="group"
      aria-label={props.name}
    >
      {visible ? (
        <NativePreview {...props} thumbnail />
      ) : (
        <p className="studio-theme-preview-status">
          {t("extensions:themes.preview")}
        </p>
      )}
    </div>
  )
}

function ThemeDesignCards({
  search = "",
  games = [],
  gamesPending = false,
  gamesFailed = false,
  retryGames,
}: Omit<ThemeDesignsProps, "accountId">) {
  const { t, i18n } = useTranslation()
  const siteT = useSiteText()
  const { registry, available, failed, retry } = useThemeCatalogStatus()
  const [source, setSource] = useState<ThemeSourceFilter>("all")
  const [preview, setPreview] = useState<ShowThemeDefinition | null>(null)
  const [selection, setSelection] = useState<ShowThemeDefinition | null>(null)
  const [phase, setPhase] = useState<ThemePreviewPhase>("question")
  const [playing, setPlaying] = useState(false)
  const [gameSearch, setGameSearch] = useState("")
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const name = (definition: ShowThemeDefinition) =>
    showThemeText(definition, definition.nameKey, i18n.language, t)
  const description = (definition: ShowThemeDefinition) =>
    showThemeText(definition, definition.descriptionKey, i18n.language, t)
  const filtered = filterThemeDesigns(
    available,
    { search, source },
    (definition) => `${name(definition)} ${description(definition)}`,
  )
  const close = () => {
    setPreview(null)
    setSelection(null)
    setPlaying(false)
    requestAnimationFrame(() =>
      returnFocus.current?.focus({ preventScroll: true }),
    )
  }
  const choose = (definition: ShowThemeDefinition) => {
    setPlaying(false)
    setPreview(null)
    setSelection(definition)
    setGameSearch("")
  }

  return (
    <>
      <div
        className="studio-theme-filters"
        aria-label={themeCatalogText(i18n.language, "all")}
      >
        {(["all", "included", "installed"] as const).map((value) => (
          <SiteButton
            key={value}
            className="btn ghost"
            aria-pressed={source === value}
            onClick={() => setSource(value)}
          >
            {themeCatalogText(i18n.language, value)}
          </SiteButton>
        ))}
      </div>
      {failed && (
        <div role="alert" className="studio-theme-notice">
          <p>{t("extensions:themes.catalogUnavailable")}</p>
          <SiteButton className="btn ghost" onClick={retry}>
            {t("extensions:conflict.reload")}
          </SiteButton>
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="studio-theme-empty" role="status">
          <h2>{themeCatalogText(i18n.language, "empty")}</h2>
          <p>{themeCatalogText(i18n.language, "emptyHint")}</p>
        </div>
      ) : (
        <div className="theme-design-list">
          {filtered.map((definition) => (
            <article
              className="theme-design"
              key={`${definition.id}@${definition.version}`}
              data-theme-preview={definition.id}
              data-theme-version={definition.version}
              data-theme-source={
                isBundledTheme(definition) ? "bundled" : "installed"
              }
            >
              <ThemeThumbnail
                definition={definition}
                registry={registry}
                name={name(definition)}
                phase="question"
              />
              <div className="studio-theme-card-copy">
                <h3>{name(definition)}</h3>
                <p>{description(definition)}</p>
                <small>
                  {t("extensions:themes.version")}:{" "}
                  <bdi>{definition.version}</bdi>
                </small>
              </div>
              <div className="studio-theme-card-actions">
                <SiteButton
                  className="btn ghost"
                  aria-label={siteT("Preview of {{name}}", {
                    name: name(definition),
                  })}
                  onClick={(event) => {
                    returnFocus.current = event.currentTarget
                    setPhase("question")
                    setPlaying(false)
                    setPreview(definition)
                  }}
                >
                  <Play size={17} aria-hidden="true" />
                  {t("extensions:themes.preview")}
                </SiteButton>
                <SiteButton
                  className="btn primary"
                  aria-label={themeCatalogText(i18n.language, "useTitle", {
                    name: name(definition),
                  })}
                  onClick={(event) => {
                    returnFocus.current = event.currentTarget
                    choose(definition)
                  }}
                >
                  {themeCatalogText(i18n.language, "useTheme")}
                </SiteButton>
              </div>
            </article>
          ))}
        </div>
      )}
      {preview && (
        <GameViewer
          title={name(preview)}
          modal
          onClose={close}
          status={themeCatalogText(i18n.language, "previewHint")}
          controls={
            <div className="studio-theme-preview-controls">
              <label>
                <span className="studio-theme-sr-only">
                  {t("extensions:themes.preview")}
                </span>
                <select
                  value={phase}
                  onChange={(event) => {
                    const next = THEME_PREVIEW_PHASES.find(
                      (value) => value === event.target.value,
                    )

                    if (next) {
                      setPhase(next)
                      setPlaying(false)
                    }
                  }}
                >
                  {THEME_PREVIEW_PHASES.map((value) => (
                    <option key={value} value={value}>
                      {themeCatalogText(i18n.language, value)}
                    </option>
                  ))}
                </select>
              </label>
              <SiteButton
                className="btn ghost"
                aria-pressed={playing}
                onClick={() => setPlaying((value) => !value)}
              >
                {playing ? (
                  <Pause size={17} aria-hidden="true" />
                ) : (
                  <Play size={17} aria-hidden="true" />
                )}
                {themeCatalogText(i18n.language, playing ? "pause" : "play")}
              </SiteButton>
              <SiteButton
                className="btn primary"
                onClick={() => choose(preview)}
              >
                {themeCatalogText(i18n.language, "useTheme")}
              </SiteButton>
            </div>
          }
        >
          <NativePreview
            key={`${preview.id}@${preview.version}:${phase}`}
            definition={preview}
            registry={registry}
            name={name(preview)}
            phase={phase}
            playing={playing}
          />
        </GameViewer>
      )}
      {selection && (
        <SiteDialog
          title={themeCatalogText(i18n.language, "useTitle", {
            name: name(selection),
          })}
          onClose={close}
        >
          <div className="studio-theme-game-picker">
            <p>{themeCatalogText(i18n.language, "chooseGameHint")}</p>
            <SiteLink
              className="btn primary"
              href={themeCatalogEditorHref(selection)}
            >
              <Plus size={18} aria-hidden="true" />
              {themeCatalogText(i18n.language, "createGame")}
            </SiteLink>
            <h3>{themeCatalogText(i18n.language, "chooseGame")}</h3>
            <label className="studio-theme-game-search">
              <span className="studio-theme-sr-only">
                {siteT("Search games")}
              </span>
              <input
                type="search"
                value={gameSearch}
                placeholder={siteT("Search games")}
                onChange={(event) => setGameSearch(event.target.value)}
              />
            </label>
            {gamesPending && <p role="status">{t("common:loading")}</p>}
            {!gamesPending && gamesFailed && (
              <div className="studio-theme-notice" role="alert">
                <p>{t("extensions:errors.loadQuizFailed")}</p>
                <SiteButton
                  className="btn ghost"
                  onClick={() => void retryGames?.()}
                >
                  {t("extensions:conflict.reload")}
                </SiteButton>
              </div>
            )}
            {!gamesPending && !gamesFailed && (
              <div className="studio-theme-game-options">
                {games
                  .filter((game) =>
                    game.subject
                      .toLocaleLowerCase()
                      .includes(gameSearch.trim().toLocaleLowerCase()),
                  )
                  .map((game) => (
                    <SiteLink
                      key={game.id}
                      className="studio-theme-game-option"
                      href={themeCatalogEditorHref(selection, game.id)}
                    >
                      <span>{game.subject}</span>
                      <ArrowUpRight size={18} aria-hidden="true" />
                    </SiteLink>
                  ))}
                {!games.some((game) =>
                  game.subject
                    .toLocaleLowerCase()
                    .includes(gameSearch.trim().toLocaleLowerCase()),
                ) && <p role="status">{siteT("No games found")}</p>}
              </div>
            )}
          </div>
        </SiteDialog>
      )}
    </>
  )
}

/** The account provider retains exact offered pins; no global/private catalogue cache. */
export function StudioThemeDesigns({ accountId, ...props }: ThemeDesignsProps) {
  const siteT = useSiteText()
  const { t } = useTranslation()

  return (
    <section
      className="theme-design-section"
      data-testid="studio-theme-designs"
      aria-label={siteT("Available designs")}
    >
      <InstalledThemeCatalogProvider
        key={accountId}
        loadingFallback={
          <p className="studio-theme-notice" role="status">
            {t("common:loading")}
          </p>
        }
      >
        <ThemeDesignCards {...props} />
      </InstalledThemeCatalogProvider>
    </section>
  )
}
